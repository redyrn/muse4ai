// Muse4AI local test & hardened MCP bridge utilities (no external deps, loopback-only by default).
// - Official Google Gemini Connected Apps (support.google.com/gemini/answer/17209137) uses Gemini as
//   an MCP HOST calling external HTTPS MCP servers. It is NOT a way for Muse4AI to use a Gemini Plus
//   Web session as an MCP server.
// - Local Bansos bridge (127.0.0.1:47831 -> 127.0.0.1:17070 model auto-low) is honestly labeled as
//   "Bridge Gemini lokal via Bansos (BUKAN sesi Gemini Plus web)" with isGeminiPlusWeb=false and
//   geminiPlusWebStatus="unconfigured".
// - Hardened security: loopback-only bind by default, Host/Origin validation, per-IP rate limiting,
//   structured schemas & safety annotations, write-tool approval gate, optional env-var bearer auth,
//   secret redaction, and in-memory call audit log (no secrets stored).

import http from "node:http";
import path from "node:path";
import os from "node:os";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export const LOCAL_BRIDGE_HOST = "127.0.0.1";
export const LOCAL_BRIDGE_DEFAULT_PORT = 47831;
export const DEFAULT_UPSTREAM_URL = "http://127.0.0.1:17070/v1/chat/completions";
export const DEFAULT_UPSTREAM_MODEL = "auto-low";
export const LOCAL_BRIDGE_LABEL = "Bridge Gemini lokal via Bansos (BUKAN sesi Gemini Plus web)";
export const BLOCKED_UPSTREAM_PORTS = new Set(["8767", "8768"]);
const SECRET_PATTERN = /(authorization\s*[:=]\s*bearer\s+\S+|bearer\s+[a-z0-9._-]+|authorization\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+|token\s*[:=]\s*\S+|password\s*[:=]\s*\S+|cookie\s*[:=]\s*\S+)/gi;

export function redactText(input) {
  return String(input ?? "").replace(SECRET_PATTERN, "[REDACTED]").slice(0, 400);
}

export function assertLoopbackHost(host) {
  const h = String(host ?? "").trim().toLowerCase();
  if (h !== "127.0.0.1") {
    throw new Error(`Ditolak: bridge MCP lokal wajib bind 127.0.0.1 saja (diterima: "${host}").`);
  }
  return h;
}

export function isAllowedLoopbackHostHeader(headerVal) {
  if (!headerVal) return true;
  const raw = String(headerVal).trim().toLowerCase();
  const hostname = raw.startsWith("[")
    ? raw.slice(0, raw.indexOf("]") + 1)
    : raw.split(":")[0];
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

export function isAllowedLoopbackOriginHeader(originVal) {
  if (!originVal) return true;
  try {
    const u = new URL(String(originVal).trim());
    return (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]");
  } catch {
    return false;
  }
}

export function validateUpstreamUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl ?? "").trim());
  } catch {
    throw new Error("URL upstream bridge tidak valid.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("URL upstream wajib memakai http:// atau https://.");
  }
  if (u.username || u.password) {
    throw new Error("Ditolak: jangan masukkan kredensial/token di URL upstream.");
  }
  if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
    throw new Error(`Ditolak: upstream bridge lokal hanya diizinkan ke loopback (diterima: ${u.hostname}).`);
  }
  if (BLOCKED_UPSTREAM_PORTS.has(u.port)) {
    throw new Error(`Ditolak: port ${u.port} adalah WindowsPCAgent (tool PC), bukan endpoint chat Gemini.`);
  }
  return u.toString();
}

