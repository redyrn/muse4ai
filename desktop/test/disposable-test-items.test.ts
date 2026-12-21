import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/main/db";
import { GroupService, type GroupStaff } from "../src/main/groups";
import { Repo } from "../src/main/repo";
import { TEST_ITEM_LABEL, TEST_SANDBOX_EMPLOYEE_ID } from "../src/shared/groups";
import type { EmployeeView, Task } from "../src/shared/employee/types";
import { sqlite } from "./helpers";

const dirs: string[] = [];
const dbs: { close(): void }[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) { try { db.close(); } catch { /* already closed */ } }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmpDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(d);
  return d;
}

const EMPLOYEES: EmployeeView[] = [
  {
    id: "em_juno", name: "Juno", handle: "juno", description: "Lead", avatar: 0, accountId: "acc-juno",
    swapMode: "merge", autoSwap: false, syncedAt: null, syncError: null, syncErrorAt: null, skipped: [],
    createdAt: 1, updatedAt: 1, rev: 1, status: "idle", accountAlias: "Juno", fileCount: 0, totalBytes: 0,
    currentTask: null, openTasks: 0, runningTasks: 0, accountTrouble: null, progress: null, suggestion: null,
  },
];

function createEnv() {
  const dir = tmpDir("m4-test-items-");
  const file = path.join(dir, "data.sqlite");
  const backups = path.join(dir, "backups");
  const opened = openDatabase(sqlite, file, backups);
  dbs.push(opened.db);
  for (const e of EMPLOYEES) {
    opened.db.prepare("INSERT INTO employees(id,name,name_key,handle,description,avatar,account_id,created_at,updated_at,rev) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(e.id, e.name, e.name.toLowerCase(), e.handle, e.description, e.avatar, e.accountId, 1, 1, 1);
  }
  const tasks = new Map<string, Task>();
  const turns = new Map<string, { no: number; message: string; answer: string | null }[]>();
  let assignCalls = 0;
  let replyCalls = 0;
  let cancelCalls = 0;
  let seq = 0;
  const staff: GroupStaff = {
    employees: { list: () => EMPLOYEES },
    tasks: {
      assignOnce(input) {
        assignCalls += 1;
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
        const list = turns.get(task.code) ?? [];
        return {
          task,
          turns: list.map((t) => ({
            no: t.no, message: t.message, state: t.answer ? "done" : "queued",
            jobId: null, accountId: task.accountId, carried: false, error: null,
            createdAt: t.no, startedAt: t.no, endedAt: t.answer ? t.no + 1 : null,
            answer: t.answer ? { text: t.answer, truncated: false } : null,
            files: [], jobState: t.answer ? "completed" : null,
          })),
          events: [],
        } as never;
      },
      reply(code, message) {
        replyCalls += 1;
        const t = this.get(code);
        if (t.state !== "done") throw new Error("Hanya bisa membalas tugas yang sudah selesai");
        const list = turns.get(t.code)!;
        list.push({ no: list.length + 1, message: String(message), answer: null });
        t.state = "queued";
        t.turnCount = list.length;
        return t;
      },
      cancel(code) {
        cancelCalls += 1;
        const t = this.get(code);
        t.state = "cancelled";
        return t;
      },
    },
  };
  let now = 1_766_200_000_000;
  const service = new GroupService(new Repo(opened.db), staff, () => undefined, () => ++now);
  const finishLatest = (code: string, text: string) => {
    const t = tasks.get(code)!;
    const list = turns.get(code)!;
    list[list.length - 1].answer = text;
    t.state = "done";
    t.error = null;
  };
  return {
    db: opened.db,
    service,
    finishLatest,
    counts: () => ({ assignCalls, replyCalls, cancelCalls }),
  };
}

describe("disposable isolated test items (item uji sekali pakai)", () => {
  it("creates a clearly labeled test decision without creating real employee tasks or work items", () => {
    const env = createEnv();
    const grp = env.service.create({ name: "Tim Muse", employeeIds: ["em_juno"] });
    const after = env.service.createTestDecision(grp.group.id, { kind: "blocked" });

    expect(env.counts().assignCalls).toBe(0);
    expect(after.workItems).toHaveLength(0);
    expect(after.decisions).toHaveLength(1);
    expect(after.tasks).toHaveLength(1);

    const d = after.decisions[0];
    const t = after.tasks[0];
    expect(d.isTest).toBe(true);
    expect(t.isTest).toBe(true);
    expect(d.title).toContain(TEST_ITEM_LABEL);
    expect(d.title).toMatch(/UJI-\d{8}-\d{6}-[A-Z0-9]{4}/);
    expect(t.employeeId).toBe(TEST_SANDBOX_EMPLOYEE_ID);
    expect(t.employeeTaskCode).toBeNull();
    expect(d.workItemId).toBeNull();
    expect(t.workItemId).toBeNull();
  });

  it("creates an isolated test task without touching real employee tasks", () => {
    const env = createEnv();
    const grp = env.service.create({ name: "Tim Muse", employeeIds: ["em_juno"] });
    const after = env.service.createTestTask(grp.group.id, { status: "review", label: "Smoke GUI" });

    expect(env.counts().assignCalls).toBe(0);
    expect(after.tasks).toHaveLength(1);
    const t = after.tasks[0];
    expect(t.isTest).toBe(true);
    expect(t.status).toBe("review");
    expect(t.title).toContain(TEST_ITEM_LABEL);
    expect(t.title).toContain("Smoke GUI");
  });

  it("resolves and steers test items without touching real decisions, real tasks, or staff.tasks.reply", () => {
    const env = createEnv();
    const grp = env.service.create({ name: "Tim Muse", employeeIds: ["em_juno"] });
    const withReal = env.service.send(grp.group.id, "@juno keputusan nyata untuk produksi", "req-real-1");
    const realTask = withReal.tasks[0];
    env.finishLatest(realTask.employeeTaskCode!, "BLOCKED: kendala nyata yang tidak boleh disentuh");
    const realLoaded = env.service.detail(grp.group.id);
    const realDecision = realLoaded.decisions.find((d) => !d.isTest)!;
    const beforeCalls = env.counts();

    const withTest = env.service.createTestDecision(grp.group.id, { kind: "blocked" });
    const testDecision = withTest.decisions.find((d) => d.isTest)!;
    const testTask = withTest.tasks.find((t) => t.isTest)!;
    expect(withTest.decisions.filter((d) => d.status === "open")).toHaveLength(2);

    // Steer test task: must NOT invoke staff.tasks.reply
    const steered = env.service.steerTask({
      groupTaskId: testTask.id,
      text: "koreksi uji saja",
      clientRequestId: "steer-test-12345",
    });
    expect(env.counts().replyCalls).toBe(beforeCalls.replyCalls);
    expect(steered.steers.find((s) => s.groupTaskId === testTask.id)?.status).toBe("sent");

    // Resolve test decision: badge drops from 2 to 1, real decision stays open
    const resolved = env.service.resolveDecision(testDecision.id, "bukti uji paste OK");
    expect(resolved.decisions.filter((d) => d.status === "open")).toHaveLength(1);
    expect(resolved.decisions.find((d) => d.id === realDecision.id)?.status).toBe("open");
    expect(resolved.decisions.find((d) => d.id === testDecision.id)?.status).toBe("resolved");
    expect(resolved.decisions.find((d) => d.id === testDecision.id)?.evidence).toBe("bukti uji paste OK");
    expect(resolved.tasks.find((t) => t.id === realTask.id)?.status).toBe("blocked");
  });

  it("rejects deleting real items even when their title mimics the test label", () => {
    const env = createEnv();
    const grp = env.service.create({ name: "Tim Muse", employeeIds: ["em_juno"] });
    const withReal = env.service.send(grp.group.id, `@juno ${TEST_ITEM_LABEL} palsu`, "req-mimic-1");
    const realTask = withReal.tasks[0];
    env.finishLatest(realTask.employeeTaskCode!, `BLOCKED: ${TEST_ITEM_LABEL} tiruan`);
    const loaded = env.service.detail(grp.group.id);
    const realDecision = loaded.decisions[0];

    expect(realTask.isTest).toBe(false);
    expect(realDecision.isTest).toBe(false);
    expect(() => env.service.deleteTestItem(grp.group.id, "decision", realDecision.id)).toThrow(/Ditolak/i);
    expect(() => env.service.deleteTestItem(grp.group.id, "task", realTask.id)).toThrow(/Ditolak/i);

    const check = env.service.detail(grp.group.id);
    expect(check.decisions.some((d) => d.id === realDecision.id)).toBe(true);
    expect(check.tasks.some((t) => t.id === realTask.id)).toBe(true);
  });

  it("deletes single test items and cleans up leftover test items without touching real items", () => {
    const env = createEnv();
    const grp = env.service.create({ name: "Tim Muse", employeeIds: ["em_juno"] });
    const withReal = env.service.send(grp.group.id, "@juno tugas asli", "req-keep-1");
    const realTask = withReal.tasks[0];
    env.finishLatest(realTask.employeeTaskCode!, "BLOCKED: keputusan asli");
    env.service.detail(grp.group.id);

    const d1 = env.service.createTestDecision(grp.group.id, { kind: "blocked" });
    const testDec1 = d1.decisions.find((d) => d.isTest)!;
    const afterDeleteDec = env.service.deleteTestItem(grp.group.id, "decision", testDec1.id);
    expect(afterDeleteDec.decisions.filter((d) => d.isTest)).toHaveLength(0);
    expect(afterDeleteDec.tasks.filter((t) => t.isTest)).toHaveLength(0);
    expect(afterDeleteDec.decisions.filter((d) => !d.isTest)).toHaveLength(1);

    // Create multiple leftover test items (decision + task + steer) then cleanup all
    env.service.createTestDecision(grp.group.id, { kind: "review" });
    const withTask = env.service.createTestTask(grp.group.id, { status: "blocked" });
    const t2 = withTask.tasks.find((t) => t.isTest && t.status === "blocked")!;
    env.service.steerTask({ groupTaskId: t2.id, text: "steer uji", clientRequestId: "steer-cleanup-01" });

    const cleaned = env.service.cleanupTestItems(grp.group.id);
    expect(cleaned.decisions.filter((d) => d.isTest)).toHaveLength(0);
    expect(cleaned.tasks.filter((t) => t.isTest)).toHaveLength(0);
    expect(cleaned.steers).toHaveLength(0);
    expect(cleaned.decisions.filter((d) => !d.isTest)).toHaveLength(1);
    expect(cleaned.tasks.filter((t) => !t.isTest)).toHaveLength(1);
  });
});
