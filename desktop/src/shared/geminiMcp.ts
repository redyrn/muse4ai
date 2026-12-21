// Item 4: MCP Gemini bridge/adapter for Grup Chat — pure shared types & rules.
// Honest status only: never stores credentials/tokens and never fakes a connected state.
// Local Bansos bridge (127.0.0.1:47831 -> 127.0.0.1:17070 auto-low) is NOT a Gemini Plus web session.

export type GeminiMcpConnectionStatus =
  | "unconfigured"
  | "connected"
  | "degraded"
  | "unreachable"
  | "error";

export const LOCAL_BANSOS_BRIDGE_DEFAULT_URL = "http://127.0.0.1:47831/mcp";
export const LOCAL_BANSOS_BRIDGE_LABEL = "Bridge Gemini lokal via Bansos (BUKAN sesi Gemini Plus web)";

export const GEMINI_MCP_READ_ONLY_TOOLS = [
  "health",
  "status",
  "list_tools",
  "group_summary",
] as const;

export type GeminiMcpReadOnlyTool = (typeof GEMINI_MCP_READ_ONLY_TOOLS)[number];

export interface GeminiMcpState {
  enabled: boolean;
  endpointUrl: string;
  participantName: string;
  mode: "unconfigured" | "local_bansos_bridge" | "bridge_http";
  status: GeminiMcpConnectionStatus;
  statusDetail: string;
  /** Always strictly false for local Bansos bridge; true only if a real web MCP session were ever verified. */
  isGeminiPlusWeb: boolean;
  /** Separate honest status for Gemini Plus web session (not implemented without official MCP/login). */
  geminiPlusWebStatus: "unconfigured";
  lastCheckedAt: number | null;
  lastLatencyMs: number | null;
  testMessageCount: number;
}

export interface GeminiMcpMessage {
  id: string;
  groupId: string;
  direction: "outbound" | "inbound" | "status";
  body: string;
  isTest: boolean;
  status: "sent" | "received" | "failed" | "rejected";
  error: string | null;
  createdAt: number;
}

const SECRET_IN_TEXT = /(authorization\s*[:=]\s*bearer\s+\S+|bearer\s+[a-z0-9._-]+|authorization\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+|token\s*[:=]\s*\S+|password\s*[:=]\s*\S+|cookie\s*[:=]\s*\S+)/gi;

/** Redact any accidental credential/token patterns from error messages before showing or logging. */
export function redactMcpError(text: string): string {
  return String(text ?? "").replace(SECRET_IN_TEXT, "[REDACTED]").slice(0, 400);
}

/** Validate an HTTP(S) bridge URL and strip any embedded userinfo (user:pass@). */
export function sanitizeBridgeUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return { ok: true, url: "" };
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return { ok: false, error: "Endpoint bridge MCP wajib memakai http:// atau https://" };
    }
    if (u.username || u.password) {
      return { ok: false, error: "Jangan masukkan username/password/token di URL endpoint bridge MCP." };
    }
    return { ok: true, url: u.toString().replace(/\/+$/, "") };
  } catch {
    return { ok: false, error: "Format URL endpoint bridge MCP tidak valid." };
  }
}

export function isLocalBansosBridgeUrl(raw: string): boolean {
  try {
    const u = new URL(String(raw ?? "").trim());
    return (u.hostname === "127.0.0.1" || u.hostname === "localhost") && u.port === "47831";
  } catch {
    return false;
  }
}

export function isAllowedReadOnlyTool(toolName: string): toolName is GeminiMcpReadOnlyTool {
  return (GEMINI_MCP_READ_ONLY_TOOLS as readonly string[]).includes(String(toolName ?? "").trim());
}