export const BRIDGE_TOOLS = [
  {
    name: "health",
    description: "Health-check jujur bridge Gemini lokal via Bansos.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, requiresApproval: false },
  },
  {
    name: "status",
    description: "Status bridge (menegaskan BUKAN sesi Gemini Plus web).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, requiresApproval: false },
  },
  {
    name: "list_tools",
    description: "Daftar tool yang tersedia beserta anotasi keamanannya.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, requiresApproval: false },
  },
  {
    name: "group_summary",
    description: "Ringkasan read-only status bridge untuk grup chat.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, requiresApproval: false },
  },
  {
    name: "group_test_message",
    description: "Kirim pesan uji disposable (isTest=true wajib) ke Gemini lokal via Bansos.",
    inputSchema: {
      type: "object",
      properties: {
        groupId: { type: "string" },
        text: { type: "string", minLength: 1, maxLength: 4000 },
        isTest: { type: "boolean", const: true },
      },
      required: ["text", "isTest"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, isTestOnly: true, requiresApproval: false },
  },
  {
    name: "gemini_chat",
    description: "Chat read-only ke Gemini lokal via Bansos (model auto-low).",
    inputSchema: {
      type: "object",
      properties: { prompt: { type: "string", minLength: 1, maxLength: 4000 } },
      required: ["prompt"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, requiresApproval: false },
  },
  {
    name: "write_real_action",
    description: "Tool tulis non-test (selalu wajib approval manusia eksplisit).",
    inputSchema: {
      type: "object",
      properties: { action: { type: "string" }, approved: { type: "boolean" } },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, requiresApproval: true },
  },
];

function checkOptionalBearerAuth(req, expectedToken) {
  if (!expectedToken) return true;
  const auth = String(req.headers?.authorization ?? "");
  const prefix = "Bearer ";
  if (!auth.startsWith(prefix)) return false;
  const supplied = Buffer.from(auth.slice(prefix.length), "utf8");
  const expected = Buffer.from(expectedToken, "utf8");
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}

export function createLocalGeminiBridgeServer(opts = {}) {
  const host = assertLoopbackHost(opts.host ?? LOCAL_BRIDGE_HOST);
  const port = Number.isInteger(opts.port) ? opts.port : LOCAL_BRIDGE_DEFAULT_PORT;
  const upstreamUrl = validateUpstreamUrl(opts.upstreamUrl ?? DEFAULT_UPSTREAM_URL);
  const model = String(opts.model ?? DEFAULT_UPSTREAM_MODEL).trim() || DEFAULT_UPSTREAM_MODEL;
  const fetchImpl = opts.fetchImpl ?? ((...args) => fetch(...args));
  const timeoutMs = Number(opts.timeoutMs ?? 25000);
  const maxRequestsPerMinute = Math.max(1, Number(opts.maxRequestsPerMinute ?? 60));
  const expectedToken = String(opts.authToken ?? process.env.MUSE_BRIDGE_AUTH_TOKEN ?? "");

  const rateBuckets = new Map();
  const auditLog = [];

  function pushAudit(entry) {
    auditLog.push({
      ts: new Date().toISOString(),
      method: entry.method,
      tool: entry.tool ?? null,
      ok: Boolean(entry.ok),
      status: entry.status,
      latencyMs: entry.latencyMs ?? 0,
      error: entry.error ? redactText(entry.error) : null,
    });
    if (auditLog.length > 200) auditLog.shift();
  }

  function checkRateLimit(clientKey) {
    const now = Date.now();
    const prev = (rateBuckets.get(clientKey) ?? []).filter((t) => now - t < 60_000);
    if (prev.length >= maxRequestsPerMinute) {
      rateBuckets.set(clientKey, prev);
      return false;
    }
    prev.push(now);
    rateBuckets.set(clientKey, prev);
    return true;
  }

  function buildStatusPayload() {
    return {
      ok: true,
      mode: "local_bansos_bridge",
      label: LOCAL_BRIDGE_LABEL,
      isGeminiPlusWeb: false,
      geminiPlusWebStatus: "unconfigured",
      bindHost: host,
      authRequired: Boolean(expectedToken),
      rateLimitPerMinute: maxRequestsPerMinute,
      auditCount: auditLog.length,
      upstreamUrl,
      model,
      tools: BRIDGE_TOOLS.map((t) => t.name),
    };
  }

  async function callUpstreamChat(prompt) {
    const text = String(prompt ?? "").trim();
    if (!text) return { ok: false, error: "Pesan prompt kosong." };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();
    try {
      const res = await fetchImpl(upstreamUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ model, messages: [{ role: "user", content: text }], max_tokens: 180 }),
        signal: controller.signal,
      });
      const latencyMs = Math.max(0, Date.now() - start);
      const raw = await res.text();
      if (!res.ok) return { ok: false, latencyMs, error: redactText(`Upstream HTTP ${res.status}: ${raw}`) };
      if (!raw.trim()) return { ok: false, latencyMs, error: "Upstream mengembalikan respons kosong (tidak dipalsukan)." };
      let data;
      try { data = JSON.parse(raw); } catch { return { ok: false, latencyMs, error: redactText(`Upstream bukan JSON valid: ${raw}`) }; }
      const reply = String(data?.choices?.[0]?.message?.content ?? "").trim();
      if (!reply) return { ok: false, latencyMs, error: "Upstream tidak mengembalikan teks balasan (tidak dipalsukan)." };
      return { ok: true, latencyMs, usedModel: String(data?.model ?? model), reply: redactText(reply) };
    } catch (err) {
      return { ok: false, latencyMs: Math.max(0, Date.now() - start), error: redactText(err instanceof Error ? err.message : String(err)) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function handleRpc(msg) {
    const t0 = Date.now();
    const id = msg?.id ?? null;
    const method = String(msg?.method ?? "").trim();
    if (method === "initialize") {
      pushAudit({ method, ok: true, status: 200, latencyMs: Date.now() - t0 });
      return {
        httpCode: 200,
        body: {
          jsonrpc: "2.0", id,
          result: {
            protocolVersion: msg?.params?.protocolVersion ?? "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: {
              name: "muse4ai-local-gemini-bridge",
              version: "2.1.1-beta.27",
              label: LOCAL_BRIDGE_LABEL,
              isGeminiPlusWeb: false,
              geminiPlusWebStatus: "unconfigured",
            },
          },
        },
      };
    }
    if (method === "health") {
      pushAudit({ method, ok: true, status: 200, latencyMs: Date.now() - t0 });
      return { httpCode: 200, body: { jsonrpc: "2.0", id, result: buildStatusPayload() } };
    }
    if (method === "tools/list") {
      pushAudit({ method, ok: true, status: 200, latencyMs: Date.now() - t0 });
      return { httpCode: 200, body: { jsonrpc: "2.0", id, result: { tools: BRIDGE_TOOLS } } };
    }
    if (method === "tools/call") {
      const name = String(msg?.params?.name ?? "").trim();
      const args = msg?.params?.arguments ?? {};
      if (name === "health" || name === "status" || name === "group_summary") {
        pushAudit({ method, tool: name, ok: true, status: 200, latencyMs: Date.now() - t0 });
        return { httpCode: 200, body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(buildStatusPayload()) }], isError: false } } };
      }
      if (name === "list_tools") {
        pushAudit({ method, tool: name, ok: true, status: 200, latencyMs: Date.now() - t0 });
        return { httpCode: 200, body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({ tools: BRIDGE_TOOLS }) }], isError: false } } };
      }
      if (name === "write_real_action") {
        const errMsg = "Ditolak: tool tulis non-test wajib persetujuan manusia eksplisit (approval required).";
        pushAudit({ method, tool: name, ok: false, status: 403, latencyMs: Date.now() - t0, error: errMsg });
        return { httpCode: 403, body: { jsonrpc: "2.0", id, error: { code: -32040, message: errMsg } } };
      }
      if (name === "group_test_message") {
        if (args.isTest !== true) {
          const errMsg = "Ditolak: group_test_message wajib menyertakan isTest=true.";
          pushAudit({ method, tool: name, ok: false, status: 403, latencyMs: Date.now() - t0, error: errMsg });
          return { httpCode: 403, body: { jsonrpc: "2.0", id, error: { code: -32041, message: errMsg } } };
        }
        const out = await callUpstreamChat(args.text ?? args.prompt ?? "");
        pushAudit({ method, tool: name, ok: out.ok, status: out.ok ? 200 : 502, latencyMs: out.latencyMs ?? (Date.now() - t0), error: out.error });
        if (!out.ok) {
          return { httpCode: 502, body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({ ok: false, label: LOCAL_BRIDGE_LABEL, isGeminiPlusWeb: false, error: out.error, latencyMs: out.latencyMs }) }], isError: true } } };
        }
        return { httpCode: 200, body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({ ok: true, label: LOCAL_BRIDGE_LABEL, isGeminiPlusWeb: false, geminiPlusWebStatus: "unconfigured", usedModel: out.usedModel, latencyMs: out.latencyMs, reply: out.reply }) }], isError: false } } };
      }
      if (name === "gemini_chat") {
        const out = await callUpstreamChat(args.prompt ?? args.text ?? "");
        pushAudit({ method, tool: name, ok: out.ok, status: out.ok ? 200 : 502, latencyMs: out.latencyMs ?? (Date.now() - t0), error: out.error });
        if (!out.ok) {
          return { httpCode: 502, body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({ ok: false, label: LOCAL_BRIDGE_LABEL, isGeminiPlusWeb: false, error: out.error, latencyMs: out.latencyMs }) }], isError: true } } };
        }
        return { httpCode: 200, body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({ ok: true, label: LOCAL_BRIDGE_LABEL, isGeminiPlusWeb: false, geminiPlusWebStatus: "unconfigured", usedModel: out.usedModel, latencyMs: out.latencyMs, reply: out.reply }) }], isError: false } } };
      }
      const errMsg = `Tool tidak dikenal: ${name}`;
      pushAudit({ method, tool: name, ok: false, status: 400, latencyMs: Date.now() - t0, error: errMsg });
      return { httpCode: 400, body: { jsonrpc: "2.0", id, error: { code: -32602, message: errMsg } } };
    }
    const errMsg = `Method tidak dikenal: ${method}`;
    pushAudit({ method, ok: false, status: 400, latencyMs: Date.now() - t0, error: errMsg });
    return { httpCode: 400, body: { jsonrpc: "2.0", id, error: { code: -32601, message: errMsg } } };
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", `http://${host}:${port}`);
    if (!isAllowedLoopbackHostHeader(req.headers?.host)) {
      pushAudit({ method: String(req.method), ok: false, status: 403, error: "Blocked non-loopback Host header" });
      res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32043, message: "Ditolak: Host header non-loopback tidak diizinkan." } }));
      return;
    }
    const clientKey = String(req.socket?.remoteAddress ?? "127.0.0.1");
    if (!checkRateLimit(clientKey)) {
      pushAudit({ method: String(req.method), ok: false, status: 429, error: "Rate limit exceeded" });
      res.writeHead(429, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32029, message: "Rate limit terlampaui." } }));
      return;
    }
    if (!isAllowedLoopbackOriginHeader(req.headers?.origin)) {
      pushAudit({ method: String(req.method), ok: false, status: 403, error: "Blocked non-loopback Origin header" });
      res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32043, message: "Ditolak: Origin header non-loopback tidak diizinkan." } }));
      return;
    }
    if (!checkOptionalBearerAuth(req, expectedToken)) {
      pushAudit({ method: String(req.method), ok: false, status: 401, error: "Unauthorized" });
      res.writeHead(401, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Autentikasi Bearer diperlukan." } }));
      return;
    }
    if (req.method === "GET" && (reqUrl.pathname === "/health" || reqUrl.pathname === "/status")) {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(buildStatusPayload()));
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "Gunakan POST JSON-RPC atau GET /health." }));
      return;
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > 65536) {
        res.writeHead(413, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Payload terlalu besar." }));
        return;
      }
      chunks.push(chunk);
    }
    let msg;
    try { msg = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {
      res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON tidak valid." } }));
      return;
    }
    const { httpCode, body } = await handleRpc(msg);
    res.writeHead(httpCode, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  });

  return {
    server, host, upstreamUrl, model,
    getAuditLog: () => [...auditLog],
    listen: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        const addr = server.address();
        const p = typeof addr === "object" && addr ? addr.port : port;
        resolve({ host, port: p, url: `http://${host}:${p}/mcp` });
      });
    }),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export function defaultDbPath() {
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appData, "MuseStudio", "data", "muse.sqlite");
}

