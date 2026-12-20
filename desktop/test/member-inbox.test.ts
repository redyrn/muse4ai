import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildMemberInbox, filterMemberInbox, type GroupDetail, type GroupMember, type GroupTask } from "../src/shared/groups";

// Beta.10 — Subgrup/Inbox Anggota (view terfilter, tanpa duplikasi) + panel sidebar utama.

const member = (id: string, name: string, handle: string): GroupMember => ({
  groupId: "g1", employeeId: id, employeeName: name, employeeHandle: handle,
  description: "", avatar: 0, role: "", joinedAt: 1,
});
const MEMBERS = [
  member("em_juno", "Juno", "full-stack-developer-tim-muse"),
  member("em_baxter", "Baxter", "frontend-tim-muse"),
  member("em_pepper", "Pepper", "backend-tim-muse"),
  member("em_merlin", "Merlin", "qa-reviewer-tim-muse"),
  member("em_pax", "Pax", "qa-dokumentasi-integrator-tim-muse"),
];
const task = (id: string, employeeId: string, extra: Partial<GroupTask> = {}): GroupTask => ({
  id, groupId: "g1", messageId: "m1", employeeId, employeeName: employeeId, employeeHandle: employeeId,
  employeeTaskSeq: 1, employeeTaskCode: "V-0001", title: "t", prompt: "p", status: "done", priority: "normal",
  blocker: null, followUpOwner: null, resultText: null, error: null, parentGroupTaskId: null,
  rootGroupTaskId: id, workItemId: null, handoffDepth: 0, handoffFromEmployeeId: null, handoffFromName: null,
  createdAt: 1, updatedAt: 1, rev: 1, archivedAt: null, ...extra,
});

const detail: Pick<GroupDetail, "members" | "messages" | "tasks" | "blockers" | "artifacts"> = {
  members: MEMBERS,
  tasks: [
    task("t_pepper", "em_pepper"),
    task("t_merlin", "em_merlin", { parentGroupTaskId: "t_pepper", handoffDepth: 1, handoffFromEmployeeId: "em_pepper", handoffFromName: "Pepper" }),
    task("t_baxter", "em_baxter", { status: "blocked", blocker: "API belum siap" }),
  ],
  messages: [
    { id: "m1", groupId: "g1", kind: "user", senderEmployeeId: null, senderName: "Redy", body: "@pepper periksa API login", groupTaskId: null, createdAt: 10 },
    { id: "m2", groupId: "g1", kind: "user", senderEmployeeId: null, senderName: "Redy", body: "@all uji bersama", groupTaskId: null, createdAt: 11 },
    { id: "m3", groupId: "g1", kind: "employee", senderEmployeeId: "em_juno", senderName: "Juno", body: "Kontrak tetap.\n@pepper: kerjakan endpoint", groupTaskId: null, createdAt: 12 },
    { id: "m4", groupId: "g1", kind: "employee", senderEmployeeId: "em_pepper", senderName: "Pepper", body: "DONE endpoint.\n@merlin: review bukti", groupTaskId: "t_pepper", createdAt: 13 },
    { id: "m5", groupId: "g1", kind: "employee", senderEmployeeId: "em_baxter", senderName: "Baxter", body: "UI selesai", groupTaskId: "t_baxter", createdAt: 14 },
    { id: "m6", groupId: "g1", kind: "system", senderEmployeeId: null, senderName: "Sistem", body: "Tugas Pepper selesai", groupTaskId: "t_pepper", createdAt: 15 },
  ],
  blockers: [
    { groupTaskId: "t_baxter", workItemId: null, employeeName: "Baxter", blocker: "API belum siap", followUpOwner: "Pepper", createdAt: 16, resolvedAt: null, evidence: null },
  ],
  artifacts: [
    { id: "a1", groupId: "g1", workItemId: null, groupTaskId: "t_pepper", name: "test-api.log", kind: "test", content: "12 passed", createdBy: "Pepper", createdAt: 17 },
  ],
};

