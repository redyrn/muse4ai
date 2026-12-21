import { randomUUID } from "node:crypto";
import {
  isAllowedReadOnlyTool,
  isLocalBansosBridgeUrl,
  LOCAL_BANSOS_BRIDGE_LABEL,
  redactMcpError,
  sanitizeBridgeUrl,
  type GeminiMcpConnectionStatus,
  type GeminiMcpMessage,
  type GeminiMcpState,
} from "../shared/geminiMcp";
import { CommandError } from "./commandError";
import type { Repo } from "./repo";

type Row = Record<string, unknown>;

const CONFIG_ID = "gemini_plus_default";

export type FetchLike = typeof fetch;

/**
 * Item 4: Honest MCP Gemini bridge/adapter for Grup Chat.
 * - Gemini Plus web does NOT expose a native MCP server without an HTTP bridge/adapter;
 *   `geminiPlusWebStatus` stays honestly "unconfigured".
 * - Local Bansos bridge (`127.0.0.1:47831 -> 127.0.0.1:17070 model auto-low`) is clearly labeled
 *   as "Bridge Gemini lokal via Bansos (BUKAN sesi Gemini Plus web)".
 * - Never stores secrets/tokens/cookies and never fakes a connected status or mocked reply.
 */
export class GeminiMcpService {
  constructor(
    private readonly repo: Repo,
    private readonly fetchImpl: FetchLike = (...args) => fetch(...args),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.ensureSchema();
  }

  private get db() {
    return this.repo.db;
  }

  private ensureSchema(): void {
    try {
      this.db.exec(`CREATE TABLE IF NOT EXISTS gemini_mcp_config (
        id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0,
        endpoint_url TEXT NOT NULL DEFAULT '',
        participant_name TEXT NOT NULL DEFAULT 'Gemini Plus (MCP)',
        status TEXT NOT NULL DEFAULT 'unconfigured',
        status_detail TEXT NOT NULL DEFAULT 'Endpoint MCP Gemini Plus belum dikonfigurasi. Gemini Plus web tidak menyediakan MCP server langsung tanpa bridge HTTP lokal.',
        last_checked_at INTEGER,
        last_latency_ms INTEGER,
        updated_at INTEGER NOT NULL
      )`);
      this.db.exec(`CREATE TABLE IF NOT EXISTS gemini_mcp_messages (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL,
        direction TEXT NOT NULL,
        body TEXT NOT NULL,
        is_test INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL,
        error TEXT,
        created_at INTEGER NOT NULL
      )`);
      this.db.exec("CREATE INDEX IF NOT EXISTS gemini_mcp_messages_grp ON gemini_mcp_messages(group_id, created_at DESC)");
      const existing = this.db.prepare("SELECT id FROM gemini_mcp_config WHERE id=?").get(CONFIG_ID) as Row | undefined;
      if (!existing) {
        this.db.prepare(`INSERT INTO gemini_mcp_config(id,enabled,endpoint_url,participant_name,status,status_detail,last_checked_at,last_latency_ms,updated_at)
          VALUES(?,0,'','Gemini Plus (MCP)','unconfigured','Endpoint MCP Gemini Plus belum dikonfigurasi. Gemini Plus web tidak menyediakan MCP server langsung tanpa bridge HTTP lokal.',NULL,NULL,?)`)
          .run(CONFIG_ID, this.now());
      }
    } catch {
      /* schema initializes when database is opened */
    }
  }

  status(): GeminiMcpState {
    const r = this.db.prepare("SELECT * FROM gemini_mcp_config WHERE id=?").get(CONFIG_ID) as Row | undefined;
    const msgCount = Number((this.db.prepare("SELECT COUNT(*) c FROM gemini_mcp_messages WHERE is_test=1").get() as Row | undefined)?.c ?? 0);
    if (!r) {
      return {
        enabled: false,
        endpointUrl: "",
        participantName: "Gemini Plus (MCP)",
        mode: "unconfigured",
        status: "unconfigured",
        statusDetail: "Endpoint MCP Gemini Plus belum dikonfigurasi.",
        isGeminiPlusWeb: false,
        geminiPlusWebStatus: "unconfigured",
        lastCheckedAt: null,
        lastLatencyMs: null,
        testMessageCount: msgCount,
      };
    }
    const url = String(r.endpoint_url ?? "");
    const mode = !url ? "unconfigured" : isLocalBansosBridgeUrl(url) ? "local_bansos_bridge" : "bridge_http";
    return {
      enabled: Number(r.enabled ?? 0) === 1,
      endpointUrl: url,
      participantName: String(r.participant_name ?? "Gemini Plus (MCP)"),
      mode,
      status: String(r.status ?? "unconfigured") as GeminiMcpConnectionStatus,
      statusDetail: redactMcpError(String(r.status_detail ?? "")),
      isGeminiPlusWeb: false,
      geminiPlusWebStatus: "unconfigured",
      lastCheckedAt: r.last_checked_at === null || r.last_checked_at === undefined ? null : Number(r.last_checked_at),
      lastLatencyMs: r.last_latency_ms === null || r.last_latency_ms === undefined ? null : Number(r.last_latency_ms),
      testMessageCount: msgCount,
    };
  }

