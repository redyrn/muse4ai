import http from "node:http";
import { describe, expect, it } from "vitest";
import {
  createLocalGeminiBridgeServer,
  isAllowedLoopbackHostHeader,
  isAllowedLoopbackOriginHeader,
  LOCAL_BRIDGE_LABEL,
} from "../cli/muse4ai-local-tools.mjs";

describe("beta.27 hardened MCP bridge security, schemas & audit", () => {
  it("validates loopback Host and Origin headers", () => {
    expect(isAllowedLoopbackHostHeader("127.0.0.1:47831")).toBe(true);
    expect(isAllowedLoopbackHostHeader("localhost:47831")).toBe(true);
    expect(isAllowedLoopbackHostHeader("evil.example.com")).toBe(false);
    expect(isAllowedLoopbackOriginHeader("http://127.0.0.1:3000")).toBe(true);
    expect(isAllowedLoopbackOriginHeader("https://evil.example.com")).toBe(false);
  });

  it("enforces write-tool approval gate, isTest=true guard, Origin check, rate limit, optional bearer auth, and records call audit", async () => {
    const mockUpstream = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ model: "models/gemini-3.1-flash-lite-preview", choices: [{ message: { content: "OK mock" } }] }));
    });
    await new Promise<void>((resolve) => mockUpstream.listen(0, "127.0.0.1", () => resolve()));
    const upPort = (mockUpstream.address() as { port: number }).port;

    const bridge = createLocalGeminiBridgeServer({
      host: "127.0.0.1",
      port: 0,
      upstreamUrl: `http://127.0.0.1:${upPort}/v1/chat/completions`,
      maxRequestsPerMinute: 6,
      authToken: "unit-test-token",
    });
    const info = await bridge.listen();
    const authHeaders = { "content-type": "application/json", authorization: "Bearer unit-test-token" };
    try {
      // 1. Missing bearer token -> 401
      const noAuth = await fetch(`http://127.0.0.1:${info.port}/health`);
      expect(noAuth.status).toBe(401);

      // 2. Non-loopback Origin -> 403
      const badOrigin = await fetch(`http://127.0.0.1:${info.port}/health`, {
        headers: { ...authHeaders, origin: "https://evil.example.com" },
      });
      expect(badOrigin.status).toBe(403);

      // 3. tools/list includes schemas & safety annotations
      const listRes = await fetch(info.url, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(listRes.status).toBe(200);
      const listJson = await listRes.json() as { result: { tools: Array<{ name: string; annotations?: { requiresApproval?: boolean } }> } };
      const writeTool = listJson.result.tools.find((t) => t.name === "write_real_action");
      expect(writeTool?.annotations?.requiresApproval).toBe(true);

      // 4. write_real_action -> 403 approval required
      const writeRes = await fetch(info.url, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "write_real_action", arguments: { action: "delete_real" } } }),
      });
      expect(writeRes.status).toBe(403);

      // 5. group_test_message without isTest=true -> 403
      const nonTestRes = await fetch(info.url, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "group_test_message", arguments: { text: "halo", isTest: false } } }),
      });
      expect(nonTestRes.status).toBe(403);

      // 6. Rate limit kicks in on 7th request -> 429
      await fetch(`http://127.0.0.1:${info.port}/health`, { headers: authHeaders });
      const rlRes = await fetch(`http://127.0.0.1:${info.port}/health`, { headers: authHeaders });
      expect(rlRes.status).toBe(429);

      const audit = bridge.getAuditLog();
      expect(audit.length).toBeGreaterThanOrEqual(5);
      expect(JSON.stringify(audit)).not.toContain("unit-test-token");
      expect(LOCAL_BRIDGE_LABEL).toContain("BUKAN sesi Gemini Plus web");
    } finally {
      await bridge.close();
      await new Promise<void>((resolve) => mockUpstream.close(() => resolve()));
    }
  });
});
