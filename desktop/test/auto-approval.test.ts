import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AutoApprovalService } from "../src/main/autoApproval";
import { openDatabase } from "../src/main/db";
import { Repo } from "../src/main/repo";
import { sqlite } from "./helpers";

const dirs: string[] = [];
const dbs: { close(): void }[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) { try { db.close(); } catch { /* already closed */ } }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup(file?: string) {
  const dir = file ? path.dirname(file) : fs.mkdtempSync(path.join(os.tmpdir(), "m4-aa-"));
  if (!file) dirs.push(dir);
  const dbFile = file ?? path.join(dir, "data.sqlite");
  const backups = path.join(dir, "backups");
  const opened = openDatabase(sqlite, dbFile, backups);
  dbs.push(opened.db);
  if (!file) {
    opened.db.prepare("INSERT INTO accounts(id,alias,alias_key,avatar,state,created_at,rev) VALUES(?,?,?,?,?,?,?)")
      .run("acc-a", "Akun A", "akun a", 0, "ready", 1, 1);
    opened.db.prepare("INSERT INTO accounts(id,alias,alias_key,avatar,state,created_at,rev) VALUES(?,?,?,?,?,?,?)")
      .run("acc-b", "Akun B", "akun b", 1, "ready", 1, 1);
  }
  const repo = new Repo(opened.db);
  let now = 1_766_300_000_000;
  const service = new AutoApprovalService(repo, () => ++now);
  return { db: opened.db, dbFile, service };
}

describe("Item 1 — auto-approval per akun", () => {
  it("defaults safely to OFF for both accounts and isolates A ON from B OFF", () => {
    const env = setup();
    expect(env.service.status("acc-a").enabled).toBe(false);
    expect(env.service.status("acc-b").enabled).toBe(false);

    env.service.setEnabled("acc-a", true, "redy-test");
    expect(env.service.status("acc-a").enabled).toBe(true);
    expect(env.service.status("acc-b").enabled).toBe(false);

    const aRes = env.service.evaluate({ accountId: "acc-a", scope: "operational_task", actor: "juno", targetRef: "op-1" });
    const bRes = env.service.evaluate({ accountId: "acc-b", scope: "operational_task", actor: "juno", targetRef: "op-2" });
    expect(aRes.result.approved).toBe(true);
    expect(aRes.audit.decision).toBe("approved");
    expect(bRes.result.approved).toBe(false);
    expect(bRes.result.code).toBe("disabled");
    expect(bRes.audit.decision).toBe("manual_required");
  });

  it("always denies forbidden scopes and real decisions even when account toggle is ON", () => {
    const env = setup();
    env.service.setEnabled("acc-a", true, "redy-test");

    for (const scope of ["secret", "login", "payment", "destructive", "real_decision", "delete_all", "api_token"]) {
      const res = env.service.evaluate({ accountId: "acc-a", scope, actor: "bot" });
      expect(res.result.approved).toBe(false);
      expect(res.result.code).toBe("forbidden_scope");
      expect(res.audit.decision).toBe("denied");
    }

    const realDec = env.service.evaluate({ accountId: "acc-a", scope: "test_decision", isTestDecision: false });
    expect(realDec.result.approved).toBe(false);
    expect(realDec.result.code).toBe("real_decision_protected");
  });

  it("persists per-account setting and audit log across DB reopen", () => {
    const env1 = setup();
    const dbFile = env1.dbFile;
    env1.service.setEnabled("acc-a", true, "redy");
    env1.service.evaluate({ accountId: "acc-a", scope: "test_item", actor: "qa", isTestDecision: true });
    env1.db.close();

    const env2 = setup(dbFile);
    expect(env2.service.status("acc-a").enabled).toBe(true);
    expect(env2.service.status("acc-b").enabled).toBe(false);
    const logs = env2.service.audit("acc-a", 10);
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.some((l) => l.decision === "approved" && l.scope === "test_item")).toBe(true);
    expect(logs.some((l) => l.decision === "enabled" && l.actor === "redy")).toBe(true);
  });
});
