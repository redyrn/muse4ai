import type { TaskState } from "./employee/tasks";
import type { SwarmState } from "./swarm";

// Grup Chat Fase 1.5 — pure shared rules/types (no Electron/Node imports).

export type GroupTaskStatus = "claim" | "working" | "blocked" | "review" | "done" | "failed" | "cancelled";
export type GroupTaskPriority = "tinggi" | "normal" | "rendah";
export type GroupMessageKind = "user" | "system" | "employee" | "task";

export interface ChatGroup {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  rev: number;
  frozenAt: number | null;
  memberCount: number;
  activeTasks: number;
  lastMessage: string | null;
  lastMessageAt: number | null;
}

export interface GroupMember {
  groupId: string;
  employeeId: string;
  employeeName: string;
  employeeHandle: string;
  description: string;
  avatar: number;
  role: string;
  joinedAt: number;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  kind: GroupMessageKind;
  senderEmployeeId: string | null;
  senderName: string;
  body: string;
  groupTaskId: string | null;
  createdAt: number;
}

export interface GroupTask {
  id: string;
  groupId: string;
  messageId: string;
  employeeId: string;
  employeeName: string;
  employeeHandle: string;
  employeeTaskSeq: number | null;
  employeeTaskCode: string | null;
  title: string;
  prompt: string;
  status: GroupTaskStatus;
  priority: GroupTaskPriority;
  blocker: string | null;
  followUpOwner: string | null;
  resultText: string | null;
  error: string | null;
  parentGroupTaskId: string | null;
  rootGroupTaskId: string;
  workItemId: string | null;
  handoffDepth: number;
  handoffFromEmployeeId: string | null;
  handoffFromName: string | null;
  createdAt: number;
  updatedAt: number;
  rev: number;
  archivedAt: number | null;
  isTest?: boolean;
}

export interface GroupMemberStats {
  employeeId: string;
  active: number;
  done: number;
  failed: number;
  total: number;
}

export interface GroupSummary {
  active: number;
  blocked: number;
  review: number;
  done: number;
  failed: number;
  cancelled: number;
  handoffs: number;
  members: GroupMemberStats[];
}

export type GroupWorkStatus = "planned" | "running" | "blocked" | "review" | "done" | "failed" | "frozen";
export interface GroupWorkItem {
  id: string; groupId: string; title: string; goal: string; priority: GroupTaskPriority;
  status: GroupWorkStatus; criteria: string[]; evidenceKinds: string[];
  ownerEmployeeId: string | null; ownerName: string | null; openDecisionCount: number;
  taskCount: number; doneTasks: number; createdAt: number; updatedAt: number;
}
export type GroupDecisionKind = "blocked" | "review" | "approval" | "critical";
export interface GroupDecision {
  id: string; groupId: string; workItemId: string | null; groupTaskId: string | null;
  kind: GroupDecisionKind; title: string; detail: string;
  status: "open" | "resolved"; critical: boolean; priority: GroupTaskPriority;
  createdAt: number; resolvedAt: number | null; evidence: string | null;
  isTest?: boolean;
}

export const TEST_ITEM_LABEL = "🧪 UJI SEKALI PAKAI — BOLEH DIHAPUS";
export const TEST_SANDBOX_EMPLOYEE_ID = "test-sandbox";

export function formatTestItemTag(now = Date.now(), suffix = Math.random().toString(36).slice(2, 6).toUpperCase()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `UJI-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${suffix}`;
}
export type GroupSteerStatus = "queued" | "sent" | "failed";
export interface GroupSteer {
  id: string; groupId: string; workItemId: string | null; groupTaskId: string;
  text: string; status: GroupSteerStatus; clientRequestId: string;
  createdAt: number; deliveredAt: number | null; error: string | null;
}
export interface GroupArtifact {
  id: string; groupId: string; workItemId: string | null; groupTaskId: string | null;
  name: string; kind: string; content: string; createdBy: string; createdAt: number;
}
export interface GroupBlocker {
  groupTaskId: string; workItemId: string | null; employeeName: string; blocker: string;
  followUpOwner: string | null; createdAt: number; resolvedAt: number | null; evidence: string | null;
}
export interface GroupDetail {
  group: ChatGroup;
  members: GroupMember[];
  messages: GroupMessage[];
  tasks: GroupTask[];
  workItems: GroupWorkItem[];
  decisions: GroupDecision[];
  steers: GroupSteer[];
  artifacts: GroupArtifact[];
  blockers: GroupBlocker[];
  summary: GroupSummary;
  swarm?: SwarmState;
}