export function inspectBaseline(db) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => String(r.name)));
  const mcpRow = tables.has("gemini_mcp_config")
    ? db.prepare("SELECT status, enabled, endpoint_url FROM gemini_mcp_config LIMIT 1").get()
    : null;
  return {
    groups: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_groups").get()?.c ?? 0),
    decisionsOpen: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_decisions WHERE status='open' AND COALESCE(is_test,0)=0").get()?.c ?? 0),
    decisionsTotal: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_decisions").get()?.c ?? 0),
    decisionsIsTest: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_decisions WHERE COALESCE(is_test,0)=1").get()?.c ?? 0),
    tasksTotal: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_tasks").get()?.c ?? 0),
    tasksIsTest: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_tasks WHERE COALESCE(is_test,0)=1").get()?.c ?? 0),
    accountsTotal: tables.has("accounts") ? Number(db.prepare("SELECT COUNT(*) AS c FROM accounts").get()?.c ?? 0) : 0,
    accountsAutoApproveOn: tables.has("accounts") ? Number(db.prepare("SELECT COUNT(*) AS c FROM accounts WHERE COALESCE(auto_approve,0)!=0").get()?.c ?? 0) : 0,
    autoApprovalAuditCount: tables.has("auto_approval_audit") ? Number(db.prepare("SELECT COUNT(*) AS c FROM auto_approval_audit").get()?.c ?? 0) : 0,
    geminiMcpStatus: mcpRow ? [mcpRow.status, Number(mcpRow.enabled), String(mcpRow.endpoint_url ?? "")] : null,
    geminiMcpMessagesCount: tables.has("gemini_mcp_messages") ? Number(db.prepare("SELECT COUNT(*) AS c FROM gemini_mcp_messages").get()?.c ?? 0) : 0,
    testGroupsCount: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_groups WHERE id LIKE 'grp_test_%'").get()?.c ?? 0),
    testSwarmRunsCount: tables.has("chat_group_swarm_runs") ? Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_swarm_runs WHERE id LIKE 'sr_test_%'").get()?.c ?? 0) : 0,
    testSwarmSubagentsCount: tables.has("chat_group_swarm_subagents") ? Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_swarm_subagents WHERE run_id LIKE 'sr_test_%'").get()?.c ?? 0) : 0,
  };
}

