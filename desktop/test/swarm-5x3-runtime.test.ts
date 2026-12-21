import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/main/db";
import { GroupService, type GroupStaff } from "../src/main/groups";
import { Repo } from "../src/main/repo";
import type { EmployeeView, Task } from "../src/shared/employee/types";
import { sqlite } from "./helpers";

const dirs: string[] = [];
const dbs: { close(): void }[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) { try { db.close(); } catch { /* already closed */ } }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const TEAM: EmployeeView[] = [
  ["em_juno", "Juno", "juno", "Full-stack", 0],
  ["em_baxter", "Baxter", "baxter", "Frontend", 1],
  ["em_pepper", "Pepper", "pepper", "Backend", 2],
  ["em_merlin", "Merlin", "merlin", "QA Reviewer", 3],
  ["em_pax", "Pax", "pax", "QA Dokumentasi", 4],
].map(([id, name, handle, description, avatar]) => ({
  id: String(id), name: String(name), handle: String(handle), description: String(description), avatar: Number(avatar),
  accountId: `acc-${handle}`, swapMode: "merge", autoSwap: false, syncedAt: null, syncError: null, syncErrorAt: null,
  skipped: [], createdAt: 1, updatedAt: 1, rev: 1, status: "idle", accountAlias: String(name), fileCount: 0, totalBytes: 0,
  currentTask: null, openTasks: 0, runningTasks: 0, accountTrouble: null, progress: null, suggestion: null,
}));

function setupSwarmEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m4-swarm5x3-"));
  dirs.push(dir);
  const opened = openDatabase(sqlite, path.join(dir, "data.sqlite"), path.join(dir, "backups"));
  dbs.push(opened.db);
  for (const e of TEAM) {
    opened.db.prepare("INSERT INTO employees(id,name,name_key,handle,description,avatar,account_id,created_at,updated_at,rev) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(e.id, e.name, e.name.toLowerCase(), e.handle, e.description, e.avatar, e.accountId, 1, 1, 1);
  }
  const tasks = new Map<string, Task>();
  const turns = new Map<string, { no: number; message: string; answer: string | null }[]>();
  let seq = 0;
  const staff: GroupStaff = {
    employees: { list: () => TEAM },
    tasks: {
      assignOnce(input) {
        const e = TEAM.find((x) => x.id === input.employee)!;
        seq += 1;
        const t: Task = {
          seq, code: `S-${String(seq).padStart(4, "0")}`, employeeId: e.id, employeeName: e.name,
          employeeHandle: e.handle, title: String(input.title ?? ""), prompt: String(input.prompt),
          state: "queued", ownerId: null, ownerLabel: null, turnCount: 1, accountId: e.accountId,
          conversationId: null, jobId: null, error: null, note: null,
          createdAt: seq, updatedAt: seq, startedAt: null, endedAt: null, rev: seq,
        };
        tasks.set(t.code, t);
        turns.set(t.code, [{ no: 1, message: t.prompt, answer: null }]);
        return { task: t, replayed: false };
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
        const t = this.get(code);
        const list = turns.get(t.code)!;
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
  let now = 1_766_300_100_000;
  const service = new GroupService(new Repo(opened.db), staff, () => undefined, () => ++now);
  const finish = (code: string, text: string) => {
    const t = tasks.get(code)!;
    const list = turns.get(code)!;
    list[list.length - 1].answer = text;
    t.state = "done";
  };
  return { db: opened.db, service, finish };
}

describe("Item 2 — SWARM runtime penuh 5x3 (15 tugas uji disposable)", () => {
  it("runs 5 employees x 3 tasks with owner, steer, decision escalation, idempotency, and clean isolation", () => {
    const env = setupSwarmEnv();
    const grp = env.service.create({ name: "Grup Uji SWARM 5x3", employeeIds: TEAM.map((e) => e.id) });

    // Seed 1 real task + decision that must remain untouched after SWARM cleanup
    const withReal = env.service.send(grp.group.id, "@juno tugas produksi asli", "req-real-prod-1");
    const realTask = withReal.tasks[0];
    env.finish(realTask.employeeTaskCode!, "BLOCKED: keputusan asli tidak boleh berubah");
    const realLoaded = env.service.detail(grp.group.id);
    const realDecision = realLoaded.decisions.find((d) => !d.isTest)!;

    // 1. Trigger SWARM aman (5 employees x 3 subagent slots = 15) + idempotency check
    const swarm1 = env.service.swarm(grp.group.id, "Uji SWARM 5x3 disposable", "aman", false, "swarm-5x3-idem-1");
    const swarm2 = env.service.swarm(grp.group.id, "Uji SWARM 5x3 disposable", "aman", false, "swarm-5x3-idem-1");
    expect(swarm1.swarm?.run?.perEmployeeQuota).toBe(3);
    expect(swarm1.swarm?.run?.totalQuota).toBe(15);
    expect(swarm1.swarm?.subagents).toHaveLength(15);
    expect(swarm2.swarm?.subagents).toHaveLength(15); // idempotent: no duplicates!

    // 2. Assign owner on the SWARM work item
    const swarmWorkId = swarm1.swarm!.run!.workItemId!;
    const owned = env.service.setWorkItemOwner(swarmWorkId, "em_juno");
    expect(owned.workItems.find((w) => w.id === swarmWorkId)?.ownerEmployeeId).toBe("em_juno");

    // 3. Create 5 x 3 = 15 disposable isolated test tasks (label per employee + slot)
    const testTaskIds: string[] = [];
    for (const e of TEAM) {
      for (let slot = 1; slot <= 3; slot += 1) {
        const status = slot === 1 ? "working" : slot === 2 ? "review" : "blocked";
        const after = env.service.createTestTask(grp.group.id, { status, label: `${e.name}-S${slot}` });
        const created = after.tasks.find((t) => t.isTest && t.title.includes(`${e.name}-S${slot}`))!;
        expect(created).toBeTruthy();
        testTaskIds.push(created.id);
      }
    }
    expect(testTaskIds).toHaveLength(15);

    // 4. Steer all 15 disposable tasks (working -> queued FIFO, review/blocked -> sent immediately)
    let queuedCount = 0;
    let sentCount = 0;
    for (let i = 0; i < testTaskIds.length; i += 1) {
      const st = env.service.steerTask({
        groupTaskId: testTaskIds[i],
        text: `Koreksi uji slot ${i + 1}`,
        clientRequestId: `swarm5x3-steer-${String(i + 1).padStart(2, "0")}`,
      });
      const rec = st.steers.find((s) => s.groupTaskId === testTaskIds[i])!;
      if (rec.status === "queued") queuedCount += 1;
      else if (rec.status === "sent") sentCount += 1;
    }
    expect(queuedCount).toBe(5);
    expect(sentCount).toBe(10);

    // 5. Escalate 1 disposable test decision and resolve it
    const withDec = env.service.createTestDecision(grp.group.id, { kind: "blocked", label: "Eskalasi SWARM" });
    const testDec = withDec.decisions.find((d) => d.isTest)!;
    const afterRes = env.service.resolveDecision(testDec.id, "bukti resolusi uji SWARM 5x3");
    expect(afterRes.decisions.find((d) => d.id === testDec.id)?.status).toBe("resolved");

    // 6. Complete cleanup of all disposable test items; real decision/task must be untouched
    const cleaned = env.service.cleanupTestItems(grp.group.id);
    expect(cleaned.tasks.filter((t) => t.isTest)).toHaveLength(0);
    expect(cleaned.decisions.filter((d) => d.isTest)).toHaveLength(0);
    expect(cleaned.steers).toHaveLength(0);
    expect(cleaned.decisions.find((d) => d.id === realDecision.id)?.status).toBe("open");
    expect(cleaned.tasks.find((t) => t.id === realTask.id)?.status).toBe("blocked");
  });
});
