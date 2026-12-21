import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/main/db";
import { GroupService, type GroupStaff } from "../src/main/groups";
import { Repo } from "../src/main/repo";
import { Updater } from "../src/main/updater";
import { isAllowedUpdateRedirect, parseManifest, UPDATE_MANIFEST_URL } from "../src/shared/updates";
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
  {
    id: "em_baxter", name: "Baxter", handle: "baxter", description: "Dev", avatar: 1, accountId: "acc-baxter",
    swapMode: "merge", autoSwap: false, syncedAt: null, syncError: null, syncErrorAt: null, skipped: [],
    createdAt: 1, updatedAt: 1, rev: 1, status: "idle", accountAlias: "Baxter", fileCount: 0, totalBytes: 0,
    currentTask: null, openTasks: 0, runningTasks: 0, accountTrouble: null, progress: null, suggestion: null,
  },
];

function createGroupEnv() {
  const dir = tmpDir("m4-b19-grp-");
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
        if (t.state !== "done") throw new Error("Hanya bisa membalas tugas yang sudah selesai");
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
  let now = 1_700_000_000_000;
  const service = new GroupService(new Repo(opened.db), staff, () => undefined, () => ++now);
  const finishLatest = (code: string, text: string) => {
    const t = tasks.get(code)!;
    const list = turns.get(code)!;
    list[list.length - 1].answer = text;
    t.state = "done";
    t.error = null;
  };
  return { db: opened.db, file, backups, service, tasks, turns, finishLatest };
}

describe("beta.19 regressions", () => {
  it("Bug 1: allows same-repo GitHub releases redirects and surfaces HTTP 404 instead of invalid update info", async () => {
    expect(isAllowedUpdateRedirect(
      UPDATE_MANIFEST_URL,
      "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.19/latest.json",
    )).toBe(true);
    expect(isAllowedUpdateRedirect(
      UPDATE_MANIFEST_URL,
      "https://github.com/other/repo/releases/download/v2.1.1-beta.19/latest.json",
    )).toBe(false);

    const dir = tmpDir("m4-b19-upd-");
    const u = new Updater({
      version: "2.1.1-beta.19",
      schema: 13,
      manifestUrl: UPDATE_MANIFEST_URL,
      fetch: async () => {
        const r = new Response("Not Found", { status: 404 });
        Object.defineProperty(r, "url", { value: "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.19/latest.json" });
        return r;
      },
      updatesDir: path.join(dir, "updates"),
      roamingDir: path.join(dir, "roaming"),
      layout: null,
      autoCheck: () => false,
      locale: () => "en",
      diskFree: async () => 1_000_000_000,
      inFlight: () => 0,
      spawnDetached: () => undefined,
      quit: () => undefined,
      emit: () => undefined,
      announce: () => undefined,
      log: () => undefined,
    });
    u.init(13);
    const s = await u.check();
    expect(s.error).toBe("Website trả mã 404");
  });

  it("Bug 1: make-update-manifest.mjs generates a valid windows-only latest.json", () => {
    const dir = tmpDir("m4-b19-man-");
    const win = path.join(dir, "Muse4AI-2.1.1-beta.20-Setup-win-x64.exe");
    fs.writeFileSync(win, Buffer.alloc(1_200_000, 7));
    const out = path.join(dir, "latest.json");
    execFileSync(process.execPath, [
      path.resolve(__dirname, "../scripts/make-update-manifest.mjs"),
      "--version", "2.1.1-beta.20",
      "--date", "2026-12-21",
      "--windows", win,
      "--out", out,
    ]);
    const manifest = JSON.parse(fs.readFileSync(out, "utf8"));
    expect(manifest.android).toBeUndefined();
    expect(parseManifest(manifest, UPDATE_MANIFEST_URL).ok).toBe(true);
  });

  it("Bug 2: Groups.tsx binds Keputusan evidence input onChange to [d.key] matching value and disabled", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/renderer/screens/Groups.tsx"), "utf8");
    const idx = src.indexOf("Bukti kendala teratasi");
    expect(idx).toBeGreaterThan(-1);
    const block = src.slice(idx, idx + 400);
    expect(block).toContain("value={resolutionEvidence[d.key] ?? \"\"}");
    expect(block).toContain("[d.key]: e.target.value");
    expect(block).not.toContain("[d.task.id]: e.target.value");
  });

  it("Bug 3 & 4: resolving 4 decisions decrements badge 4->3->2->1->0, evidence persists, owner & steer work E2E", () => {
    const env = createGroupEnv();
    const g = env.service.create({ name: "Tim Beta19", employeeIds: ["em_juno", "em_baxter"] });
    const sent = env.service.send(g.group.id, "@juno kerjakan perbaikan beta.19", "req-b19-1");
    const t = sent.tasks[0];
    const workItemId = t.workItemId!;
    const code = t.employeeTaskCode!;

    // Owner: assign, reject non-member, persist, clear.
    const owned = env.service.setWorkItemOwner(workItemId, "em_juno");
    expect(owned.workItems[0].ownerEmployeeId).toBe("em_juno");
    expect(owned.workItems[0].ownerName).toBe("Juno");
    expect(() => env.service.setWorkItemOwner(workItemId, "em_stranger")).toThrow();

    // 4 distinct decision signals -> badge open = 4
    env.finishLatest(code, [
      "BLOCKED: Endpoint update 404 tanpa latest.json",
      "MENUNGGU REVIEW: Perbaikan redirect updater",
      "PERLU PERSETUJUAN: Rilis beta.20 Windows",
      "CRITICAL: Input bukti Keputusan kosong",
    ].join("\n"));
    const synced = env.service.detail(g.group.id);
    const open = synced.decisions.filter((d) => d.status === "open");
    expect(open).toHaveLength(4);
    expect(synced.workItems[0].openDecisionCount).toBe(4);

    // Resolve one by one: 4 -> 3 -> 2 -> 1 -> 0
    for (let i = 0; i < open.length; i++) {
      const ev = `Bukti resolusi #${i + 1} terverifikasi`;
      const after = env.service.resolveDecision(open[i].id, ev);
      expect(after.decisions.filter((d) => d.status === "open")).toHaveLength(3 - i);
      expect(after.workItems[0].openDecisionCount).toBe(3 - i);
      const saved = after.decisions.find((d) => d.id === open[i].id)!;
      expect(saved.status).toBe("resolved");
      expect(saved.evidence).toBe(ev);
    }

    // Steer on review/blocked delivers directly as follow-up on SAME employee task (no duplicate task).
    const beforeTasks = env.service.detail(g.group.id).tasks.length;
    const steered = env.service.steerTask({
      groupTaskId: t.id,
      workItemId,
      text: "Tambahkan validasi SHA-256 dan uji ulang",
      clientRequestId: "steer-b19-001",
    });
    expect(steered.tasks).toHaveLength(beforeTasks);
    expect(steered.steers.find((s) => s.clientRequestId === "steer-b19-001")?.status).toBe("sent");
    expect(env.turns.get(code)?.length).toBe(2);

    // Idempotent retry does not duplicate steer or turn.
    const retried = env.service.steerTask({
      groupTaskId: t.id,
      workItemId,
      text: "Tambahkan validasi SHA-256 dan uji ulang",
      clientRequestId: "steer-b19-001",
    });
    expect(retried.steers).toHaveLength(1);
    expect(env.turns.get(code)?.length).toBe(2);
  });
});