  configure(input: { enabled?: boolean; endpointUrl?: string; participantName?: string }): GeminiMcpState {
    const cur = this.status();
    const rawUrl = input.endpointUrl !== undefined ? input.endpointUrl : cur.endpointUrl;
    const sanitized = sanitizeBridgeUrl(rawUrl);
    if (!sanitized.ok) throw new CommandError(sanitized.error, "validation");
    const enabled = input.enabled !== undefined ? Boolean(input.enabled) : cur.enabled;
    const isLocalBridge = isLocalBansosBridgeUrl(sanitized.url);
    const defaultName = isLocalBridge ? "Gemini Lokal (Bansos)" : "Gemini Plus (MCP)";
    const participantName = (input.participantName ?? (cur.participantName || defaultName)).trim().slice(0, 60) || defaultName;
    const status: GeminiMcpConnectionStatus = !sanitized.url
      ? "unconfigured"
      : enabled
        ? "degraded"
        : "unconfigured";
    const detail = !sanitized.url
      ? "Endpoint MCP Gemini Plus belum dikonfigurasi. Gemini Plus web tidak menyediakan MCP server langsung tanpa bridge HTTP lokal."
      : enabled
        ? isLocalBridge
          ? `${LOCAL_BANSOS_BRIDGE_LABEL}. Endpoint tersimpan — jalankan Cek Kesehatan.`
          : "Endpoint tersimpan — jalankan Cek Kesehatan untuk memverifikasi koneksi bridge."
        : "Endpoint tersimpan dalam keadaan nonaktif.";
    this.db.prepare(`UPDATE gemini_mcp_config SET enabled=?, endpoint_url=?, participant_name=?, status=?, status_detail=?, updated_at=? WHERE id=?`)
      .run(enabled ? 1 : 0, sanitized.url, participantName, status, detail, this.now(), CONFIG_ID);
    return this.status();
  }