export const MAX_GROUP_HANDOFF_DEPTH = 5;

export const GROUP_TASK_LABEL: Record<GroupTaskStatus, string> = {
  claim: "CLAIM",
  working: "Bekerja",
  blocked: "Terhambat",
  review: "Menunggu review",
  done: "DONE",
  failed: "Gagal",
  cancelled: "Dibatalkan",
};

export function groupStatusFromTask(state: TaskState): GroupTaskStatus {
  if (state === "running") return "working";
  if (state === "done") return "done";
  if (state === "failed") return "failed";
  if (state === "cancelled") return "cancelled";
  return "claim"; // queued / waiting_account: claimed by the group, not yet proven working
}

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

/** Tag aliases for an employee: full handle, first handle segment, and name without spaces. */
export function mentionAliases(m: Pick<GroupMember, "employeeName" | "employeeHandle">): string[] {
  const name = fold(m.employeeName).replace(/[^a-z0-9]+/g, "");
  const handle = fold(m.employeeHandle).replace(/^@/, "");
  // Nama pendek Tim Muse juga alias tag: @juno/@baxter/@pepper/@merlin/@pax.
  const team: [RegExp, string][] = [[/full-stack/, "juno"], [/frontend/, "baxter"], [/backend/, "pepper"], [/qa-reviewer/, "merlin"], [/qa-dokumentasi/, "pax"]];
  const teamAlias = team.find(([re]) => re.test(`${fold(m.employeeName)} ${handle}`))?.[1];
  return [...new Set([handle, handle.split("-")[0], name, teamAlias].filter(Boolean) as string[])];
}

/**
 * Members tagged directly in a Redy message, in tag order, each once. `@all` expands to every
 * group member (F13); combined individual tags deduplicate. Employee replies never use this
 * parser for mass assignment — their `@all:` handoff stays rejected in parseGroupHandoffs.
 *
 * A structured handoff example (`@handle: tugas`) quoted in the user's instruction is not a
 * direct tag: the employee receiving the direct task creates that handoff from their reply.
 * Ignoring it here prevents the handoff target from also receiving a duplicate direct task
 * (field bug 2026-12-20). Employee replies still go through parseGroupHandoffs unchanged.
 */
export function parseGroupMentions(text: string, members: readonly GroupMember[]): GroupMember[] {
  const byAlias = new Map<string, GroupMember>();
  for (const m of members) for (const a of mentionAliases(m)) if (!byAlias.has(a)) byAlias.set(a, m);
  const directText = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*@[a-zA-Z0-9][a-zA-Z0-9_-]*\s*:/.test(line))
    .map((line) => {
      // Inline quoted handoff, e.g. "tambahkan baris handoff persis: @merlin: review ...".
      const quoted = /\bhandoff\b[^@\n]*\s(@[a-zA-Z0-9][a-zA-Z0-9_-]*\s*:.*)$/i.exec(line);
      return quoted ? line.slice(0, quoted.index + quoted[0].length - quoted[1].length) : line;
    })
    .join("\n");
  const out: GroupMember[] = [];
  const seen = new Set<string>();
  for (const match of directText.matchAll(/(?:^|\s)@([a-zA-Z0-9][a-zA-Z0-9_-]*)/g)) {
    const alias = fold(match[1]).replace(/_/g, "-");
    if (alias === "all") {
      for (const m of members) if (!seen.has(m.employeeId)) { seen.add(m.employeeId); out.push(m); }
      continue;
    }
    const member = byAlias.get(alias) ?? byAlias.get(alias.replace(/-/g, ""));
    if (member && !seen.has(member.employeeId)) {
      seen.add(member.employeeId);
      out.push(member);
    }
  }
  return out;
}

export function groupTaskTitle(text: string): string {
  const clean = text.replace(/(?:^|\s)@[a-zA-Z0-9][a-zA-Z0-9_-]*/g, " ").replace(/\s+/g, " ").trim();
  const first = clean.split(/[.!?\n]/)[0]?.trim() || "Tugas grup";
  return first.length > 90 ? `${first.slice(0, 87)}…` : first;
}


export interface GroupHandoff {
  member: GroupMember;
  task: string;
}

export interface ParsedGroupHandoffs {
  accepted: GroupHandoff[];
  rejected: { handle: string; task: string; reason: "not_member" | "self" | "all" }[];
}

/**
 * Structured employee handoff, one per line: `@handle: tugas`.
 * Only group members other than the sender are accepted; @all never creates tasks.
 * Exact target+task duplicates in one reply collapse to one handoff.
 */
