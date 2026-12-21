// Item 1: Auto-approval per akun — pure shared policy & types (no Node/Electron imports).

export const AUTO_APPROVAL_ALLOWED_SCOPES = [
  "operational_task",
  "test_item",
  "group_steer_queued",
  "read_only_tool",
] as const;

export const AUTO_APPROVAL_FORBIDDEN_SCOPES = [
  "secret",
  "login",
  "payment",
  "destructive",
  "real_decision",
] as const;

export type AutoApprovalAllowedScope = (typeof AUTO_APPROVAL_ALLOWED_SCOPES)[number];
export type AutoApprovalForbiddenScope = (typeof AUTO_APPROVAL_FORBIDDEN_SCOPES)[number];

export type AutoApprovalDecisionCode =
  | "approved"
  | "disabled"
  | "forbidden_scope"
  | "real_decision_protected"
  | "unknown_scope";

export interface AutoApprovalEvaluation {
  approved: boolean;
  code: AutoApprovalDecisionCode;
  reason: string;
  scope: string;
  accountId: string;
}

export interface AutoApprovalAuditEntry {
  id: string;
  accountId: string;
  actor: string;
  scope: string;
  decision: "approved" | "manual_required" | "denied" | "enabled" | "disabled";
  reason: string;
  targetRef: string | null;
  isTest: boolean;
  createdAt: number;
}

export interface AutoApprovalStatus {
  accountId: string;
  enabled: boolean;
  allowedScopes: readonly string[];
  forbiddenScopes: readonly string[];
}

const FORBIDDEN_PATTERN = /(secret|token|password|passwd|credential|cookie|api[_-]?key|login|signin|oauth|auth|pay|payment|billing|invoice|card|purchase|checkout|destructive|delete|destroy|drop|wipe|reset|rm_rf|real_decision)/i;

/**
 * Pure policy evaluator:
 * - Forbidden scopes (secret/login/payment/destructive/real_decision) are ALWAYS denied even if ON.
 * - Real decisions (isTestDecision === false on a decision scope) are ALWAYS protected.
 * - Safe default when account toggle is OFF: manual approval required.
 * - Only explicitly allow-listed operational scopes can be auto-approved when ON.
 */
export function evaluateAutoApprovalPolicy(input: {
  accountId: string;
  enabled: boolean;
  scope: string;
  isTestDecision?: boolean;
}): AutoApprovalEvaluation {
  const scope = String(input.scope ?? "").trim().toLowerCase();
  if (!scope) {
    return {
      approved: false,
      code: "unknown_scope",
      reason: "Scope approval kosong — ditolak untuk keamanan.",
      scope,
      accountId: input.accountId,
    };
  }
  if (
    (AUTO_APPROVAL_FORBIDDEN_SCOPES as readonly string[]).includes(scope) ||
    FORBIDDEN_PATTERN.test(scope)
  ) {
    return {
      approved: false,
      code: "forbidden_scope",
      reason: `Scope "${scope}" termasuk kategori terlarang (secret/login/pembayaran/destruktif/keputusan asli) dan tidak boleh disetujui otomatis.`,
      scope,
      accountId: input.accountId,
    };
  }
  if (scope.includes("decision") && input.isTestDecision !== true) {
    return {
      approved: false,
      code: "real_decision_protected",
      reason: "Keputusan asli dilindungi — hanya keputusan uji (is_test=1) yang boleh diproses dalam uji otomatis.",
      scope,
      accountId: input.accountId,
    };
  }
  if (!(AUTO_APPROVAL_ALLOWED_SCOPES as readonly string[]).includes(scope)) {
    return {
      approved: false,
      code: "unknown_scope",
      reason: `Scope "${scope}" tidak ada di daftar operasional aman — memerlukan persetujuan manual.`,
      scope,
      accountId: input.accountId,
    };
  }
  if (!input.enabled) {
    return {
      approved: false,
      code: "disabled",
      reason: "Auto-approval akun ini OFF (default aman) — menunggu persetujuan manual.",
      scope,
      accountId: input.accountId,
    };
  }
  return {
    approved: true,
    code: "approved",
    reason: `Disetujui otomatis untuk akun ini pada scope operasional aman "${scope}".`,
    scope,
    accountId: input.accountId,
  };
}
