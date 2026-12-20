import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, readSchemaVersion, SCHEMA_VERSION } from "../src/main/db";
import { GroupService, type GroupStaff } from "../src/main/groups";
import { Repo } from "../src/main/repo";
import { parseDeclaredSubagents, parseSubagentEvidence, parseSwarmCommand, SWARM_MODES, validateSwarmQuota } from "../src/shared/swarm";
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


describe("SWARM rules", () => {
  it("quota rata aman/normal/besar dan pinjam kuota tidak melewati total", () => {
    expect(SWARM_MODES.aman).toMatchObject({ perEmployee: 3, total: 15 });
    expect(SWARM_MODES.normal).toMatchObject({ perEmployee: 5, total: 25 });
    expect(SWARM_MODES.besar).toMatchObject({ perEmployee: 8, total: 40, needsConfirm: true });
    expect(validateSwarmQuota([3, 3, 3, 3, 3], "aman")).toMatchObject({ ok: true, total: 15, borrowed: 0 });
    // Kontrak baru: pinjaman tidak boleh melewati slack (0 saat semua 5 slot terisi penuh).
    expect(validateSwarmQuota([3, 5, 3, 3, 1], "aman")).toMatchObject({ ok: false, total: 15, borrowed: 2 });
    expect(validateSwarmQuota([3, 5, 3, 3, 3], "aman").ok).toBe(false);
  });

  it("parses SWARM command and declared subagents deduped", () => {
    expect(parseSwarmCommand("SWARM aman: audit UI grup")).toEqual({ mode: "aman", goal: "audit UI grup" });
    expect(parseSwarmCommand("SWARM: riset pasar")).toEqual({ mode: "aman", goal: "riset pasar" });
    expect(parseSwarmCommand("@all halo")).toBeNull();
    expect(parseDeclaredSubagents([
      "CLAIM Baxter kepala swarm",
      "SUBAGEN: UI-1 | audit layout | screenshot",
      "SUBAGEN: UI-1 | audit layout | screenshot",
      "SUBAGEN: UI-2 | cek aksesibilitas | hasil test",
    ].join("\n"))).toEqual([
      { name: "UI-1", purpose: "audit layout", requiredEvidence: "screenshot" },
      { name: "UI-2", purpose: "cek aksesibilitas", requiredEvidence: "hasil test" },
    ]);
  });
});

describe("SWARM fondasi beta.11", () => {
  it("perintah SWARM membuat work item, run, slot terdaftar, tugas kepala; deklarasi mengisi slot; Bekukan SWARM menghentikan", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse Redy", employeeIds: EMPLOYEES.map((e) => e.id) });

    // Mode Besar tanpa konfirmasi Redy ditolak.
    expect(() => svc.swarm(created.group.id, "pekerjaan besar", "besar", false)).toThrow(/konfirmasi eksplisit Redy/);

    const started = svc.send(created.group.id, "SWARM aman: audit Grup Chat dan laporkan bukti", "req-swarm-1");
    expect(started.swarm?.run).toMatchObject({ mode: "aman", status: "running", perEmployeeQuota: 3, totalQuota: 15 });
    expect(started.swarm?.runtimeProven).toBe(false);
    expect(started.swarm?.subagents).toHaveLength(15);
    expect(started.swarm?.subagents.every((x) => x.status === "direncanakan")).toBe(true);
    expect(started.workItems[0].title).toContain("SWARM Aman");
    expect(started.tasks).toHaveLength(5);
    expect(started.tasks.map((t) => t.employeeName).sort()).toEqual(["Baxter", "Juno", "Merlin", "Pax", "Pepper"]);
    const baxterTask = [...h.fake.tasks.values()].find((t) => t.employeeName === "Baxter")!;
    expect(baxterTask.prompt).toContain("kepala swarm");
    expect(baxterTask.prompt).toContain("Otak Bersama");
    expect(baxterTask.prompt).toContain("SUBAGEN: nama | tujuan spesifik | bukti wajib");
    expect(baxterTask.prompt).toContain("Menunggu runtime");

    // Kepala mendaftarkan sub-agen di balasan: slotnya terisi, status jujur menunggu runtime.
    baxterTask.state = "done";
    h.fake.answers.set(baxterTask.code, [
      "CLAIM Baxter kepala swarm frontend",
      "SUBAGEN: UI-1 | audit layout Grup | screenshot",
      "SUBAGEN: UI-2 | cek aksesibilitas | hasil test",
      "DONE — pembagian tercatat, bukti: papan SWARM",
    ].join("\n"));
    svc.syncTaskSeq(baxterTask.seq);
    const declared = svc.detail(created.group.id);
    const baxterSubs = declared.swarm!.subagents.filter((x) => x.ownerName === "Baxter");
    expect(baxterSubs.map((x) => [x.name, x.status])).toEqual([
      ["UI-1", "menunggu_runtime"], ["UI-2", "menunggu_runtime"], ["Baxter-S3", "direncanakan"],
    ]);

    // Bekukan SWARM: kepala aktif dibatalkan, run + sub-agen dibekukan, perintah baru ditolak.
    const frozen = svc.swarmFreeze(created.group.id);
    expect(frozen.group.frozenAt).not.toBeNull();
    expect(frozen.swarm?.run?.status).toBe("frozen");
    expect(frozen.swarm?.subagents.every((x) => x.status === "dibekukan")).toBe(true);
    expect(frozen.tasks.filter((t) => t.status === "claim")).toHaveLength(0);
    expect(() => svc.swarm(created.group.id, "lagi", "aman", false)).toThrow(/dibekukan/);
    // Resume grup tidak menghidupkan run/sub-agen SWARM lama.
    const resumed = svc.resume(created.group.id);
    expect(resumed.group.frozenAt).toBeNull();
    expect(resumed.swarm?.run?.status).toBe("frozen");
    expect(resumed.swarm?.subagents.every((x) => x.status === "dibekukan")).toBe(true);
    h.db.close();
  });
});

