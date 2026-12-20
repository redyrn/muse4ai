import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, readSchemaVersion, SCHEMA_VERSION } from "../src/main/db";
import { GroupService, type GroupStaff } from "../src/main/groups";
import { Repo } from "../src/main/repo";
import { groupStatusFromTask, parseGroupHandoffs, parseGroupMentions, parseGroupPriority, parseGroupWorkflowSignal, type GroupMember } from "../src/shared/groups";
import type { EmployeeView, Task } from "../src/shared/employee/types";
import { sqlite } from "./helpers";

// Grup Chat Fase 1 — tag parsing, employee-task linking, status/result sync, persistence, migration.

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const employee = (id: string, name: string, handle: string, description = ""): EmployeeView => ({
  id, name, handle, description, avatar: 0, accountId: `acc-${id}`, swapMode: "merge", autoSwap: false,
  syncedAt: null, syncError: null, syncErrorAt: null, skipped: [], createdAt: 1, updatedAt: 1, rev: 1,
  status: "idle", accountAlias: name, fileCount: 0, totalBytes: 0, currentTask: null,
  openTasks: 0, runningTasks: 0, accountTrouble: null, progress: null, suggestion: null,
});

const EMPLOYEES = [
  employee("em_juno", "Juno", "full-stack-developer-tim-muse", "Full-stack Developer Tim Muse"),
  employee("em_baxter", "Baxter", "frontend-tim-muse", "Frontend Tim Muse"),
  employee("em_pepper", "Pepper", "backend-tim-muse", "Backend Tim Muse"),
  employee("em_merlin", "Merlin", "qa-reviewer-tim-muse", "QA / Reviewer Tim Muse"),
  employee("em_pax", "Pax", "qa-dokumentasi-integrator-tim-muse", "QA / Dokumentasi dan Integrator Tim Muse"),
];

function fakeStaff() {
  const tasks = new Map<string, Task>();
  const answers = new Map<string, string>();
  const turns = new Map<string, { no: number; message: string; answer: string | null }[]>();
  let seq = 0;
  const staff: GroupStaff = {
    employees: { list: () => EMPLOYEES },
    tasks: {
      assignOnce(input) {
        const e = EMPLOYEES.find((x) => x.id === input.employee)!;
        seq += 1;
        const task: Task = {
          seq, code: `V-${String(seq).padStart(4, "0")}`, employeeId: e.id, employeeName: e.name,
          employeeHandle: e.handle, title: String(input.title ?? ""), prompt: String(input.prompt),
          state: "queued", ownerId: null, ownerLabel: null, turnCount: 1, accountId: e.accountId,
          conversationId: null, jobId: null, error: null, note: null,
          createdAt: seq, updatedAt: seq, startedAt: null, endedAt: null, rev: seq,
        };
        tasks.set(task.code, task);
        turns.set(task.code, [{ no: 1, message: task.prompt, answer: null }]);
        return { task, replayed: false };
      },
      get(code) {
        const t = tasks.get(String(code));
        if (!t) throw new Error("not found");
        return t;
      },
      detail(code) {
        const task = this.get(code);
        const list = turns.get(task.code) ?? [{ no: 1, message: task.prompt, answer: null }];
        // Legacy tests set answers.set(code, text) for the first turn.
        if (list.length === 1 && answers.has(task.code)) list[0].answer = answers.get(task.code)!;
        return {
          task,
          turns: list.map((t) => ({ no: t.no, message: t.message, state: t.answer ? "done" : "queued", jobId: null, accountId: task.accountId, carried: false, error: null, createdAt: t.no, startedAt: t.no, endedAt: t.answer ? t.no + 1 : null, answer: t.answer ? { text: t.answer, truncated: false } : null, files: [], jobState: t.answer ? "completed" : null })),
          events: [],
        } as never;
      },
      reply(code, message) {
        const t = this.get(code);
        if (t.state !== "done") throw new Error("Hanya bisa membalas tugas yang sudah selesai");
        const list = turns.get(t.code)!;
        if (list.length === 1 && answers.has(t.code)) list[0].answer = answers.get(t.code)!;
        list.push({ no: list.length + 1, message: String(message), answer: null });
        t.state = "queued";
        t.turnCount = list.length;
        return t;
      },
      cancel(code) {
        const t = this.get(code);
        t.state = "cancelled";
        return t;
      },
    },
  };
  const answerLatest = (code: string, text: string) => {
    const t = tasks.get(code)!;
    const list = turns.get(code)!;
    list[list.length - 1].answer = text;
    t.state = "done";
    t.error = null;
  };
  return { staff, tasks, answers, turns, answerLatest };
}

function openGroupStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-groups-"));
  dirs.push(dir);
  const file = path.join(dir, "data.sqlite");
  const backups = path.join(dir, "backups");
  const opened = openDatabase(sqlite, file, backups);
  // Employee rows so the member join shows real names/handles.
  for (const e of EMPLOYEES) {
    opened.db.prepare("INSERT INTO employees(id,name,name_key,handle,description,avatar,account_id,created_at,updated_at,rev) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(e.id, e.name, e.name.toLowerCase(), e.handle, e.description, 0, e.accountId, 1, 1, 1);
  }
  let now = 1_700_000_000_000;
  const events: string[] = [];
  const fake = fakeStaff();
  const make = (db = opened.db) => new GroupService(new Repo(db), fake.staff, (t) => events.push(t), () => ++now);
  return { dir, file, backups, db: opened.db, fake, events, make };
}

describe("group mention rules", () => {
  const members: GroupMember[] = EMPLOYEES.map((e) => ({
    groupId: "g", employeeId: e.id, employeeName: e.name, employeeHandle: e.handle,
    description: e.description, avatar: 0, role: e.description, joinedAt: 1,
  }));

  it("tags by short name, full handle, once each; @all expands to all members", () => {
    expect(parseGroupMentions("@baxter buat UI, @pepper API, @baxter lagi", members).map((m) => m.employeeName))
      .toEqual(["Baxter", "Pepper"]);
    expect(parseGroupMentions("@full-stack-developer-tim-muse bagi tugas", members).map((m) => m.employeeName)).toEqual(["Juno"]);
    expect(parseGroupMentions("@all kerjakan bersama @baxter", members).map((m) => m.employeeName)).toEqual(["Juno", "Baxter", "Pepper", "Merlin", "Pax"]);
    expect(parseGroupMentions("@tidakada halo", members)).toEqual([]);
  });

  it("does not direct-tag the target of a quoted handoff line (field regression 2026-12-20)", () => {
    const fieldMessage = [
      "@frontend-tim-muse Ini uji handoff Grup Chat. Balas singkat CLAIM Baxter dan DONE Baxter, lalu wajib tambahkan baris handoff persis berikut:",
      "@qa-reviewer-tim-muse: review hasil uji handoff Grup Chat dan balas CLAIM Merlin lalu DONE Merlin.",
    ].join("\n");
    expect(parseGroupMentions(fieldMessage, members).map((m) => m.employeeName)).toEqual(["Baxter"]);
    // Same instruction written inline on one line.
    expect(parseGroupMentions(
      "@frontend-tim-muse uji handoff, tambahkan baris handoff persis: @qa-reviewer-tim-muse: review hasilnya",
      members,
    ).map((m) => m.employeeName)).toEqual(["Baxter"]);
    // A direct tag outside the handoff line still works alongside it.
    expect(parseGroupMentions("@baxter UI\n@pepper API\n@merlin: review nanti", members).map((m) => m.employeeName))
      .toEqual(["Baxter", "Pepper"]);
  });

  it("parses structured handoffs only to other members, deduped, never @all", () => {
    const parsed = parseGroupHandoffs([
      "DONE — UI selesai, bukti test lulus.",
      "@pepper: sambungkan API login",
      "@backend-tim-muse: sambungkan API login",
      "@merlin: review hasil UI",
      "@baxter: tugas untuk diri sendiri",
      "@orangluar: jangan dibuat",
      "@all: pengumuman saja",
    ].join("\n"), members, "em_baxter");
    expect(parsed.accepted.map((h) => [h.member.employeeName, h.task])).toEqual([
      ["Pepper", "sambungkan API login"],
      ["Merlin", "review hasil UI"],
    ]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual(["self", "not_member", "all"]);
  });

  it("parses priority and explicit blocked/review workflow signals", () => {
    expect(parseGroupPriority("Prioritas: tinggi\nMasalah inti: login gagal")).toBe("tinggi");
    expect(parseGroupPriority("kerjakan nanti")).toBe("normal");
    expect(parseGroupWorkflowSignal("BLOCKED: API belum ada; dampak UI tidak bisa diuji; bukti log 404"))
      .toEqual({ status: "blocked", blocker: "API belum ada; dampak UI tidak bisa diuji; bukti log 404" });
    expect(parseGroupWorkflowSignal("MENUNGGU REVIEW: periksa bukti test"))
      .toEqual({ status: "review", blocker: "periksa bukti test" });
  });

  it("maps employee task states to CLAIM/Bekerja/DONE/Gagal", () => {
    expect(groupStatusFromTask("queued")).toBe("claim");
    expect(groupStatusFromTask("waiting_account")).toBe("claim");
    expect(groupStatusFromTask("running")).toBe("working");
    expect(groupStatusFromTask("done")).toBe("done");
    expect(groupStatusFromTask("failed")).toBe("failed");
    expect(groupStatusFromTask("cancelled")).toBe("cancelled");
  });
});

describe("GroupService Fase 1", () => {
  it("creates a group with existing employees and persists timeline/tasks across reopen", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse", description: "Gotong royong", employeeIds: EMPLOYEES.map((e) => e.id) });
    expect(created.members.map((m) => m.employeeName)).toEqual(["Juno", "Baxter", "Pepper", "Merlin", "Pax"]);

    const sent = svc.send(created.group.id, "@baxter buat tampilan login. @pepper siapkan API login.", "req-0001");
    expect(sent.tasks).toHaveLength(2);
    expect(sent.tasks.map((t) => t.status).sort()).toEqual(["claim", "claim"]);
    expect(sent.tasks.map((t) => t.employeeTaskCode).sort()).toEqual(["V-0001", "V-0002"]);
    expect(sent.messages.some((m) => m.body.startsWith("CLAIM — Baxter"))).toBe(true);
    expect(sent.messages.some((m) => m.body.startsWith("CLAIM — Pepper"))).toBe(true);

    // Double-send with the same client request id is one message and no duplicate tasks.
    const replay = svc.send(created.group.id, "@baxter buat tampilan login. @pepper siapkan API login.", "req-0001");
    expect(replay.tasks).toHaveLength(2);
    expect(h.fake.tasks.size).toBe(2);

    // @all expands to every member (F13).
    const announced = svc.send(created.group.id, "@all kita mulai ya", "req-0002");
    expect(announced.tasks).toHaveLength(7);

    // Working -> DONE with the employee answer back in the timeline, exactly once.
    const baxter = h.fake.tasks.get("V-0001")!;
    baxter.state = "running";
    svc.syncTaskSeq(baxter.seq);
    expect(svc.detail(created.group.id).tasks.find((t) => t.employeeTaskCode === "V-0001")?.status).toBe("working");
    baxter.state = "done";
    h.fake.answers.set("V-0001", "DONE — tampilan login selesai, bukti: screenshot dan test lulus.");
    svc.syncTaskSeq(baxter.seq);
    svc.syncTaskSeq(baxter.seq);
    const done = svc.detail(created.group.id);
    expect(done.tasks.find((t) => t.employeeTaskCode === "V-0001")?.status).toBe("done");
    expect(done.messages.filter((m) => m.body.includes("tampilan login selesai"))).toHaveLength(1);

    // Failed task surfaces its error on the card and timeline.
    const pepper = h.fake.tasks.get("V-0002")!;
    pepper.state = "failed";
    pepper.error = "Akun belum siap";
    svc.syncTaskSeq(pepper.seq);
    const failed = svc.detail(created.group.id);
    expect(failed.tasks.find((t) => t.employeeTaskCode === "V-0002")).toMatchObject({ status: "failed", error: "Akun belum siap" });
    expect(failed.messages.some((m) => m.body.includes("Gagal — V-0002"))).toBe(true);

    // Restart persistence: close and reopen the same store file.
    h.db.close();
    const reopened = openDatabase(sqlite, h.file, h.backups);
    const svc2 = h.make(reopened.db);
    const after = svc2.detail(created.group.id);
    expect(after.members).toHaveLength(5);
    expect(after.tasks.map((t) => t.status).sort()).toEqual(["claim", "claim", "claim", "claim", "claim", "done", "failed"]);
    expect(after.messages.length).toBe(failed.messages.length);
    expect(svc2.list()[0]).toMatchObject({ name: "Tim Muse", memberCount: 5, activeTasks: 5 });
    reopened.db.close();
  });

  it("adds members later and cancels a linked employee task from the group card", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Kecil", employeeIds: ["em_juno"] });
    const grown = svc.addMembers(created.group.id, ["em_baxter", "em_baxter"]);
    expect(grown.members.map((m) => m.employeeName)).toEqual(["Juno", "Baxter"]);
    const sent = svc.send(created.group.id, "@juno rencanakan fitur grup", "req-cancel-1");
    const cancelled = svc.cancelTask(sent.tasks[0].id);
    expect(cancelled.tasks[0].status).toBe("cancelled");
    expect(h.fake.tasks.get("V-0001")?.state).toBe("cancelled");
    h.db.close();
  });


  it("employee DONE hands off to another member once, with identity, chain, summary, and persistence", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse", employeeIds: EMPLOYEES.map((e) => e.id) });
    svc.send(created.group.id, "@baxter buat UI login", "req-handoff-1");
    const baxter = h.fake.tasks.get("V-0001")!;
    expect(baxter.prompt).toContain("Merlin (@qa-reviewer-tim-muse)");
    expect(baxter.prompt).toContain("Pax (@qa-dokumentasi-integrator-tim-muse)");
    expect(baxter.prompt).toContain("`@handle: tugas`");
    baxter.state = "done";
    h.fake.answers.set("V-0001", [
      "CLAIM — UI dikerjakan.",
      "DONE — UI login selesai, bukti: test lulus.",
      "@pepper: sambungkan API login",
      "@pepper: sambungkan API login",
      "@orangluar: jangan dibuat",
      "@all: selesai ya",
    ].join("\n"));
    svc.syncTaskSeq(baxter.seq);
    svc.syncTaskSeq(baxter.seq);
    const detail = svc.detail(created.group.id);
    expect(detail.tasks).toHaveLength(2);
    const child = detail.tasks.find((t) => t.employeeName === "Pepper")!;
    expect(child).toMatchObject({
      status: "claim", handoffDepth: 1, handoffFromName: "Baxter",
      parentGroupTaskId: detail.tasks.find((t) => t.employeeName === "Baxter")!.id,
    });
    expect(detail.summary).toMatchObject({ active: 1, done: 1, failed: 0, handoffs: 1 });
    expect(detail.summary.members.find((m) => m.employeeId === "em_pepper")).toMatchObject({ active: 1, total: 1 });
    const reply = detail.messages.find((m) => m.kind === "employee")!;
    expect(reply).toMatchObject({ senderEmployeeId: "em_baxter", senderName: "Baxter" });
    expect(detail.messages.filter((m) => m.body.includes("HANDOFF 1/5 — Baxter → Pepper"))).toHaveLength(1);
    expect(detail.messages.filter((m) => m.body.includes("Handoff ditolak"))).toHaveLength(2);
    expect(h.fake.tasks.size).toBe(2);

    h.db.close();
    const reopened = openDatabase(sqlite, h.file, h.backups);
    const svc2 = h.make(reopened.db);
    const after = svc2.detail(created.group.id);
    expect(after.members.map((m) => m.employeeName)).toEqual(["Juno", "Baxter", "Pepper", "Merlin", "Pax"]);
    expect(after.tasks).toHaveLength(2);
    expect(after.summary.handoffs).toBe(1);
    reopened.db.close();
  });


  it("field scenario: quoted handoff creates no direct Merlin task, Baxter's reply hands off once", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse Redy", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, [
      "@frontend-tim-muse Ini uji handoff Grup Chat. Balas singkat CLAIM Baxter dan DONE Baxter, lalu wajib tambahkan baris handoff persis berikut:",
      "@qa-reviewer-tim-muse: review hasil uji handoff Grup Chat dan balas CLAIM Merlin lalu DONE Merlin.",
    ].join("\n"), "req-field-handoff-1");
    // Only Baxter gets a direct task; Merlin must not be tasked twice.
    expect(sent.tasks.map((t) => t.employeeName)).toEqual(["Baxter"]);
    expect(h.fake.tasks.size).toBe(1);
    const baxter = h.fake.tasks.get("V-0001")!;
    baxter.state = "done";
    h.fake.answers.set("V-0001", [
      "CLAIM Baxter",
      "DONE Baxter",
      "@qa-reviewer-tim-muse: review hasil uji handoff Grup Chat dan balas CLAIM Merlin lalu DONE Merlin.",
    ].join("\n"));
    svc.syncTaskSeq(baxter.seq);
    const detail = svc.detail(created.group.id);
    expect(detail.tasks.map((t) => t.employeeName).sort()).toEqual(["Baxter", "Merlin"]);
    expect(detail.tasks.find((t) => t.employeeName === "Merlin")).toMatchObject({ handoffDepth: 1, handoffFromName: "Baxter", status: "claim" });
    expect(detail.summary.handoffs).toBe(1);
    expect(h.fake.tasks.size).toBe(2);
    h.db.close();
  });

  it("blocked employee reports blocker, hands off to the right member, and card shows follow-up owner", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Workflow", employeeIds: EMPLOYEES.map((e) => e.id) });
    svc.send(created.group.id, "Prioritas: tinggi\n@baxter selesaikan login", "req-blocked-1");
    const baxter = h.fake.tasks.get("V-0001")!;
    expect(baxter.prompt).toContain("Prioritaskan masalah terpenting/inti dulu");
    expect(baxter.prompt).toContain("Juno adalah mandor");
    expect(baxter.prompt).toContain("Definisi selesai");
    baxter.state = "done";
    h.fake.answers.set("V-0001", [
      "CLAIM — UI login dikerjakan sesuai role frontend.",
      "BLOCKED: API login belum tersedia; dampak UI belum bisa diuji end-to-end; bukti respons 404.",
      "@pepper: buat API login agar UI bisa diverifikasi",
    ].join("\n"));
    svc.syncTaskSeq(baxter.seq);
    const detail = svc.detail(created.group.id);
    const blocked = detail.tasks.find((t) => t.employeeName === "Baxter")!;
    expect(blocked).toMatchObject({
      status: "blocked", priority: "tinggi", followUpOwner: "Pepper",
    });
    expect(blocked.blocker).toContain("API login belum tersedia");
    expect(detail.summary).toMatchObject({ blocked: 1, active: 1, handoffs: 1 });
    expect(detail.messages.some((m) => m.kind === "employee" && m.body.startsWith("TERHAMBAT — V-0001"))).toBe(true);
    expect(detail.tasks.find((t) => t.employeeName === "Pepper")?.status).toBe("claim");
    h.db.close();
  });

  it("stops handoff chains at depth five", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Rantai", employeeIds: EMPLOYEES.map((e) => e.id) });
    svc.send(created.group.id, "@juno mulai rantai", "req-chain-1");
    const order = ["Baxter", "Pepper", "Merlin", "Pax", "Juno", "Baxter"];
    const handles = ["baxter", "pepper", "merlin", "pax", "juno", "baxter"];
    for (let i = 0; i < order.length; i++) {
      const code = `V-${String(i + 1).padStart(4, "0")}`;
      const task = h.fake.tasks.get(code)!;
      task.state = "done";
      h.fake.answers.set(code, `DONE — langkah ${i + 1}, bukti selesai.\n@${handles[i]}: lanjut langkah ${i + 2}`);
      svc.syncTaskSeq(task.seq);
    }
    const detail = svc.detail(created.group.id);
    // Root + five handoffs; the sixth proposal is refused at the cap.
    expect(detail.tasks).toHaveLength(6);
    expect(Math.max(...detail.tasks.map((t) => t.handoffDepth))).toBe(5);
    expect(detail.summary.handoffs).toBe(5);
    expect(detail.messages.some((m) => m.body.includes("batas rantai 5 sudah tercapai"))).toBe(true);
    h.db.close();
  });

  it("migrates a v10 store to v13 additively with a backup", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-groups-mig-"));
    dirs.push(dir);
    const file = path.join(dir, "data.sqlite");
    const backups = path.join(dir, "backups");
    const v10 = openDatabase(sqlite, file, backups, { targetVersion: 10 });
    v10.db.prepare("INSERT INTO settings(key,value) VALUES('language','\"en\"')").run();
    v10.db.close();
    const v11 = openDatabase(sqlite, file, backups);
    expect(SCHEMA_VERSION).toBe(13);
    expect(v11.migratedFrom).toBe(10);
    expect(v11.backupPath).toBeTruthy();
    expect(readSchemaVersion(v11.db)).toBe(13);
    for (const t of ["chat_groups", "chat_group_members", "chat_group_messages", "chat_group_tasks", "chat_group_work_items", "chat_group_artifacts", "chat_group_decisions", "chat_group_steers"]) {
      expect(v11.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t), t).toBeTruthy();
    }
    expect((v11.db.prepare("SELECT value FROM settings WHERE key='language'").get() as { value: string }).value).toBe('"en"');
    v11.db.close();
  });
});