describe("beta.10 inbox anggota", () => {
  it("Pepper: perintah Redy, @all, handoff Juno masuk; balasan+handoff ke Merlin keluar; sistem masuk", () => {
    const inbox = buildMemberInbox(detail, "em_pepper");
    const byId = new Map(inbox.map((e) => [e.sourceId, e]));
    expect(byId.get("m1")).toMatchObject({ sender: "redy", direction: "masuk" });
    expect(byId.get("m2")).toMatchObject({ sender: "redy", direction: "masuk" });
    expect(byId.get("m3")).toMatchObject({ sender: "em_juno", direction: "masuk" });
    expect(byId.get("m4")).toMatchObject({ sender: "em_pepper", direction: "keluar", recipientIds: ["em_merlin"] });
    expect(byId.get("m6")).toMatchObject({ sender: "system", direction: "masuk" });
    expect(byId.has("m5")).toBe(false); // komunikasi Baxter saja tidak masuk inbox Pepper
    expect(byId.get("a1")).toMatchObject({ sourceType: "artifact", direction: "keluar" });
  });

  it("tidak dobel: kunci unik dan handoff yang sama keluar di Pepper, masuk di Merlin", () => {
    const pepper = buildMemberInbox(detail, "em_pepper");
    expect(new Set(pepper.map((e) => e.key)).size).toBe(pepper.length);
    const merlin = buildMemberInbox(detail, "em_merlin");
    expect(merlin.find((e) => e.sourceId === "m4")).toMatchObject({ sender: "em_pepper", direction: "masuk" });
    expect(merlin.filter((e) => e.sourceId === "m4")).toHaveLength(1);
  });

  it("kendala tampil di inbox pemilik tugas", () => {
    const baxter = buildMemberInbox(detail, "em_baxter");
    expect(baxter.find((e) => e.sourceType === "blocker")).toMatchObject({ direction: "keluar", kindLabel: "Kendala" });
  });

  it("filter pengirim, arah, dan pencarian", () => {
    const pepper = buildMemberInbox(detail, "em_pepper");
    expect(filterMemberInbox(pepper, { sender: "em_juno" }).map((e) => e.sourceId)).toEqual(["m3"]);
    expect(filterMemberInbox(pepper, { sender: "redy" }).map((e) => e.sourceId)).toEqual(["m1", "m2"]);
    expect(filterMemberInbox(pepper, { direction: "keluar" }).map((e) => e.sourceId)).toEqual(["m4", "a1"]);
    expect(filterMemberInbox(pepper, { query: "endpoint" }).map((e) => e.sourceId)).toEqual(["m3", "m4"]);
    expect(filterMemberInbox(pepper, {})).toHaveLength(pepper.length);
  });

  it("anggota tidak dikenal menghasilkan inbox kosong", () => {
    expect(buildMemberInbox(detail, "em_asing")).toEqual([]);
  });
});

describe("beta.10 UI subgrup + panel sidebar", () => {
  const groups = fs.readFileSync(path.join(__dirname, "../src/renderer/screens/Groups.tsx"), "utf8");
  const chrome = fs.readFileSync(path.join(__dirname, "../src/renderer/components/Chrome.tsx"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "../src/renderer/App.tsx"), "utf8");

  it("strip Semua Komunikasi + anggota, filter pengirim/arah/pencarian, read-only", () => {
    for (const text of ["Semua Komunikasi", "Subgrup anggota", "Semua pengirim", "Dari Redy", "Dari Sistem", "Cari komunikasi", "data-inbox-entry", "buildMemberInbox", "filterMemberInbox"]) {
      expect(groups).toContain(text);
    }
  });

  it("sidebar utama dapat dilipat, persisten via settings, keyboard accessible", () => {
    expect(chrome).toContain('id="sidebar-utama"');
    expect(chrome).toContain("aria-expanded={!collapsed}");
    expect(chrome).toContain('aria-controls="sidebar-utama"');
    expect(app).toContain("settings.sidebarCollapsed");
    expect(app).toContain('key: "sidebarCollapsed"');
    expect(app).toContain("sidebarManual ?? (width < 1280 || sidebarCollapsed)");
  });
});
