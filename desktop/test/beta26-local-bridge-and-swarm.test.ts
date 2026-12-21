import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  assertLoopbackHost,
  createLocalGeminiBridgeServer,
  deleteTestRowGuarded,
  inspectBaseline,
  LOCAL_BRIDGE_LABEL,
  redactText,
  runSwarmLiveTest,
  validateUpstreamUrl,
} from "../cli/muse4ai-local-tools.mjs";

function createTestDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, auto_approve INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE auto_approval_audit (id TEXT PRIMARY KEY);
    CREATE TABLE chat_groups (id TEXT PRIMARY KEY, name TEXT, description TEXT, created_at INTEGER, updated_at INTEGER, rev INTEGER);
    CREATE TABLE chat_group_tasks (
      id TEXT PRIMARY KEY, group_id TEXT, message_id TEXT, employee_id TEXT, employee_name TEXT, employee_handle TEXT,
      title TEXT, prompt TEXT, status TEXT, created_at INTEGER, updated_at INTEGER, rev INTEGER, dedup_key TEXT, follow_up_owner TEXT, is_test INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE chat_group_steers (
      id TEXT PRIMARY KEY, group_id TEXT, work_item_id TEXT, group_task_id TEXT, text TEXT, status TEXT,
      client_request_id TEXT, created_at INTEGER, delivered_at INTEGER, error TEXT, is_test INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE chat_group_decisions (
      id TEXT PRIMARY KEY, group_id TEXT, work_item_id TEXT, group_task_id TEXT, kind TEXT, title TEXT, detail TEXT,
      status TEXT, critical INTEGER, priority INTEGER, dedup_key TEXT, created_at INTEGER, resolved_at INTEGER, evidence TEXT, is_test INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE chat_group_swarm_runs (
      id TEXT PRIMARY KEY, group_id TEXT, work_item_id TEXT, mode TEXT, goal TEXT, status TEXT, per_employee_quota INTEGER, total_quota INTEGER, created_at INTEGER, updated_at INTEGER
    );
    CREATE TABLE chat_group_swarm_subagents (
      id TEXT PRIMARY KEY, run_id TEXT, group_id TEXT, owner_employee_id TEXT, owner_name TEXT, name TEXT, purpose TEXT, allowed_files TEXT, required_evidence TEXT, status TEXT, created_at INTEGER, updated_at INTEGER, evidence TEXT
    );
    CREATE TABLE gemini_mcp_config (id TEXT PRIMARY KEY, status TEXT, enabled INTEGER, endpoint_url TEXT);
    CREATE TABLE gemini_mcp_messages (id TEXT PRIMARY KEY, group_id TEXT, direction TEXT, body TEXT, is_test INTEGER, status TEXT, error TEXT, created_at INTEGER);
  `);
  // Seed real data that must NEVER be touched
  db.prepare("INSERT INTO accounts(id, auto_approve) VALUES('acc_real_1', 0)").run();
  db.prepare("INSERT INTO chat_groups(id, name, description, created_at, updated_at, rev) VALUES('grp_real', 'Grup Asli', 'Asli', 1, 1, 1)").run();
  db.prepare("INSERT INTO chat_group_decisions(id, group_id, kind, title, status, critical, priority, created_at, is_test) VALUES('dec_real_1', 'grp_real', 'approval', 'Keputusan Asli', 'open', 0, 1, 1, 0)").run();
  db.prepare("INSERT INTO chat_group_tasks(id, group_id, employee_id, employee_name, employee_handle, title, prompt, status, created_at, updated_at, rev, is_test) VALUES('task_real_1', 'grp_real', 'em_juno', 'Juno', 'juno', 'Tugas Asli', 'Asli', 'queued', 1, 1, 1, 0)").run();
  db.prepare("INSERT INTO gemini_mcp_config(id, status, enabled, endpoint_url) VALUES('gemini_plus_default', 'unconfigured', 0, '')").run();
  return db;
}

describe("beta.26 local Gemini-via-Bansos bridge", () => {
  it("enforces loopback-only bind and rejects WindowsPCAgent ports 8767/8768", () => {
    expect(() => assertLoopbackHost("0.0.0.0")).toThrow(/127\.0\.0\.1/);
    expect(() => assertLoopbackHost("localhost")).toThrow(/127\.0\.0\.1/);
    expect(assertLoopbackHost("127.0.0.1")).toBe("127.0.0.1");
    expect(() => validateUpstreamUrl("http://127.0.0.1:8767/mcp")).toThrow(/WindowsPCAgent/);
    expect(() => validateUpstreamUrl("http://127.0.0.1:8768/")).toThrow(/WindowsPCAgent/);
    expect(() => validateUpstreamUrl("http://example.com/v1/chat/completions")).toThrow(/loopback/);
  });

  it("serves honest health/initialize labels and forwards chat to mock upstream without leaking secrets", async () => {
    let mode: "ok" | "empty" | "fail" = "ok";
    const mockUpstream = http.createServer(async (_req, res) => {
      if (mode === "fail") {
        res.writeHead(502, { "content-type": "text/plain" });
        res.end("upstream failed with Bearer secret_token_12345");
        return;
      }
      if (mode === "empty") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ model: "models/gemini-3.1-flash-lite-preview", choices: [{ message: { content: "Halo dari mock Gemini lokal!" } }] }));
    });
    await new Promise<void>((resolve) => mockUpstream.listen(0, "127.0.0.1", () => resolve()));
    const upAddr = mockUpstream.address();
    const upPort = typeof upAddr === "object" && upAddr ? upAddr.port : 0;

    const bridge = createLocalGeminiBridgeServer({
      host: "127.0.0.1",
      port: 0,
      upstreamUrl: `http://127.0.0.1:${upPort}/v1/chat/completions`,
      model: "auto-low",
    });
    const info = await bridge.listen();
    try {
      const hRes = await fetch(`http://127.0.0.1:${info.port}/health`);
      const hJson = await hRes.json() as Record<string, unknown>;
      expect(hRes.status).toBe(200);
      expect(hJson.label).toBe(LOCAL_BRIDGE_LABEL);
      expect(hJson.isGeminiPlusWeb).toBe(false);
      expect(hJson.geminiPlusWebStatus).toBe("unconfigured");

      const okRes = await fetch(info.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "group_test_message", arguments: { text: "Tes", isTest: true } } }),
      });
      expect(okRes.status).toBe(200);
      const okJson = await okRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
      expect(okJson.result.isError).toBe(false);
      const innerOk = JSON.parse(okJson.result.content[0].text);
      expect(innerOk.reply).toBe("Halo dari mock Gemini lokal!");
      expect(innerOk.isGeminiPlusWeb).toBe(false);

      mode = "empty";
      const emptyRes = await fetch(info.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "group_test_message", arguments: { text: "Tes kosong", isTest: true } } }),
      });
      expect(emptyRes.status).toBe(502);
      const emptyJson = await emptyRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
      expect(emptyJson.result.isError).toBe(true);
      expect(emptyJson.result.content[0].text).toContain("kosong");

      mode = "fail";
      const failRes = await fetch(info.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "group_test_message", arguments: { text: "Tes gagal", isTest: true } } }),
      });
      expect(failRes.status).toBe(502);
      const failJson = await failRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
      expect(failJson.result.content[0].text).not.toContain("secret_token_12345");
      expect(failJson.result.content[0].text).toContain("[REDACTED]");
      expect(redactText("Authorization: Bearer abc123")).toBe("[REDACTED]");
    } finally {
      await bridge.close();
      await new Promise<void>((resolve) => mockUpstream.close(() => resolve()));
    }
  });
});