  async healthCheck(): Promise<GeminiMcpState> {
    const cur = this.status();
    const now = this.now();
    if (!cur.endpointUrl) {
      this.db.prepare("UPDATE gemini_mcp_config SET status='unconfigured', status_detail=?, last_checked_at=?, last_latency_ms=NULL, updated_at=? WHERE id=?")
        .run("Endpoint MCP Gemini Plus belum dikonfigurasi. Tidak ada klaim terhubung.", now, now, CONFIG_ID);
      return this.status();
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const start = Date.now();
    try {
      const res = await this.fetchImpl(cur.endpointUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "health-1",
          method: "initialize",
          params: { protocolVersion: "2025-03-26", clientInfo: { name: "muse4ai", version: "2.1.1-beta.26" } },
        }),
        signal: controller.signal,
      });
      const latency = Math.max(0, Date.now() - start);
      if (res.ok) {
        const prefix = cur.mode === "local_bansos_bridge" ? `${LOCAL_BANSOS_BRIDGE_LABEL} — ` : "";
        this.db.prepare("UPDATE gemini_mcp_config SET status='connected', status_detail=?, last_checked_at=?, last_latency_ms=?, updated_at=? WHERE id=?")
          .run(`${prefix}Bridge MCP merespons HTTP ${res.status} (${latency} ms). Status Gemini Plus web tetap unconfigured.`, now, latency, now, CONFIG_ID);
      } else {
        this.db.prepare("UPDATE gemini_mcp_config SET status='error', status_detail=?, last_checked_at=?, last_latency_ms=?, updated_at=? WHERE id=?")
          .run(`Bridge MCP menolak health-check dengan HTTP ${res.status}.`, now, latency, now, CONFIG_ID);
      }
    } catch (err) {
      const latency = Math.max(0, Date.now() - start);
      const msg = redactMcpError(err instanceof Error ? err.message : String(err));
      this.db.prepare("UPDATE gemini_mcp_config SET status='unreachable', status_detail=?, last_checked_at=?, last_latency_ms=?, updated_at=? WHERE id=?")
        .run(`Bridge MCP tidak terjangkau: ${msg}`, now, latency, now, CONFIG_ID);
    } finally {
      clearTimeout(timer);
    }
    return this.status();
  }

  async reconnect(): Promise<GeminiMcpState> {
    return this.healthCheck();
  }

  async sendTestMessage(input: { groupId: string; text: string; isTest?: boolean }): Promise<{ ok: boolean; status: GeminiMcpConnectionStatus; message: GeminiMcpMessage; reply?: GeminiMcpMessage; error?: string }> {
    if (input.isTest !== true) {
      throw new CommandError("Ditolak: pengiriman MCP uji hanya diizinkan dengan penanda isTest=true.", "forbidden");
    }
    const text = String(input.text ?? "").trim();
    if (!text || text.length > 4000) throw new CommandError("Isi pesan uji wajib 1–4000 karakter.", "validation");
    const st = this.status();
    const now = this.now();
    const outbound: GeminiMcpMessage = {
      id: `gmcpm_${randomUUID()}`,
      groupId: input.groupId,
      direction: "outbound",
      body: text,
      isTest: true,
      status: st.enabled && st.endpointUrl ? "sent" : "failed",
      error: null,
      createdAt: now,
    };
    if (!st.enabled || !st.endpointUrl) {
      outbound.error = "Bridge MCP Gemini belum aktif/terkonfigurasi — pesan uji tidak dikirim dan tidak dipalsukan.";
      this.insertMessage(outbound);
      return { ok: false, status: st.status, message: outbound, error: outbound.error };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await this.fetchImpl(st.endpointUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: outbound.id,
          method: "tools/call",
          params: { name: "group_test_message", arguments: { groupId: input.groupId, text, isTest: true } },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        outbound.status = "failed";
        outbound.error = redactMcpError(`HTTP ${res.status} dari bridge MCP.`);
        this.insertMessage(outbound);
        return { ok: false, status: "error", message: outbound, error: outbound.error };
      }
      this.insertMessage(outbound);
      const bodyText = redactMcpError(await res.text());
      const reply: GeminiMcpMessage = {
        id: `gmcpm_${randomUUID()}`,
        groupId: input.groupId,
        direction: "inbound",
        body: bodyText.slice(0, 2000),
        isTest: true,
        status: "received",
        error: null,
        createdAt: this.now(),
      };
      this.insertMessage(reply);
      return { ok: true, status: "connected", message: outbound, reply };
    } catch (err) {
      outbound.status = "failed";
      outbound.error = redactMcpError(err instanceof Error ? err.message : String(err));
      this.insertMessage(outbound);
      return { ok: false, status: "unreachable", message: outbound, error: outbound.error };
    } finally {
      clearTimeout(timer);
    }
  }

  async readOnlyCall(toolName: string): Promise<{ ok: boolean; tool: string; result?: string; error?: string; status: GeminiMcpConnectionStatus }> {
    const tool = String(toolName ?? "").trim();
    if (!isAllowedReadOnlyTool(tool)) {
      throw new CommandError(`Tool "${tool}" ditolak: hanya tool read-only aman yang diizinkan.`, "forbidden");
    }
    const st = this.status();
    if (!st.enabled || !st.endpointUrl) {
      return { ok: false, tool, status: st.status, error: "Bridge MCP belum aktif/terkonfigurasi." };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await this.fetchImpl(st.endpointUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: `ro-${randomUUID().slice(0, 8)}`, method: "tools/call", params: { name: tool, arguments: {} } }),
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false, tool, status: "error", error: `HTTP ${res.status}` };
      const text = redactMcpError(await res.text());
      return { ok: true, tool, status: "connected", result: text };
    } catch (err) {
      return { ok: false, tool, status: "unreachable", error: redactMcpError(err instanceof Error ? err.message : String(err)) };
    } finally {
      clearTimeout(timer);
    }
  }

  cleanupTestMessages(groupId?: string | null): { deleted: number; remainingTest: number } {
    const res = groupId
      ? this.db.prepare("DELETE FROM gemini_mcp_messages WHERE group_id=? AND is_test=1").run(groupId)
      : this.db.prepare("DELETE FROM gemini_mcp_messages WHERE is_test=1").run();
    const remaining = Number((this.db.prepare("SELECT COUNT(*) c FROM gemini_mcp_messages WHERE is_test=1").get() as Row).c);
    return { deleted: Number(res.changes ?? 0), remainingTest: remaining };
  }

  private insertMessage(m: GeminiMcpMessage): void {
    this.db.prepare("INSERT INTO gemini_mcp_messages(id,group_id,direction,body,is_test,status,error,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(m.id, m.groupId, m.direction, m.body, m.isTest ? 1 : 0, m.status, m.error, m.createdAt);
  }
}