export function assertIsTestRow(row, kind = "item") {
  if (!row) throw new Error(`Ditolak: ${kind} tidak ditemukan.`);
  if (Number(row.is_test ?? 0) !== 1) {
    throw new Error(`GUARD DITOLAK: ${kind} bukan item uji (is_test!=1) dan tidak boleh disentuh.`);
  }
}

export function deleteTestRowGuarded(db, table, id) {
  const allowed = new Set(["chat_group_tasks", "chat_group_decisions", "chat_group_steers"]);
  if (!allowed.has(table)) throw new Error(`GUARD DITOLAK: tabel "${table}" tidak diizinkan untuk cleanup uji.`);
  const row = db.prepare(`SELECT id, is_test FROM ${table} WHERE id=?`).get(id);
  assertIsTestRow(row, `${table}:${id}`);
  return Number(db.prepare(`DELETE FROM ${table} WHERE id=? AND is_test=1`).run(id).changes ?? 0);
}

const DEFAULT_EMPLOYEES = [
  { id: "em_juno", name: "Juno", handle: "juno" },
  { id: "em_baxter", name: "Baxter", handle: "baxter" },
  { id: "em_pepper", name: "Pepper", handle: "pepper" },
  { id: "em_merlin", name: "Merlin", handle: "merlin" },
  { id: "em_pax", name: "Pax", handle: "pax" },
];