export function parseGroupHandoffs(
  text: string,
  members: readonly GroupMember[],
  senderEmployeeId: string,
): ParsedGroupHandoffs {
  const byAlias = new Map<string, GroupMember>();
  for (const m of members) for (const a of mentionAliases(m)) if (!byAlias.has(a)) byAlias.set(a, m);
  const accepted: GroupHandoff[] = [];
  const rejected: ParsedGroupHandoffs["rejected"] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*@([a-zA-Z0-9][a-zA-Z0-9_-]*)\s*:\s*(.+?)\s*$/.exec(line);
    if (!match) continue;
    const rawHandle = match[1];
    const task = match[2].trim();
    if (!task) continue;
    const alias = fold(rawHandle).replace(/_/g, "-");
    if (alias === "all") {
      rejected.push({ handle: rawHandle, task, reason: "all" });
      continue;
    }
    const member = byAlias.get(alias) ?? byAlias.get(alias.replace(/-/g, ""));
    if (!member) {
      rejected.push({ handle: rawHandle, task, reason: "not_member" });
      continue;
    }
    if (member.employeeId === senderEmployeeId) {
      rejected.push({ handle: rawHandle, task, reason: "self" });
      continue;
    }
    const key = `${member.employeeId}\n${fold(task).replace(/\s+/g, " ")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    accepted.push({ member, task: task.slice(0, 4000) });
  }
  return { accepted, rejected };
}

export function summarizeGroup(members: readonly GroupMember[], tasks: readonly GroupTask[]): GroupSummary {
  const byMember = new Map(members.map((m) => [m.employeeId, {
    employeeId: m.employeeId, active: 0, done: 0, failed: 0, total: 0,
  }]));
  const summary: GroupSummary = { active: 0, blocked: 0, review: 0, done: 0, failed: 0, cancelled: 0, handoffs: 0, members: [...byMember.values()] };
  for (const t of tasks) {
    if (t.parentGroupTaskId) summary.handoffs += 1;
    if (t.status === "claim" || t.status === "working") summary.active += 1;
    else if (t.status === "blocked") summary.blocked += 1;
    else if (t.status === "review") summary.review += 1;
    else if (t.status === "done") summary.done += 1;
    else if (t.status === "failed") summary.failed += 1;
    else if (t.status === "cancelled") summary.cancelled += 1;
    const stats = byMember.get(t.employeeId);
    if (stats) {
      stats.total += 1;
      if (t.status === "claim" || t.status === "working") stats.active += 1;
      else if (t.status === "done") stats.done += 1;
      else if (t.status === "failed") stats.failed += 1;
    }
  }
  return summary;
}


/** Priority may be stated explicitly, e.g. `Prioritas: tinggi` or `[Prioritas tinggi]`. */
export function parseGroupPriority(text: string): GroupTaskPriority {
  const m = /prioritas\s*:?\s*(tinggi|urgent|kritis|normal|sedang|rendah)/i.exec(text);
  if (!m) return "normal";
  const value = m[1].toLowerCase();
  if (["tinggi", "urgent", "kritis"].includes(value)) return "tinggi";
  if (value === "rendah") return "rendah";
  return "normal";
}

export interface GroupWorkflowSignal {
  status: "blocked" | "review" | null;
  blocker: string | null;
}

/**
 * Explicit employee workflow signal in a reply:
 * `BLOCKED: kendala spesifik` / `TERHAMBAT: ...`, or `MENUNGGU REVIEW: ...`.
 */
export function parseGroupWorkflowSignal(text: string): GroupWorkflowSignal {
  for (const line of text.split(/\r?\n/)) {
    const blocked = /^\s*(?:BLOCKED|TERHAMBAT)\s*:\s*(.+?)\s*$/i.exec(line);
    if (blocked) return { status: "blocked", blocker: blocked[1].slice(0, 1000) };
    const review = /^\s*(?:MENUNGGU REVIEW|REVIEW)\s*:\s*(.+?)\s*$/i.exec(line);
    if (review) return { status: "review", blocker: review[1].slice(0, 1000) };
  }
  return { status: null, blocker: null };
}

export interface GroupDecisionSignal {
  kind: GroupDecisionKind;
  detail: string;
  critical: boolean;
}

/**
 * Decision-inbox signals in an employee reply, one per explicit line:
 * `BLOCKED:`/`TERHAMBAT:`, `MENUNGGU REVIEW:`/`REVIEW:`,
 * `MENUNGGU PERSETUJUAN:`/`PERLU KEPUTUSAN:`/`APPROVAL:`, `KRITIS:`/`CRITICAL:`.
 * Identical kind+detail lines in one reply collapse; persistence dedups across resyncs.
 */
export function parseGroupDecisionSignals(text: string, priority: GroupTaskPriority = "normal"): GroupDecisionSignal[] {
  const patterns: [RegExp, GroupDecisionKind][] = [
    [/^\s*(?:BLOCKED|TERHAMBAT)\s*:\s*(.+?)\s*$/i, "blocked"],
    [/^\s*(?:MENUNGGU REVIEW|REVIEW)\s*:\s*(.+?)\s*$/i, "review"],
    [/^\s*(?:MENUNGGU PERSETUJUAN|PERLU PERSETUJUAN|MENUNGGU KEPUTUSAN|PERLU KEPUTUSAN|APPROVAL)\s*:\s*(.+?)\s*$/i, "approval"],
    [/^\s*(?:KRITIS|CRITICAL)\s*:\s*(.+?)\s*$/i, "critical"],
  ];
  const out: GroupDecisionSignal[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    for (const [re, kind] of patterns) {
      const m = re.exec(line);
      if (!m) continue;
      const detail = m[1].slice(0, 1000);
      const key = `${kind}\n${fold(detail).replace(/\s+/g, " ").trim()}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ kind, detail, critical: kind === "critical" || priority === "tinggi" });
      }
      break;
    }
  }
  return out;
}