describe("blueprint penuntasan Grup Chat beta.9", () => {
  it("@all creates one task per member under one work item; duplicate direct task is prevented", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse Redy", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@all kerjakan P0 bersama sesuai role", "req-all-0001");
    expect(sent.tasks).toHaveLength(5);
    expect(sent.workItems).toHaveLength(1);
    expect(sent.tasks.every((t) => t.workItemId === sent.workItems[0].id)).toBe(true);
    const again = svc.send(created.group.id, "@baxter kerjakan P0 bersama sesuai role", "req-all-0002");
    // Baxter duplicate prevented; no sixth employee task.
    expect(h.fake.tasks.size).toBe(5);
    expect(again.messages.some((m) => m.body.includes("dicegah"))).toBe(true);
    h.db.close();
  });

  it("freeze cancels active tasks, blocks new tasks/handoffs, resume reopens", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@baxter buat UI", "req-freeze-01");
    const code = sent.tasks[0].employeeTaskCode!;
    const frozen = svc.freeze(created.group.id);
    expect(frozen.group.frozenAt).toBeTruthy();
    expect(h.fake.tasks.get(code)!.state).toBe("cancelled");
    const blocked = svc.send(created.group.id, "@pepper buat API", "req-freeze-02");
    expect(blocked.tasks).toHaveLength(1);
    expect(blocked.messages.some((m) => m.body.includes("dibekukan"))).toBe(true);
    const resumed = svc.resume(created.group.id);
    expect(resumed.group.frozenAt).toBeNull();
    const after = svc.send(created.group.id, "@pepper buat API sekarang", "req-freeze-03");
    expect(after.tasks.length).toBeGreaterThan(1);
    h.db.close();
  });

  it("beta.14: freeze/cleanup clear the queue, sync never resurrects, Redy direct is not budget-locked", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const gid = created.group.id;
    // Pesan langsung Redy yang sama dua kali tetap membuat tugas (review/keputusan tidak dikunci dedup/anggaran).
    svc.send(gid, "@merlin review hasil integrasi", "req-beta14-01");
    const again = svc.send(gid, "@merlin review hasil integrasi", "req-beta14-02");
    expect(again.tasks.filter((t) => t.employeeName === "Merlin")).toHaveLength(2);
    svc.send(gid, "@baxter buat UI", "req-beta14-03");
    const frozen = svc.freeze(gid);
    expect(frozen.summary.active + frozen.summary.blocked + frozen.summary.review).toBe(0);
    expect(frozen.tasks.every((t) => t.status === "cancelled")).toBe(true);
    // Employee task yang kembali queued (cancel tidak mendarat) tidak menghidupkan kartu grup.
    for (const t of h.fake.tasks.values()) t.state = "queued";
    const afterSync = svc.detail(gid);
    expect(afterSync.tasks.every((t) => t.status === "cancelled")).toBe(true);
    // Bekukan ulang saat sudah beku tetap membersihkan; Resume tidak menghidupkan tugas/pekerjaan lama.
    svc.freeze(gid);
    const resumed = svc.resume(gid);
    expect(resumed.tasks.every((t) => t.status === "cancelled")).toBe(true);
    expect(resumed.workItems.every((w) => w.status === "frozen")).toBe(true);
    // Bersihkan antrean: tugas batal diarsipkan, timeline tetap ada.
    const msgCount = resumed.messages.length;
    const cleaned = svc.cleanupQueue(gid);
    expect(cleaned.tasks).toHaveLength(0);
    expect(cleaned.group.activeTasks).toBe(0);
    expect(cleaned.messages.length).toBeGreaterThan(msgCount);
    expect(cleaned.messages.some((m) => m.body.includes("Antrean grup dibersihkan"))).toBe(true);
    // Grup lain tidak tersentuh cleanup.
    const other = svc.create({ name: "Lain", employeeIds: EMPLOYEES.map((e) => e.id) });
    svc.send(other.group.id, "@pax dokumentasi", "req-beta14-04");
    svc.cleanupQueue(gid);
    expect(svc.detail(other.group.id).tasks).toHaveLength(1);
    h.db.close();
  });

  it("work item completion is evidence-gated; artifacts and blockers persist", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@baxter buat UI lega", "req-work-0001");
    const work = sent.workItems[0];
    expect(() => svc.completeWorkItem(work.id)).toThrow(/bukti wajib/);
    const task = sent.tasks[0];
    const fakeTask = h.fake.tasks.get(task.employeeTaskCode!)!;
    fakeTask.state = "done";
    h.fake.answers.set(task.employeeTaskCode!, "BLOCKED: patch belum sampai; dampak UI tertunda; bukti log\n```patch\ndiff --git a/x b/x\n```");
    svc.syncTaskSeq(fakeTask.seq);
    let detail = svc.detail(created.group.id);
    expect(detail.blockers.some((b) => !b.resolvedAt)).toBe(true);
    expect(detail.artifacts.some((a) => a.kind === "patch")).toBe(true);
    detail = svc.resolveBlocker(task.id, "patch artefak diterima dan diterapkan");
    expect(detail.blockers[0].resolvedAt).toBeTruthy();
    for (const kind of ["test", "review", "field"]) {
      detail = svc.addArtifact(created.group.id, { name: `Bukti ${kind}`, kind, content: `${kind} lulus`, workItemId: work.id });
    }
    expect(() => svc.completeWorkItem(work.id)).toThrow(/tugas aktif\/blocked\/review/);
    detail = svc.detail(created.group.id);
    expect(detail.workItems[0].status).toBe("running");
    h.db.close();
  });

  it("rejects completeWorkItem for active, blocked, and review tasks without persisting done", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@baxter buat UI lega", "req-work-guards");
    const work = sent.workItems[0];
    const task = sent.tasks[0];
    for (const kind of ["patch", "test", "review", "field"]) {
      svc.addArtifact(created.group.id, { name: `Bukti ${kind}`, kind, content: `${kind} lulus`, workItemId: work.id });
    }
    for (const status of ["claim", "working", "blocked", "review"] as const) {
      h.db.prepare("UPDATE chat_group_tasks SET status=? WHERE id=?").run(status, task.id);
      expect(() => svc.completeWorkItem(work.id)).toThrow(/tugas aktif\/blocked\/review/);
      const row = h.db.prepare("SELECT status FROM chat_group_work_items WHERE id=?").get(work.id) as { status: string };
      expect(row.status).not.toBe("done");
    }
    h.db.prepare("UPDATE chat_group_tasks SET status='done', archived_at=? WHERE work_item_id=?").run(Date.now(), work.id);
    const doneDetail = svc.completeWorkItem(work.id);
    expect(doneDetail.workItems[0].status).toBe("done");
    h.db.close();
  });
});