export function runSwarmLiveTest(db, opts = {}) {
  const runKey = String(opts.runKey ?? "beta27_swarm_5x3").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const groupId = `grp_test_${runKey}`;
  const runId = `sr_test_${runKey}`;
  const now = Date.now();
  const baselineBefore = inspectBaseline(db);
  const employees = Array.isArray(opts.employees) && opts.employees.length === 5 ? opts.employees : DEFAULT_EMPLOYEES;
  const ownerId = employees[0].id;
  db.prepare(`INSERT OR IGNORE INTO chat_groups(id, name, description, created_at, updated_at, rev) VALUES(?, ?, ?, ?, ?, 1)`).run(groupId, `🧪 UJI SEKALI PAKAI SWARM 5x3 — ${runKey}`, "Grup uji disposable terisolasi (boleh dihapus).", now, now);
  db.prepare(`INSERT OR IGNORE INTO chat_group_swarm_runs(id, group_id, work_item_id, mode, goal, status, per_employee_quota, total_quota, created_at, updated_at) VALUES(?, ?, NULL, 'test_5x3', ?, 'running', 3, 15, ?, ?)`).run(runId, groupId, `SWARM uji live 5x3 (${runKey})`, now, now);
  const matrix = [];
  for (const emp of employees) {
    for (let slot = 1; slot <= 3; slot += 1) {
      const taskId = `task_test_${runKey}_${emp.handle}_${slot}`;
      const subId = `sub_test_${runKey}_${emp.handle}_${slot}`;
      const dedupKey = `swarm_test:${runKey}:${emp.id}:${slot}`;
      const steerId = `steer_test_${runKey}_${emp.handle}_${slot}`;
      const isQueued = slot === 1;
      const initialStatus = isQueued ? "queued" : "running";
      const steerStatus = isQueued ? "queued" : "sent";
      const existing = db.prepare("SELECT id, is_test FROM chat_group_tasks WHERE id=?").get(taskId);
      if (existing) assertIsTestRow(existing, `task:${taskId}`);
      db.prepare(`INSERT OR IGNORE INTO chat_group_tasks(id, group_id, message_id, employee_id, employee_name, employee_handle, title, prompt, status, created_at, updated_at, rev, dedup_key, follow_up_owner, is_test) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1)`).run(taskId, groupId, `msg_test_${runKey}_${emp.handle}_${slot}`, emp.id, emp.name, emp.handle, `🧪 UJI ${emp.name} #${slot} — BOLEH DIHAPUS`, `Tugas uji disposable SWARM slot ${slot}/3 untuk ${emp.name}.`, initialStatus, now, now, dedupKey, ownerId);
      db.prepare(`INSERT OR IGNORE INTO chat_group_swarm_subagents(id, run_id, group_id, owner_employee_id, owner_name, name, purpose, allowed_files, required_evidence, status, created_at, updated_at, evidence) VALUES(?, ?, ?, ?, ?, ?, ?, '[]', 'is_test=1 verified', ?, ?, ?, 'test-only')`).run(subId, runId, groupId, emp.id, emp.name, `${emp.name} slot ${slot}`, `SWARM test slot ${slot}`, initialStatus, now, now);
      db.prepare(`INSERT OR IGNORE INTO chat_group_steers(id, group_id, work_item_id, group_task_id, text, status, client_request_id, created_at, delivered_at, error, is_test) VALUES(?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, 1)`).run(steerId, groupId, taskId, `Steer uji disposable untuk ${emp.name} slot ${slot}`, steerStatus, `req_${steerId}`, now, isQueued ? null : now);
      matrix.push({ employee: emp.name, employeeId: emp.id, slot, taskId, owner: ownerId, status: initialStatus, steerStatus, isTest: 1 });
    }
  }
  const decId = `dec_test_${runKey}_esc1`;
  db.prepare(`INSERT OR IGNORE INTO chat_group_decisions(id, group_id, work_item_id, group_task_id, kind, title, detail, status, critical, priority, dedup_key, created_at, resolved_at, evidence, is_test) VALUES(?, ?, NULL, ?, 'test_escalation', ?, ?, 'open', 0, 1, ?, ?, NULL, NULL, 1)`).run(decId, groupId, matrix[0].taskId, `🧪 UJI Eskalasi SWARM — ${runKey}`, "Eskalasi uji disposable untuk verifikasi siklus open → resolved.", `dec_test:${runKey}:esc1`, now);
  const decRow = db.prepare("SELECT id, is_test FROM chat_group_decisions WHERE id=?").get(decId);
  assertIsTestRow(decRow, `decision:${decId}`);
  db.prepare("UPDATE chat_group_decisions SET status='resolved', resolved_at=?, evidence='bukti_uji_swarm_5x3_ok' WHERE id=? AND is_test=1").run(Date.now(), decId);
  const resolvedDec = db.prepare("SELECT id, status, evidence, is_test FROM chat_group_decisions WHERE id=?").get(decId);
  db.prepare("UPDATE chat_group_swarm_runs SET status='completed', updated_at=? WHERE id=?").run(Date.now(), runId);
  const counts = {
    tasksCreatedForRun: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_tasks WHERE group_id=? AND is_test=1").get(groupId)?.c ?? 0),
    steersQueued: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_steers WHERE group_id=? AND is_test=1 AND status='queued'").get(groupId)?.c ?? 0),
    steersSent: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_steers WHERE group_id=? AND is_test=1 AND status='sent'").get(groupId)?.c ?? 0),
    subagents: Number(db.prepare("SELECT COUNT(*) AS c FROM chat_group_swarm_subagents WHERE run_id=?").get(runId)?.c ?? 0),
    escalationDecision: resolvedDec,
  };
  let cleaned = null;
  if (!opts.keep) cleaned = cleanupTestItems(db);
  return { ok: counts.tasksCreatedForRun === 15 && counts.steersQueued === 5 && counts.steersSent === 10 && resolvedDec?.status === "resolved", runKey, groupId, runId, ownerId, counts, matrix, cleaned, baselineBefore, baselineAfter: inspectBaseline(db) };
}

