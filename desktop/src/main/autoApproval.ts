import { randomUUID } from "node:crypto";
import {
  AUTO_APPROVAL_ALLOWED_SCOPES,
  AUTO_APPROVAL_FORBIDDEN_SCOPES,
  evaluateAutoApprovalPolicy,
  type AutoApprovalAuditEntry,
  type AutoApprovalEvaluation,
  type AutoApprovalStatus,
} from "../shared/autoApproval";
import { CommandError } from "./commandError";
import type { Repo } from "./repo";

type Row = Record<string, unknown>;

/**
 * Item 1: Persistent per-account auto-approval service with audit log.
 * Safe default OFF (`auto_approve = 0`). Strict isolation between accounts.
 */
export class AutoApprovalService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.ensureSchema();
  }

  private get db() {
    return this.repo.db;
  }

  private ensureSchema(): void {
    try {
      const acols = new Set((this.db.prepare("PRAGMA table_info(accounts)").all() as Row[]).map((r) => String(r.name)));
      if (acols.size && !acols.has("auto_approve")) {
        this.db.exec("ALTER TABLE accounts ADD COLUMN auto_approve INTEGER NOT NULL DEFAULT 0");
      }
      this.db.exec(`CREATE TABLE IF NOT EXISTS auto_approval_audit (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        actor TEXT NOT NULL,
        scope TEXT NOT NULL,
        decision TEXT NOT NULL,
        reason TEXT NOT NULL,
        target_ref TEXT,
        is_test INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )`);
      this.db.exec("CREATE INDEX IF NOT EXISTS auto_approval_audit_acc ON auto_approval_audit(account_id, created_at DESC)");
    } catch {
      /* schema initializes when database is opened */
    }
  }

  private mustAccount(accountId: string): Row {
    const row = this.db.prepare("SELECT id, alias, auto_approve FROM accounts WHERE id=?").get(accountId) as Row | undefined;
    if (!row) throw new CommandError("Akun tidak ditemukan", "not_found");
    return row;
  }

  status(accountId: string): AutoApprovalStatus {
    const row = this.mustAccount(accountId);
    return {
      accountId: String(row.id),
      enabled: Number(row.auto_approve ?? 0) === 1,
      allowedScopes: AUTO_APPROVAL_ALLOWED_SCOPES,
      forbiddenScopes: AUTO_APPROVAL_FORBIDDEN_SCOPES,
    };
  }

  setEnabled(accountId: string, on: boolean, actor = "user"): AutoApprovalStatus {
    const prev = this.mustAccount(accountId);
    const oldVal = Number(prev.auto_approve ?? 0) === 1 ? 1 : 0;
    const now = this.now();
    const enabled = Boolean(on);
    const newVal = enabled ? 1 : 0;
    this.repo.tx(() => {
      this.db.prepare("UPDATE accounts SET auto_approve=?, rev=? WHERE id=?").run(enabled ? 1 : 0, this.repo.nextRev(), accountId);
      this.recordAudit({
        accountId,
        actor: String(actor || "user").slice(0, 80),
        scope: "setting_toggle",
        decision: enabled ? "enabled" : "disabled",
        reason: enabled ? `Auto-approval operasional diaktifkan untuk akun ini (old=${oldVal} -> new=${newVal}).` : `Auto-approval dinonaktifkan (old=${oldVal} -> new=${newVal}).`,
        targetRef: accountId,
        isTest: false,
        createdAt: now,
      });
    });
    return this.status(accountId);
  }

  evaluate(input: {
    accountId: string;
    scope: string;
    actor?: string;
    targetRef?: string | null;
    isTestDecision?: boolean;
  }): { result: AutoApprovalEvaluation; audit: AutoApprovalAuditEntry } {
    const st = this.status(input.accountId);
    const result = evaluateAutoApprovalPolicy({
      accountId: st.accountId,
      enabled: st.enabled,
      scope: input.scope,
      isTestDecision: input.isTestDecision,
    });
    const decision: AutoApprovalAuditEntry["decision"] = result.approved
      ? "approved"
      : result.code === "disabled"
        ? "manual_required"
        : "denied";
    const audit = this.recordAudit({
      accountId: st.accountId,
      actor: String(input.actor ?? "system").slice(0, 80),
      scope: result.scope || String(input.scope),
      decision,
      reason: result.reason,
      targetRef: input.targetRef ? String(input.targetRef).slice(0, 120) : null,
      isTest: Boolean(input.isTestDecision || input.scope === "test_item"),
      createdAt: this.now(),
    });
    return { result, audit };
  }

  audit(accountId?: string | null, limit = 50): AutoApprovalAuditEntry[] {
    const lim = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));
    const rows = accountId
      ? (this.db.prepare("SELECT * FROM auto_approval_audit WHERE account_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(accountId, lim) as Row[])
      : (this.db.prepare("SELECT * FROM auto_approval_audit ORDER BY created_at DESC, rowid DESC LIMIT ?").all(lim) as Row[]);
    return rows.map((r) => ({
      id: String(r.id),
      accountId: String(r.account_id),
      actor: String(r.actor),
      scope: String(r.scope),
      decision: String(r.decision) as AutoApprovalAuditEntry["decision"],
      reason: String(r.reason),
      targetRef: r.target_ref ? String(r.target_ref) : null,
      isTest: Number(r.is_test ?? 0) === 1,
      createdAt: Number(r.created_at),
    }));
  }

  private recordAudit(entry: Omit<AutoApprovalAuditEntry, "id">): AutoApprovalAuditEntry {
    const id = `aaud_${randomUUID()}`;
    this.db.prepare(`INSERT INTO auto_approval_audit
      (id,account_id,actor,scope,decision,reason,target_ref,is_test,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(id, entry.accountId, entry.actor, entry.scope, entry.decision, entry.reason, entry.targetRef, entry.isTest ? 1 : 0, entry.createdAt);
    return { id, ...entry };
  }
}
