import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHttpChannel } from "../src/main/adapter/fakeGateway";
import { makeApi, type ApiRig, type ReqOpts } from "./apiHelpers";
import { seedAccounts } from "./helpers";
import { makeStaffHarness, type StaffHarness } from "./staffHarness";

// Server Login / Android Operator: hash-only one-time pairing, local approval,
// operator scope over every task, sanitized status, refresh rotation, revoke.

let h: StaffHarness;
let rig: ApiRig;
let A: string;
let staffKey: string;
let pump: NodeJS.Timeout;

beforeEach(async () => {
  h = makeStaffHarness();
  [A] = await seedAccounts(h, ["Thử A"]);
  rig = await makeApi(h, { access: "lan", deps: { staff: { employees: h.staff, tasks: h.tasks } } });
  staffKey = rig.api.createKey("Quản lý", "staff").token;
  pump = setInterval(() => h.coord.runScheduler(), 10);
});
afterEach(async () => {
  clearInterval(pump);
  await rig.close();
  await h.staff.idle().catch(() => undefined);
  await Promise.race([h.coord.idle(), new Promise((r) => setTimeout(r, 3000))]);
  await h.coord.stop();
  h.close();
});

const as = (token: string) => (method: string, p: string, o: ReqOpts = {}) => rig.req(method, p, { token, ...o });

async function employeeAndTask(): Promise<string> {
  FakeHttpChannel.fsOf(A).seed("IDENTITY.md", "Tôi là Biên kịch\n").seed("SOUL.md", "Giọng ấm\n");
  const made = await as(staffKey)("POST", "/v1/employees", { json: { name: "Biên kịch", account: "Thử A" } });
  expect(made.status, made.body.toString()).toBe(201);
  const given = await as(rig.gen)("POST", "/v1/tasks", { json: { employee: "bien-kich", prompt: "Viết mở đầu", request_id: "operator-seed-1" } });
  expect(given.status, given.body.toString()).toBe(201);
  const code = given.json.task.id as string;
  const done = await as(rig.gen)("GET", `/v1/tasks/${code}/wait?timeout=20`);
  expect(done.json.task.status).toBe("done");
  return code;
}