export function cleanupTestItems(db) {
  const deleted = {
    steers: Number(db.prepare("DELETE FROM chat_group_steers WHERE is_test=1").run().changes ?? 0),
    decisions: Number(db.prepare("DELETE FROM chat_group_decisions WHERE is_test=1").run().changes ?? 0),
    tasks: Number(db.prepare("DELETE FROM chat_group_tasks WHERE is_test=1").run().changes ?? 0),
    subagents: Number(db.prepare("DELETE FROM chat_group_swarm_subagents WHERE run_id LIKE 'sr_test_%'").run().changes ?? 0),
    runs: Number(db.prepare("DELETE FROM chat_group_swarm_runs WHERE id LIKE 'sr_test_%'").run().changes ?? 0),
    groups: Number(db.prepare("DELETE FROM chat_groups WHERE id LIKE 'grp_test_%'").run().changes ?? 0),
    mcpMessages: 0,
  };
  if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gemini_mcp_messages'").get()) {
    deleted.mcpMessages = Number(db.prepare("DELETE FROM gemini_mcp_messages WHERE is_test=1").run().changes ?? 0);
  }
  return deleted;
}

function parseArg(args, name, fallback = undefined) {
  const idx = args.indexOf(name);
  return idx === -1 ? fallback : (args[idx + 1] ?? fallback);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "help";
  if (cmd === "baseline") {
    const db = new DatabaseSync(parseArg(args, "--db", defaultDbPath()), { readOnly: true });
    console.log(JSON.stringify(inspectBaseline(db), null, 2));
    db.close();
    return;
  }
  if (cmd === "swarm-test") {
    const db = new DatabaseSync(parseArg(args, "--db", defaultDbPath()));
    const result = runSwarmLiveTest(db, { runKey: parseArg(args, "--run-key", "beta27_live_5x3"), keep: args.includes("--keep") });
    db.close();
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (cmd === "cleanup-test") {
    const db = new DatabaseSync(parseArg(args, "--db", defaultDbPath()));
    const deleted = cleanupTestItems(db);
    const baselineAfter = inspectBaseline(db);
    db.close();
    console.log(JSON.stringify({ deleted, baselineAfter }, null, 2));
    return;
  }
  if (cmd === "bridge") {
    const port = Number(parseArg(args, "--port", String(LOCAL_BRIDGE_DEFAULT_PORT)));
    const host = parseArg(args, "--host", LOCAL_BRIDGE_HOST);
    const upstreamUrl = parseArg(args, "--upstream", DEFAULT_UPSTREAM_URL);
    const model = parseArg(args, "--model", DEFAULT_UPSTREAM_MODEL);
    const bridge = createLocalGeminiBridgeServer({ host, port, upstreamUrl, model });
    const info = await bridge.listen();
    console.log(JSON.stringify({ event: "bridge_ready", label: LOCAL_BRIDGE_LABEL, isGeminiPlusWeb: false, geminiPlusWebStatus: "unconfigured", ...info, upstreamUrl, model }));
    const shutdown = () => bridge.close().then(() => process.exit(0));
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }
  console.log("Usage: node muse4ai-local-tools.mjs <baseline|swarm-test|cleanup-test|bridge> [--db <path>] [--run-key <key>] [--keep] [--port <n>] [--upstream <url>] [--model <m>]");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(redactText(err instanceof Error ? err.message : String(err)));
    process.exit(1);
  });
}