describe("beta.26 SWARM live 5x3 runner & hard is_test=1 guard", () => {
  it("refuses deleting real rows, runs idempotent 5x3=15 matrix, and preserves exact baseline after cleanup", () => {
    const db = createTestDb();
    try {
      expect(() => deleteTestRowGuarded(db, "chat_group_decisions", "dec_real_1")).toThrow(/GUARD DITOLAK/);
      expect(() => deleteTestRowGuarded(db, "chat_group_tasks", "task_real_1")).toThrow(/GUARD DITOLAK/);

      const before = inspectBaseline(db);
      const run1 = runSwarmLiveTest(db, { runKey: "t_idem", keep: true });
      const run2 = runSwarmLiveTest(db, { runKey: "t_idem", keep: true });
      expect(run1.ok).toBe(true);
      expect(run2.ok).toBe(true);
      expect(run1.counts.tasksCreatedForRun).toBe(15);
      expect(run2.counts.tasksCreatedForRun).toBe(15);
      expect(run1.counts.steersQueued).toBe(5);
      expect(run1.counts.steersSent).toBe(10);
      expect(run1.counts.escalationDecision?.status).toBe("resolved");

      const runClean = runSwarmLiveTest(db, { runKey: "t_idem", keep: false });
      expect(runClean.baselineAfter).toEqual(before);
    } finally {
      db.close();
    }
  });
});