export const GROUP_WORK_BUDGET = 25;
/** beta.14: cap tugas aktif per grup untuk handoff/swarm; pesan langsung Redy tidak dikunci. */
export const GROUP_ACTIVE_CAP = 25;
export const GROUP_EVIDENCE_KINDS = ["patch", "commit", "test", "screenshot", "review", "field", "report"] as const;

/** Short display name: known team names win, otherwise first word of the employee name. */
export function shortMemberName(m: Pick<GroupMember, "employeeName" | "employeeHandle">): string {
  const known = ["Juno", "Baxter", "Pepper", "Merlin", "Pax"].find((n) =>
    new RegExp(`\\b${n}\\b`, "i").test(`${m.employeeName} ${m.employeeHandle}`));
  if (known) return known;
  // Employee Tim Muse sering bernama per role ("Backend Tim Muse" / @backend-tim-muse).
  const roleName: [RegExp, string][] = [
    [/full-stack/i, "Juno"], [/frontend/i, "Baxter"], [/backend/i, "Pepper"],
    [/qa-reviewer|qa \/ reviewer/i, "Merlin"], [/qa-dokumentasi|qa \/ dokumentasi/i, "Pax"],
  ];
  const byRole = roleName.find(([re]) => re.test(`${m.employeeName} ${m.employeeHandle}`));
  return byRole?.[1] ?? (m.employeeName.trim().split(/\s+/)[0] || m.employeeName);
}

/** Normalized task fingerprint for deduplication (target + purpose). */
export function groupTaskFingerprint(employeeId: string, instruction: string): string {
  const purpose = fold(instruction)
    .replace(/(?:^|\s)@[a-z0-9][a-z0-9_-]*/g, " ")
    .replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
  return `${employeeId}\n${purpose}`;
}

/** Semantic loop phrases that must not keep spawning tasks. */
export function isGroupLoopPhrase(instruction: string): boolean {
  return /(minta|kirim|butuh).{0,40}(kontrak|link repo|persetujuan|bukti yang sama)|verifikasi ulang.{0,40}(commit|bukti)/i.test(instruction);
}

/** Beta.10 Subgrup/Inbox Anggota — view terfilter dari data kanonis grup, bukan salinan chat. */
export type MemberInboxSender = "redy" | "system" | string; // employeeId untuk employee
export type MemberInboxDirection = "masuk" | "keluar" | "partisipasi";
export interface MemberInboxEntry {
  key: string;
  sourceType: "message" | "blocker" | "artifact";
  sourceId: string;
  sender: MemberInboxSender;
  senderName: string;
  recipientIds: string[];
  direction: MemberInboxDirection;
  kindLabel: string;
  body: string;
  status: GroupTaskStatus | null;
  taskCode: string | null;
  createdAt: number;
}
export interface MemberInboxFilter {
  sender?: string; // "all" | "redy" | "system" | employeeId
  direction?: "all" | MemberInboxDirection;
  query?: string;
}

