import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/main/db";
import { GroupService, type GroupStaff } from "../src/main/groups";
import { Repo } from "../src/main/repo";
import { parseGroupDecisionSignals } from "../src/shared/groups";
import type { EmployeeView, Task } from "../src/shared/employee/types";
import { sqlite } from "./helpers";

// Multica Fase 1 (clean-room) — work-item owner, decision inbox, steer queue.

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

describe("Multica Fase 1 backend kanonis", () => {
  it("parses blocked/review/approval/critical decision signals once each", () => {
    expect(parseGroupDecisionSignals([
      "BLOCKED: API belum ada",
      "BLOCKED: API belum ada",
      "MENUNGGU REVIEW: periksa bukti",
      "MENUNGGU PERSETUJUAN: install beta berikutnya",
      "KRITIS: data bisa hilang",
    ].join("\n"), "normal").map((s) => [s.kind, s.critical])).toEqual([
      ["blocked", false], ["review", false], ["approval", false], ["critical", true],
    ]);
    expect(parseGroupDecisionSignals("BLOCKED: API belum ada", "tinggi")[0].critical).toBe(true);
  });

  it("work-item owner is selectable, same-group only, and persists", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse Redy", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@baxter buat UI pekerjaan", "req-owner-001");
    const work = sent.workItems[0];
    expect(work).toMatchObject({ ownerEmployeeId: null, ownerName: null, openDecisionCount: 0 });
    const owned = svc.setWorkItemOwner(work.id, "em_baxter");
    expect(owned.workItems[0]).toMatchObject({ ownerEmployeeId: "em_baxter", ownerName: "Baxter" });
    expect(() => svc.setWorkItemOwner(work.id, "em_orangluar")).toThrow(/anggota grup/);
    const cleared = svc.setWorkItemOwner(work.id, null);
    expect(cleared.workItems[0].ownerEmployeeId).toBeNull();
    svc.setWorkItemOwner(work.id, "em_pepper");
    h.db.close();
    const reopened = openDatabase(sqlite, h.file, h.backups);
    expect(h.make(reopened.db).detail(created.group.id).workItems[0])
      .toMatchObject({ ownerEmployeeId: "em_pepper", ownerName: "Pepper" });
    reopened.db.close();
  });

  it("decision inbox persists deduped signals, resolve needs evidence and gates DONE", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "Prioritas: tinggi\n@baxter selesaikan login", "req-decision-1");
    const work = sent.workItems[0];
    const task = sent.tasks[0];
    h.fake.answerLatest(task.employeeTaskCode!, [
      "BLOCKED: API login belum tersedia; dampak UI tertunda; bukti 404",
      "MENUNGGU PERSETUJUAN: pakai endpoint sementara",
    ].join("\n"));
    svc.syncTaskSeq(h.fake.tasks.get(task.employeeTaskCode!)!.seq);
    svc.syncTaskSeq(h.fake.tasks.get(task.employeeTaskCode!)!.seq);
    let detail = svc.detail(created.group.id);
    expect(detail.decisions.filter((d) => d.status === "open").map((d) => d.kind).sort())
      .toEqual(["approval", "blocked"]);
    expect(detail.decisions.every((d) => d.critical)).toBe(true);
    expect(detail.workItems[0].openDecisionCount).toBe(2);

    for (const kind of ["patch", "test", "review", "field"]) {
      detail = svc.addArtifact(created.group.id, { name: `Bukti ${kind}`, kind, content: `${kind} lulus`, workItemId: work.id });
    }
    expect(() => svc.completeWorkItem(work.id)).toThrow(/keputusan open/);
    const blocked = detail.decisions.find((d) => d.kind === "blocked")!;
    expect(() => svc.resolveDecision(blocked.id, "  ")).toThrow(/wajib diisi/);
    detail = svc.resolveDecision(blocked.id, "API login tersedia, bukti respons 200");
    expect(detail.decisions.find((d) => d.id === blocked.id))
      .toMatchObject({ status: "resolved", evidence: "API login tersedia, bukti respons 200" });
    expect(detail.workItems[0].openDecisionCount).toBe(1);
    // Identical signal after resolution does not reopen the decision.
    svc.syncTaskSeq(h.fake.tasks.get(task.employeeTaskCode!)!.seq);
    detail = svc.detail(created.group.id);
    expect(detail.decisions.filter((d) => d.kind === "blocked")).toHaveLength(1);
    const approval = detail.decisions.find((d) => d.kind === "approval")!;
    detail = svc.resolveDecision(approval.id, "Disetujui Redy di grup");
    expect(detail.workItems[0].openDecisionCount).toBe(0);
    h.db.prepare("UPDATE chat_group_tasks SET status='done', archived_at=? WHERE work_item_id=?").run(Date.now(), work.id);
    detail = svc.completeWorkItem(work.id);
    expect(detail.workItems[0].status).toBe("done");
    h.db.close();
  });

  it("claim/working steer queues FIFO, delivers exactly once to same task, new reply replaces old", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@baxter buat UI awal", "req-steer-001");
    const task = sent.tasks[0];
    const code = task.employeeTaskCode!;
    h.fake.tasks.get(code)!.state = "running";
    svc.syncTaskSeq(h.fake.tasks.get(code)!.seq);

    let detail = svc.steerTask({ groupTaskId: task.id, workItemId: task.workItemId, text: "Koreksi pertama: pakai kontrak beku", clientRequestId: "steer-req-0001" });
    expect(detail.steers).toHaveLength(1);
    expect(detail.steers[0].status).toBe("queued");
    // Retry with the stable clientRequestId is idempotent, no second steer/task.
    detail = svc.steerTask({ groupTaskId: task.id, text: "Koreksi pertama: pakai kontrak beku", clientRequestId: "steer-req-0001" });
    expect(detail.steers).toHaveLength(1);
    detail = svc.steerTask({ groupTaskId: task.id, text: "Koreksi kedua: screenshot tiga ukuran", clientRequestId: "steer-req-0002" });
    expect(detail.steers.filter((s) => s.status === "queued")).toHaveLength(2);
    expect(h.fake.tasks.size).toBe(1);

    // Turn ends blocked: oldest steer delivers as follow-up of the same task.
    h.fake.answerLatest(code, "BLOCKED: pendekatan awal mentok; dampak UI tertunda; bukti log");
    svc.syncTaskSeq(h.fake.tasks.get(code)!.seq);
    detail = svc.detail(created.group.id);
    expect(h.fake.turns.get(code)).toHaveLength(2);
    expect(h.fake.turns.get(code)![1].message).toContain("Koreksi pertama");
    expect(detail.steers.find((s) => s.clientRequestId === "steer-req-0001")?.status).toBe("sent");
    expect(detail.steers.find((s) => s.clientRequestId === "steer-req-0002")?.status).toBe("queued");
    expect(detail.tasks[0].status).toBe("claim");
    expect(detail.decisions.some((d) => d.kind === "blocked" && d.status === "open")).toBe(true);

    // Follow-up reply replaces the old result and releases the second steer.
    h.fake.answerLatest(code, "DONE — UI memakai kontrak beku, bukti test lulus.");
    svc.syncTaskSeq(h.fake.tasks.get(code)!.seq);
    detail = svc.detail(created.group.id);
    expect(h.fake.turns.get(code)).toHaveLength(3);
    expect(h.fake.turns.get(code)![2].message).toContain("Koreksi kedua");
    expect(detail.tasks[0].resultText).toContain("kontrak beku");
    expect(detail.messages.filter((m) => m.body.includes("pendekatan awal mentok"))).toHaveLength(1);
    expect(detail.messages.filter((m) => m.body.includes("UI memakai kontrak beku"))).toHaveLength(1);

    h.fake.answerLatest(code, "DONE — screenshot tiga ukuran terlampir, bukti lengkap.");
    svc.syncTaskSeq(h.fake.tasks.get(code)!.seq);
    detail = svc.detail(created.group.id);
    expect(detail.tasks[0]).toMatchObject({ status: "done" });
    expect(detail.tasks[0].resultText).toContain("screenshot tiga ukuran");
    expect(detail.steers.every((s) => s.status === "sent")).toBe(true);
    expect(h.fake.tasks.size).toBe(1);
    h.db.close();
  });

  it("blocked/review steer is immediate; done/failed/cancelled/frozen are rejected", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sent = svc.send(created.group.id, "@pepper buat API", "req-steer-imm1");
    const task = sent.tasks[0];
    const code = task.employeeTaskCode!;
    h.fake.answerLatest(code, "MENUNGGU REVIEW: periksa kontrak API");
    svc.syncTaskSeq(h.fake.tasks.get(code)!.seq);
    let detail = svc.detail(created.group.id);
    expect(detail.tasks[0].status).toBe("review");
    detail = svc.steerTask({ groupTaskId: task.id, text: "Lanjut, kontrak disetujui", clientRequestId: "steer-imm-0001" });
    expect(detail.steers[0].status).toBe("sent");
    expect(h.fake.turns.get(code)).toHaveLength(2);
    expect(detail.tasks[0].status).toBe("claim");

    h.fake.answerLatest(code, "DONE — API selesai, bukti test lulus.");
    svc.syncTaskSeq(h.fake.tasks.get(code)!.seq);
    expect(() => svc.steerTask({ groupTaskId: task.id, text: "Koreksi telat", clientRequestId: "steer-late-001" }))
      .toThrow(/sudah selesai/);

    const sent2 = svc.send(created.group.id, "@merlin review API", "req-steer-imm2");
    const merlin = sent2.tasks.find((t) => t.employeeName === "Merlin")!;
    svc.freeze(created.group.id);
    expect(() => svc.steerTask({ groupTaskId: merlin.id, text: "Koreksi saat beku", clientRequestId: "steer-frozen-1" }))
      .toThrow(/dibekukan/);
    h.db.close();
  });

  it("queued steer and decisions survive restart; cross-group artifact is rejected", () => {
    const h = openGroupStore();
    const svc = h.make();
    const a = svc.create({ name: "Grup A", employeeIds: EMPLOYEES.map((e) => e.id) });
    const b = svc.create({ name: "Grup B", employeeIds: EMPLOYEES.map((e) => e.id) });
    const sentA = svc.send(a.group.id, "@baxter kerja A", "req-restart-a1");
    const sentB = svc.send(b.group.id, "@pepper kerja B", "req-restart-b1");
    expect(() => svc.addArtifact(a.group.id, {
      name: "Bukti silang", kind: "test", content: "test lulus", workItemId: sentB.workItems[0].id,
    })).toThrow(/bukan milik grup/);
    const task = sentA.tasks[0];
    svc.steerTask({ groupTaskId: task.id, text: "Koreksi persisten", clientRequestId: "steer-persist-1" });
    h.db.close();
    const reopened = openDatabase(sqlite, h.file, h.backups);
    const svc2 = h.make(reopened.db);
    const detail = svc2.detail(a.group.id);
    expect(detail.steers).toHaveLength(1);
    expect(detail.steers[0]).toMatchObject({ status: "queued", text: "Koreksi persisten" });
    // Employee finishes after restart: queued steer still delivers exactly once.
    h.fake.answerLatest(task.employeeTaskCode!, "DONE — kerja A selesai.");
    svc2.syncTaskSeq(h.fake.tasks.get(task.employeeTaskCode!)!.seq);
    svc2.syncTaskSeq(h.fake.tasks.get(task.employeeTaskCode!)!.seq);
    expect(h.fake.turns.get(task.employeeTaskCode!)).toHaveLength(2);
    expect(svc2.detail(a.group.id).steers[0].status).toBe("sent");
    reopened.db.close();
  });
});