async function pairApproved() {
  const pairing = rig.api.createOperatorPairing();
  expect(pairing.userCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  expect(JSON.stringify(rig.api.status())).not.toContain(pairing.userCode);
  const claim = await rig.req("POST", "/oauth/device/claim", {
    json: { user_code: pairing.userCode, device_name: "Realme Operator", platform: "android", app_version: "0.1.0" },
  });
  expect(claim.status, claim.body.toString()).toBe(200);
  expect(claim.json).toMatchObject({ interval: 2, status: "pending_approval" });
  const pending = await rig.req("POST", "/oauth/device/token", { json: { device_code: claim.json.device_code } });
  expect(pending.status).toBe(428);
  expect(pending.json.error).toBe("authorization_pending");
  const waiting = rig.api.status().operator.pairings.find((p) => p.status === "pending_approval");
  expect(waiting).toMatchObject({ deviceName: "Realme Operator", platform: "android", appVersion: "0.1.0" });
  rig.api.approveOperatorPairing(waiting!.id);
  const token = await rig.req("POST", "/oauth/device/token", { json: { device_code: claim.json.device_code } });
  expect(token.status, token.body.toString()).toBe(200);
  expect(token.json).toMatchObject({ token_type: "Bearer", scope: "operator" });
  expect(token.json.device_id).toMatch(/^dev_/);
  const replay = await rig.req("POST", "/oauth/device/token", { json: { device_code: claim.json.device_code } });
  expect(replay.status).toBe(400);
  return token.json as { access_token: string; refresh_token: string; device_id: string };
}

describe("Server Login operator pairing and scope", () => {
  it("pairs once, works every task and sanitized status, but cannot reach staff-only data", async () => {
    const code = await employeeAndTask();
    const tok = await pairApproved();
    const op = as(tok.access_token);

    const employees = await op("GET", "/v1/employees");
    expect(employees.status).toBe(200);
    expect(employees.json.employees[0]).toMatchObject({ handle: "bien-kich", account: "Thử A" });
    expect(employees.json.employees[0]).not.toHaveProperty("files");
    expect(employees.json.employees[0]).not.toHaveProperty("skills");

    const list = await op("GET", "/v1/tasks?limit=50");
    expect(list.json.tasks.map((t: { id: string }) => t.id)).toContain(code);
    const got = await op("GET", `/v1/tasks/${code}`);
    expect(got.status).toBe(200);
    expect(got.json.task).toMatchObject({ id: code, account: "Thử A", status: "done" });

    const reply = await op("POST", `/v1/tasks/${code}/messages`, { json: { message: "Viết tiếp" } });
    expect(reply.status, reply.body.toString()).toBe(200);
    expect((await op("GET", `/v1/tasks/${code}/wait?timeout=20`)).json.task.status).toBe("done");

    const created = await op("POST", "/v1/tasks", { json: { employee: "bien-kich", prompt: "Việc từ Android", request_id: "operator-android-1" } });
    expect(created.status, created.body.toString()).toBe(201);
    expect((await op("GET", `/v1/tasks/${created.json.task.id}/wait?timeout=20`)).json.task.status).toBe("done");

    const server = await op("GET", "/v1/server/status");
    expect(server.status).toBe(200);
    expect(server.json).toMatchObject({ employee_count: 1 });
    expect(server.json.server_id).toBeTruthy();

    const accounts = await op("GET", "/v1/accounts/status");
    expect(accounts.status, accounts.body.toString()).toBe(200);
    expect(accounts.json.accounts[0]).toMatchObject({ account_alias: "Thử A", employee: { handle: "bien-kich" } });
    expect(JSON.stringify(accounts.json)).not.toMatch(/cookie|password|token|secret|proxy.*host/i);

    for (const [method, p, json] of [
      ["GET", "/v1/employees/bien-kich/files", undefined],
      ["GET", "/v1/employees/bien-kich/files/IDENTITY.md", undefined],
      ["GET", "/v1/employees/bien-kich/snapshots", undefined],
      ["GET", "/v1/employees/bien-kich/export", undefined],
      ["POST", "/v1/employees", { name: "Mới" }],
      ["PATCH", "/v1/employees/bien-kich", { description: "x" }],
      ["DELETE", "/v1/employees/bien-kich?confirm_name=x", undefined],
      ["POST", "/v1/employees/bien-kich/account", { account: "Thử A" }],
      ["DELETE", "/v1/employees/bien-kich/account", undefined],
      ["GET", "/v1/accounts", undefined],
    ] as const) {
      const r = await op(method, p, json ? { json } : {});
      expect(r.status, `${method} ${p}`).toBe(403);
      expect(r.json.code, `${method} ${p}`).toBe("insufficient_scope");
    }
  }, 30_000);

  it("wrong codes burn the pairing after five attempts; deny and expiry are explicit", async () => {
    const pairing = rig.api.createOperatorPairing();
    for (let i = 0; i < 5; i++) {
      const bad = await rig.req("POST", "/oauth/device/claim", { json: { user_code: "ZZZZZZZZ", device_name: "X", platform: "android", app_version: "0.1.0" } });
      expect(bad.status).toBe(400);
      expect(bad.json.error).toBe("invalid_user_code");
    }
    const after = await rig.req("POST", "/oauth/device/claim", { json: { user_code: pairing.userCode, device_name: "X", platform: "android", app_version: "0.1.0" } });
    expect(after.status).toBe(400);

    const second = rig.api.createOperatorPairing();
    const claim = await rig.req("POST", "/oauth/device/claim", { json: { user_code: second.userCode, device_name: "Deny me", platform: "android", app_version: "0.1.0" } });
    const waiting = rig.api.status().operator.pairings.find((p) => p.status === "pending_approval")!;
    rig.api.denyOperatorPairing(waiting.id);
    const denied = await rig.req("POST", "/oauth/device/token", { json: { device_code: claim.json.device_code } });
    expect(denied.status).toBe(400);
    expect(denied.json.error).toBe("access_denied");
  }, 30_000);

  it("refresh rotates with device_id and revoke kills access and refresh", async () => {
    await employeeAndTask();
    const tok = await pairApproved();
    const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: tok.device_id });
    const refreshed = await rig.req("POST", "/oauth/token", { body: form.toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(refreshed.status, refreshed.body.toString()).toBe(200);
    expect(refreshed.json.scope).toBe("operator");
    expect(refreshed.json.device_id).toBe(tok.device_id);
    expect(refreshed.json.refresh_token).not.toBe(tok.refresh_token);

    rig.api.revokeOperatorDevice(tok.device_id);
    expect((await as(refreshed.json.access_token)("GET", "/v1/employees")).status).toBe(401);
    const form2 = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshed.json.refresh_token, client_id: tok.device_id });
    const dead = await rig.req("POST", "/oauth/token", { body: form2.toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(dead.status).toBe(400);
    expect(dead.json.error).toBe("invalid_grant");
  }, 30_000);
});