describe("SWARM status bukti beta.12", () => {
  it("parser bukti: SUBAGEN-STATUS, dispatched lapangan, marker selesai, BLOCKED runtime", () => {
    expect(parseSubagentEvidence([
      "SUBAGEN-STATUS: UI-1 | dispatched | mulai audit",
      "SUBAGEN-STATUS: UI-1 | selesai | marker SWARM-UI1-OK",
      "Merlin-QA-Bukti dispatched paralel, hasil belum kembali",
      "BLOCKED: runtime sub-agen belum terbukti",
    ].join("\n"), ["UI-1", "Merlin-QA-Bukti"])).toEqual(expect.arrayContaining([
      { name: "UI-1", status: "selesai", evidence: "marker SWARM-UI1-OK" },
      expect.objectContaining({ name: "Merlin-QA-Bukti", status: "berjalan" }),
      expect.objectContaining({ name: "*", status: "terhambat" }),
    ]));
    expect(parseSubagentEvidence("DONE tanpa menyebut sub-agen", ["UI-1"])).toEqual([]);
  });

  it("bukti selesai mengalahkan Menunggu runtime dan tetap Selesai setelah Bekukan; dispatched = Berjalan", () => {
    const h = openGroupStore();
    const svc = h.make();
    const created = svc.create({ name: "Tim Muse Redy", employeeIds: EMPLOYEES.map((e) => e.id) });
    svc.send(created.group.id, "SWARM aman: uji status bukti", "req-swarm-12");
    const junoTask = [...h.fake.tasks.values()].find((t) => t.employeeName === "Juno")!;
    junoTask.state = "done";
    h.fake.answers.set(junoTask.code, [
      "CLAIM Juno kepala swarm",
      "SUBAGEN: Juno-S1 | cek satu | marker",
      "SUBAGEN: Juno-S2 | cek dua | marker",
      "SUBAGEN-STATUS: Juno-S1 | selesai | marker SWARM-S1-OK",
      "Juno-S2 dispatched paralel",
      "DONE marker MUSE4AI-SWARM-BETA12-JUNO",
    ].join("\n"));
    svc.syncTaskSeq(junoTask.seq);
    const detail = svc.detail(created.group.id);
    const junoSubs = detail.swarm!.subagents.filter((x) => x.ownerName === "Juno");
    expect(junoSubs.map((x) => [x.name, x.status])).toEqual([
      ["Juno-S1", "selesai"], ["Juno-S2", "berjalan"], ["Juno-S3", "direncanakan"],
    ]);
    expect(junoSubs[0].evidence).toContain("SWARM-S1-OK");
    expect(detail.swarm?.runtimeProven).toBe(true);
    const frozen = svc.swarmFreeze(created.group.id);
    const frozenJuno = frozen.swarm!.subagents.filter((x) => x.ownerName === "Juno");
    expect(frozenJuno.map((x) => x.status)).toEqual(["selesai", "dibekukan", "dibekukan"]);
    expect(frozen.tasks.filter((t) => ["claim", "working"].includes(t.status))).toHaveLength(0);
    h.db.close();
  });
});