export function buildMemberInbox(
  detail: Pick<GroupDetail, "members" | "messages" | "tasks" | "blockers" | "artifacts">,
  memberId: string,
): MemberInboxEntry[] {
  const member = detail.members.find((m) => m.employeeId === memberId);
  if (!member) return [];
  const taskById = new Map(detail.tasks.map((t) => [t.id, t]));
  const nameOf = (id: string | null) => {
    const m = detail.members.find((x) => x.employeeId === id);
    return m ? shortMemberName(m) : "Anggota";
  };
  const entries = new Map<string, MemberInboxEntry>();
  const push = (e: MemberInboxEntry) => { if (!entries.has(e.key)) entries.set(e.key, e); };

  for (const msg of detail.messages) {
    const task = msg.groupTaskId ? taskById.get(msg.groupTaskId) : undefined;
    const sender: MemberInboxSender = msg.kind === "user" ? "redy" : msg.kind === "employee" && msg.senderEmployeeId ? msg.senderEmployeeId : "system";
    let recipientIds: string[] = [];
    if (msg.kind === "user") recipientIds = parseGroupMentions(msg.body, detail.members).map((m) => m.employeeId);
    else if (msg.kind === "employee" && msg.senderEmployeeId) {
      recipientIds = parseGroupHandoffs(msg.body, detail.members, msg.senderEmployeeId).accepted.map((h) => h.member.employeeId);
      if (task && task.employeeId !== msg.senderEmployeeId) recipientIds.push(task.employeeId);
    } else if (task) recipientIds = [task.employeeId];
    recipientIds = [...new Set(recipientIds)];
    const relevant = sender === memberId || recipientIds.includes(memberId) || task?.employeeId === memberId || task?.handoffFromEmployeeId === memberId;
    if (!relevant) continue;
    const direction: MemberInboxDirection = sender === memberId ? "keluar" : recipientIds.includes(memberId) || task?.employeeId === memberId ? "masuk" : "partisipasi";
    push({
      key: `message:${msg.id}`, sourceType: "message", sourceId: msg.id, sender,
      senderName: sender === "redy" ? "Redy" : sender === "system" ? "Sistem" : nameOf(sender),
      recipientIds, direction,
      kindLabel: msg.kind === "user" ? "Perintah" : msg.kind === "employee" ? (recipientIds.length ? "Handoff/Balasan" : "Balasan") : "Sistem",
      body: msg.body, status: task?.status ?? null, taskCode: task?.employeeTaskCode ?? null, createdAt: msg.createdAt,
    });
  }
  for (const b of detail.blockers ?? []) {
    const task = taskById.get(b.groupTaskId);
    if (!task || (task.employeeId !== memberId && task.handoffFromEmployeeId !== memberId)) continue;
    push({
      key: `blocker:${b.groupTaskId}`, sourceType: "blocker", sourceId: b.groupTaskId,
      sender: task.employeeId, senderName: nameOf(task.employeeId), recipientIds: [],
      direction: task.employeeId === memberId ? "keluar" : "masuk", kindLabel: b.resolvedAt ? "Kendala teratasi" : "Kendala",
      body: b.blocker, status: task.status, taskCode: task.employeeTaskCode, createdAt: b.createdAt,
    });
  }
  for (const a of detail.artifacts ?? []) {
    const task = a.groupTaskId ? taskById.get(a.groupTaskId) : undefined;
    const byMember = a.createdBy === member.employeeName || a.createdBy === shortMemberName(member);
    if (!byMember && task?.employeeId !== memberId) continue;
    push({
      key: `artifact:${a.id}`, sourceType: "artifact", sourceId: a.id,
      sender: byMember ? memberId : "system", senderName: byMember ? shortMemberName(member) : a.createdBy,
      recipientIds: task ? [task.employeeId] : [], direction: byMember ? "keluar" : "masuk",
      kindLabel: `Artefak ${a.kind}`, body: `${a.name}\n${a.content}`.slice(0, 2000),
      status: task?.status ?? null, taskCode: task?.employeeTaskCode ?? null, createdAt: a.createdAt,
    });
  }
  return [...entries.values()].sort((x, y) => x.createdAt - y.createdAt);
}

export function filterMemberInbox(entries: readonly MemberInboxEntry[], filter: MemberInboxFilter): MemberInboxEntry[] {
  const q = fold(filter.query ?? "").trim();
  return entries.filter((e) =>
    (!filter.sender || filter.sender === "all" || e.sender === filter.sender) &&
    (!filter.direction || filter.direction === "all" || e.direction === filter.direction) &&
    (!q || fold(`${e.senderName} ${e.kindLabel} ${e.body}`).includes(q)));
}
