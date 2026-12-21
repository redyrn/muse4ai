import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/main/db";
import { GeminiMcpService } from "../src/main/geminiMcp";
import { Repo } from "../src/main/repo";
import { redactMcpError, sanitizeBridgeUrl } from "../src/shared/geminiMcp";
import { sqlite } from "./helpers";

const dirs: string[] = [];
const dbs: { close(): void }[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  for (const s of servers.splice(0)) {
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  for (const db of dbs.splice(0)) { try { db.close(); } catch { /* already closed */ } }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m4-gmcp-"));
  dirs.push(dir);
  const opened = openDatabase(sqlite, path.join(dir, "data.sqlite"), path.join(dir, "backups"));
  dbs.push(opened.db);
  return { service: new GeminiMcpService(new Repo(opened.db)) };
}

async function startTestBridge() {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      const msg = JSON.parse(body || "{}");
      res.writeHead(200, { "content-type": "application/json" });
      if (msg.method === "initialize") {
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { serverInfo: { name: "gemini-plus-bridge", version: "1.0" } } }));
        return;
      }
      if (msg.method === "tools/call" && msg.params?.name === "status") {
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { ok: true, mode: "bridge_http" } }));
        return;
      }
      if (msg.method === "tools/call" && msg.params?.name === "group_test_message") {
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { echo: msg.params.arguments?.text, isTest: true } }));
        return;
      }
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { ok: true } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  servers.push(server);
  const addr = server.address() as { port: number };
  return `http://127.0.0.1:${addr.port}/mcp`;
}

describe("Item 4 — MCP Gemini Plus bridge/adapter", () => {
  it("reports honest unconfigured status and rejects mocked sends when not connected", async () => {
    const { service } = setup();
    const st = service.status();
    expect(st.status).toBe("unconfigured");
    expect(st.endpointUrl).toBe("");

    const sent = await service.sendTestMessage({ groupId: "grp-test", text: "halo uji", isTest: true });
    expect(sent.ok).toBe(false);
    expect(sent.reply).toBeUndefined();
    expect(service.cleanupTestMessages("grp-test").deleted).toBe(1);
  });

  it("rejects credentials in URL and redacts secret patterns in errors", () => {
    expect(sanitizeBridgeUrl("https://user:pass@example.com/mcp").ok).toBe(false);
    expect(sanitizeBridgeUrl("ftp://example.com/mcp").ok).toBe(false);
    expect(redactMcpError("Authorization: Bearer abc12345 failed")).toContain("[REDACTED]");
    expect(redactMcpError("api_key=sk-test-secret")).not.toContain("sk-test-secret");
  });

  it("connects to real HTTP bridge, sends/receives test message, runs allow-listed read-only tool, and cleans up", async () => {
    const { service } = setup();
    const url = await startTestBridge();

    service.configure({ enabled: true, endpointUrl: url, participantName: "Gemini Plus (Bridge)" });
    const hc = await service.healthCheck();
    expect(hc.status).toBe("connected");
    expect(hc.lastLatencyMs).not.toBeNull();

    const ro = await service.readOnlyCall("status");
    expect(ro.ok).toBe(true);
    expect(ro.result).toContain("bridge_http");

    await expect(service.readOnlyCall("delete_everything")).rejects.toThrow(/ditolak/i);
    await expect(service.sendTestMessage({ groupId: "grp-1", text: "bukan uji", isTest: false })).rejects.toThrow(/Ditolak/i);

    const sent = await service.sendTestMessage({ groupId: "grp-uji", text: "pesan uji disposable", isTest: true });
    expect(sent.ok).toBe(true);
    expect(sent.reply?.body).toContain("pesan uji disposable");

    const cleaned = service.cleanupTestMessages("grp-uji");
    expect(cleaned.deleted).toBe(2);
    expect(cleaned.remainingTest).toBe(0);
  });
});
