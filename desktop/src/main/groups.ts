import { createHash, randomUUID } from "node:crypto";
import {
  groupStatusFromTask,
  groupTaskFingerprint,
  groupTaskTitle,
  GROUP_WORK_BUDGET,
  isGroupLoopPhrase,
  MAX_GROUP_HANDOFF_DEPTH,
  parseGroupHandoffs,
  parseGroupMentions,
  parseGroupPriority,
  parseGroupWorkflowSignal,
  summarizeGroup,
  type ChatGroup,
  type GroupDetail,
  type GroupMember,
  type GroupMessage,
  type GroupTask,
  type GroupArtifact,
  type GroupBlocker,
  type GroupTaskStatus,
  type GroupWorkItem,
} from "../shared/groups";
import type { EmployeeView, Task } from "../shared/employee/types";
import type { TaskDetail } from "../shared/employee/views";
import { CommandError } from "./commandError";
import type { Repo } from "./repo";

// Grup Chat Fase 1.5 — persistent gotong-royong timeline. Tagged members and validated employee
// handoffs get ordinary employee tasks through TaskService; this service links them back to cards.

type Row = Record<string, unknown>;
const S = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const N = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export interface GroupStaff {
  employees: { list(): EmployeeView[] };
  tasks: {
    assignOnce(input: { employee: unknown; prompt: unknown; title?: unknown; by?: null; idempotencyKey?: string | null }): { task: Task; replayed: boolean };
    get(code: unknown): Task;
    detail(code: unknown): TaskDetail;
    cancel(code: unknown): Task;
  };
}

export class GroupService {
  constructor(
    private readonly repo: Repo,
    private readonly staff: GroupStaff,
    private readonly emit: (type: string, payload: unknown) => void = () => undefined,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.ensureHandoffColumns();
  }

  /** Fase 1 stores already at schema v11 gain the additive handoff columns in place. */
  private ensureHandoffColumns(): void {
    try {
      const cols = new Set((this.db.prepare("PRAGMA table_info(chat_group_tasks)").all() as Row[]).map((r) => String(r.name)));
      if (!cols.size) return;
      const add: [string, string][] = [
        ["parent_group_task_id", "TEXT"],
        ["root_group_task_id", "TEXT"],
        ["handoff_depth", "INTEGER NOT NULL DEFAULT 0"],
        ["handoff_from_employee_id", "TEXT"],
        ["handoff_from_name", "TEXT"],
        ["handoff_key", "TEXT"],
        ["priority", "TEXT NOT NULL DEFAULT 'normal'"],
        ["blocker", "TEXT"],
        ["follow_up_owner", "TEXT"],
      ];
      for (const [name, type] of add) {
        if (!cols.has(name)) this.db.exec(`ALTER TABLE chat_group_tasks ADD COLUMN ${name} ${type}`);
      }
      this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS chat_group_tasks_handoff_key ON chat_group_tasks(handoff_key) WHERE handoff_key IS NOT NULL");
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_tasks_parent ON chat_group_tasks(parent_group_task_id)");
      this.db.exec("UPDATE chat_group_tasks SET root_group_task_id=id WHERE root_group_task_id IS NULL");
      const gcols = new Set((this.db.prepare("PRAGMA table_info(chat_groups)").all() as Row[]).map((r) => String(r.name)));
      if (gcols.size && !gcols.has("frozen_at")) this.db.exec("ALTER TABLE chat_groups ADD COLUMN frozen_at INTEGER");
      for (const [name, type] of [["work_item_id","TEXT"],["dedup_key","TEXT"],["blocker_resolved_at","INTEGER"],["blocker_evidence","TEXT"]] as [string,string][])
        if (!cols.has(name)) this.db.exec(`ALTER TABLE chat_group_tasks ADD COLUMN ${name} ${type}`);
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_work_items(
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'planned',
        criteria_json TEXT NOT NULL DEFAULT '[]', source_message_id TEXT UNIQUE,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, rev INTEGER NOT NULL)`);
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_artifacts(
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, work_item_id TEXT, group_task_id TEXT,
        name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'report', content TEXT NOT NULL,
        created_by TEXT NOT NULL, created_at INTEGER NOT NULL)`);
    } catch {
      /* table appears after migration; a fresh service is constructed on the migrated store */
    }
  }

  private get db() {
    return this.repo.db;
  }

  private mapGroup(r: Row): ChatGroup {
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description ?? ""),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      rev: Number(r.rev),
      frozenAt: N(r.frozen_at),
      memberCount: Number(r.member_count ?? 0),
      activeTasks: Number(r.active_tasks ?? 0),
      lastMessage: S(r.last_message),
      lastMessageAt: N(r.last_message_at),
    };
  }

  private groupRow(id: string): Row | null {
    return (this.db.prepare(`
      SELECT g.*,
        (SELECT COUNT(*) FROM chat_group_members m WHERE m.group_id=g.id) member_count,
        (SELECT COUNT(*) FROM chat_group_tasks t WHERE t.group_id=g.id AND t.status IN ('claim','working','blocked','review')) active_tasks,
        (SELECT body FROM chat_group_messages msg WHERE msg.group_id=g.id ORDER BY msg.created_at DESC, msg.rowid DESC LIMIT 1) last_message,
        (SELECT created_at FROM chat_group_messages msg WHERE msg.group_id=g.id ORDER BY msg.created_at DESC, msg.rowid DESC LIMIT 1) last_message_at
      FROM chat_groups g WHERE g.id=?`).get(id) as Row | undefined) ?? null;
  }

  private mustGroup(id: string): ChatGroup {
    const r = this.groupRow(id);
    if (!r) throw new CommandError("Grup tidak ditemukan", "not_found");
    return this.mapGroup(r);
  }

  list(): ChatGroup[] {
    this.syncAll();
    const ids = this.db.prepare("SELECT id FROM chat_groups ORDER BY updated_at DESC, created_at DESC").all() as Row[];
    return ids.map((r) => this.mustGroup(String(r.id)));
  }

  create(input: { name: unknown; description?: unknown; employeeIds?: unknown }): GroupDetail {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 120) throw new CommandError("Nama grup wajib diisi (maksimal 120 karakter)", "validation");
    const description = typeof input.description === "string" ? input.description.trim().slice(0, 1000) : "";
    const employeeIds = Array.isArray(input.employeeIds) ? [...new Set(input.employeeIds.map(String))] : [];
    const employees = this.validEmployees(employeeIds);
    const now = this.now();
    const id = `grp_${randomUUID()}`;
    this.repo.tx(() => {
      this.db.prepare("INSERT INTO chat_groups(id,name,description,created_at,updated_at,rev) VALUES(?,?,?,?,?,?)")
        .run(id, name, description, now, now, this.repo.nextRev());
      for (const e of employees) this.insertMember(id, e, now);
      this.insertMessage(id, "system", null, "Sistem", `Grup "${name}" dibuat dengan ${employees.length} anggota. Tag anggota dengan @nama untuk memberi tugas.`, null, null, now);
    });
    this.changed(id);
    return this.detail(id);
  }

  addMembers(groupId: string, employeeIds: unknown): GroupDetail {
    this.mustGroup(groupId);
    const ids = Array.isArray(employeeIds) ? [...new Set(employeeIds.map(String))] : [];
    const employees = this.validEmployees(ids);
    const now = this.now();
    this.repo.tx(() => {
      for (const e of employees) this.insertMember(groupId, e, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  detail(groupId: string): GroupDetail {
    this.syncGroup(groupId);
    const group = this.mustGroup(groupId);
    const members = this.members(groupId);
    const tasks = this.tasks(groupId);
    return { group, members, messages: this.messages(groupId), tasks, workItems: this.workItems(groupId), artifacts: this.artifacts(groupId), blockers: this.blockers(groupId), summary: summarizeGroup(members, tasks) };
  }

  send(groupId: string, text: unknown, clientRequestId?: unknown): GroupDetail {
    const group = this.mustGroup(groupId);
    const body = typeof text === "string" ? text.trim() : "";
    if (!body || body.length > 32000) throw new CommandError("Pesan wajib diisi (maksimal 32.000 karakter)", "validation");
    const requestId = typeof clientRequestId === "string" && clientRequestId ? clientRequestId.slice(0, 100) : null;
    if (requestId) {
      const prior = this.db.prepare("SELECT group_id FROM chat_group_messages WHERE client_request_id=?").get(requestId) as Row | undefined;
      if (prior) return this.detail(String(prior.group_id));
    }
    const members = this.members(groupId);
    const tagged = group.frozenAt ? [] : parseGroupMentions(body, members);
    const now = this.now();
    const messageId = `gmsg_${randomUUID()}`;
    let workItemId: string | null = null;
    this.repo.tx(() => {
      this.insertMessage(groupId, "user", null, "Redy", body, null, requestId, now, messageId);
      if (group.frozenAt) {
        this.insertMessage(groupId, "system", null, "Sistem", "Grup dibekukan — pesan tercatat sebagai pengumuman, tidak ada tugas baru yang dibuat. Resume grup untuk memberi tugas lagi.", null, null, now);
      } else if (tagged.length) {
        workItemId = `gwork_${randomUUID()}`;
        this.db.prepare(`INSERT INTO chat_group_work_items(id,group_id,title,goal,priority,status,criteria_json,source_message_id,created_at,updated_at,rev)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(workItemId, groupId, groupTaskTitle(body), body.slice(0, 2000), parseGroupPriority(body), "running",
          JSON.stringify(["patch", "test", "review", "field"]), messageId, now, now, this.repo.nextRev());
      }
      this.touch(groupId, now);
    });

    for (const member of tagged) {
      this.createGroupTask({
        groupId,
        messageId,
        member,
        members,
        instruction: body,
        requestedBy: "Redy",
        parent: null,
        workItemId,
      });
    }
    this.changed(groupId);
    return this.detail(groupId);
  }

  private groupPrompt(input: {
    groupName: string;
    member: GroupMember;
    members: GroupMember[];
    instruction: string;
    requestedBy: string;
    depth: number;
    workItemId?: string | null;
  }): string {
    const roster = input.members
      .map((m) => `- ${m.employeeName} (@${m.employeeHandle})${m.role || m.description ? ` — ${m.role || m.description}` : ""}`)
      .join("\n");
    return [
      `[Grup Chat Muse4AI: ${input.groupName}]`,
      `Kamu adalah ${input.member.employeeName} (@${input.member.employeeHandle})${input.member.role || input.member.description ? `, peran: ${input.member.role || input.member.description}` : ""}.`,
      `${input.requestedBy} menugaskan kamu lewat grup gotong royong. Anggota grup:`,
      roster,
      "",
      ...(input.workItemId ? ["Paket konteks pekerjaan:", this.workContext(input.workItemId), ""] : []),
      "Instruksi:",
      input.instruction,
      "",
      "Aturan workflow perusahaan profesional:",
      "- Prioritaskan masalah terpenting/inti dulu. Hal tidak penting atau tidak relevan ditunda/dihindari sampai masalah inti selesai dan terverifikasi.",
      "- Bekerja sesuai bidang/role-mu. Jangan mengambil alih bidang anggota lain tanpa handoff; jangan diam dan jangan mengarang bila ada kendala.",
      "- Juno adalah mandor: merencanakan, membagi, mengoordinasikan, mengintegrasikan, dan memverifikasi — bukan menyelesaikan semua kendala sendirian. Setiap anggota menyelesaikan bagiannya dan saling membantu lewat handoff/review.",
      "- Bila terhambat, tulis baris `BLOCKED: kendala spesifik; dampak; bukti; bantuan yang dibutuhkan`, lalu handoff ke anggota yang tepat bila perlu.",
      "- Bila hasil perlu diperiksa sebelum selesai, tulis `MENUNGGU REVIEW: hal yang harus diverifikasi` dan handoff ke reviewer yang tepat.",
      "- Definisi selesai: masalah inti tertuntaskan, ada bukti/test, reviewer memeriksa bila relevan, dan risiko sisa dicatat. Balasan chat saja belum berarti selesai.",
      "",
      "Cara kerja di grup:",
      "- Kerjakan sesuai peranmu dan sebutkan CLAIM singkat di awal balasan bila relevan.",
      "- Selesaikan dengan DONE dan bukti ringkas (file, test, screenshot, atau hasil nyata). Jangan mengklaim selesai tanpa bukti.",
      "- Balasanmu tampil sebagai pesanmu di timeline grup untuk Redy dan anggota lain.",
      input.depth < MAX_GROUP_HANDOFF_DEPTH
        ? "- Hanya bila pekerjaan memang perlu dilanjutkan anggota lain, tambahkan baris terstruktur persis `@handle: tugas` (satu baris per handoff, handle harus anggota grup di atas). Sistem akan membuat kartu tugas turunan. Jangan memakai @all untuk menugaskan (hanya Redy yang memakai @all), jangan menugaskan diri sendiri, dan jangan membuat handoff yang tidak perlu."
        : "- Batas rantai handoff grup sudah tercapai: selesaikan bagianmu dan laporkan ke grup, jangan membuat handoff baru.",
    ].join("\n");
  }

  private createGroupTask(input: {
    groupId: string;
    messageId: string;
    member: GroupMember;
    members: GroupMember[];
    instruction: string;
    requestedBy: string;
    parent: { id: string; rootId: string; depth: number; fromEmployeeId: string; fromName: string } | null;
    handoffKey?: string;
    workItemId?: string | null;
  }): string {
    const workItemId = input.workItemId ?? (input.parent
      ? S((this.db.prepare("SELECT work_item_id FROM chat_group_tasks WHERE id=?").get(input.parent.id) as Row | undefined)?.work_item_id)
      : null);
    // Dedup + semantic loop + budget: same target+purpose in 24h, loop phrases, or >budget tasks
    // per work item never spawn another employee task; the prevention is recorded in timeline.
    const dedupKey = createHash("sha256").update(groupTaskFingerprint(input.member.employeeId, input.instruction)).digest("hex");
    const since = this.now() - 24 * 60 * 60 * 1000;
    const duplicate = this.db.prepare(
      "SELECT id FROM chat_group_tasks WHERE group_id=? AND dedup_key=? AND created_at>=? AND status NOT IN ('failed','cancelled') LIMIT 1",
    ).get(input.groupId, dedupKey, since) as Row | undefined;
    const workCount = workItemId
      ? Number((this.db.prepare("SELECT COUNT(*) c FROM chat_group_tasks WHERE work_item_id=?").get(workItemId) as Row).c)
      : 0;
    const preventReason = duplicate
      ? "tugas duplikat dicegah (target dan tujuan sama dalam 24 jam)"
      : workItemId && workCount >= GROUP_WORK_BUDGET
        ? `anggaran tugas pekerjaan tercapai (${GROUP_WORK_BUDGET}); perlu keputusan Redy/Juno untuk lanjut`
        : input.parent && isGroupLoopPhrase(input.instruction)
          ? "loop semantik dicegah (meminta kontrak/bukti yang sama berulang)"
          : null;
    if (preventReason) {
      const at = this.now();
      this.repo.tx(() => {
        this.insertMessage(input.groupId, "system", input.member.employeeId, input.member.employeeName,
          `Duplikat/loop dicegah — ${preventReason}: ${groupTaskTitle(input.instruction)}`, input.parent?.id ?? null,
          `dedup:${dedupKey}:${Math.floor(at / 60000)}`, at);
        this.touch(input.groupId, at);
      });
      return duplicate ? String(duplicate.id) : (input.parent?.id ?? "");
    }
    const groupTaskId = `gtask_${randomUUID()}`;
    const title = groupTaskTitle(input.instruction);
    const depth = input.parent ? input.parent.depth + 1 : 0;
    const rootId = input.parent?.rootId ?? groupTaskId;
    const prompt = this.groupPrompt({
      groupName: this.mustGroup(input.groupId).name,
      member: input.member,
      members: input.members,
      instruction: input.instruction,
      requestedBy: input.requestedBy,
      depth,
      workItemId,
    });
    try {
      const { task } = this.staff.tasks.assignOnce({
        employee: input.member.employeeId,
        prompt,
        title,
        by: null,
        idempotencyKey: input.handoffKey ? `group-handoff:${input.handoffKey}` : `group:${input.messageId}:${input.member.employeeId}`,
      });
      const at = this.now();
      this.repo.tx(() => {
        this.db.prepare(`INSERT INTO chat_group_tasks
          (id,group_id,message_id,employee_id,employee_name,employee_handle,employee_task_seq,employee_task_code,title,prompt,status,result_text,error,created_at,updated_at,rev,parent_group_task_id,root_group_task_id,handoff_depth,handoff_from_employee_id,handoff_from_name,handoff_key,priority,blocker,follow_up_owner,work_item_id,dedup_key)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(groupTaskId, input.groupId, input.messageId, input.member.employeeId, input.member.employeeName, input.member.employeeHandle,
            task.seq, task.code, title, input.instruction, groupStatusFromTask(task.state), null, task.error, at, at, this.repo.nextRev(),
            input.parent?.id ?? null, rootId, depth, input.parent?.fromEmployeeId ?? null, input.parent?.fromName ?? null, input.handoffKey ?? null, parseGroupPriority(input.instruction), null, input.member.employeeName, workItemId, dedupKey);
        this.insertMessage(input.groupId, "system", input.member.employeeId, input.member.employeeName,
          input.parent
            ? `HANDOFF ${depth}/${MAX_GROUP_HANDOFF_DEPTH} — ${input.parent.fromName} → ${input.member.employeeName} mengambil tugas ${task.code}: ${title}`
            : `CLAIM — ${input.member.employeeName} mengambil tugas ${task.code}: ${title}`,
          groupTaskId, input.handoffKey ? `handoff-claim:${input.handoffKey}` : null, at);
        this.touch(input.groupId, at);
      });
      this.syncTaskSeq(task.seq);
    } catch (e) {
      const at = this.now();
      const error = e instanceof Error ? e.message : "Tugas gagal dibuat";
      this.repo.tx(() => {
        this.db.prepare(`INSERT INTO chat_group_tasks
          (id,group_id,message_id,employee_id,employee_name,employee_handle,employee_task_seq,employee_task_code,title,prompt,status,result_text,error,created_at,updated_at,rev,parent_group_task_id,root_group_task_id,handoff_depth,handoff_from_employee_id,handoff_from_name,handoff_key,priority,blocker,follow_up_owner,work_item_id,dedup_key)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(groupTaskId, input.groupId, input.messageId, input.member.employeeId, input.member.employeeName, input.member.employeeHandle,
            null, null, title, input.instruction, "failed", null, error, at, at, this.repo.nextRev(),
            input.parent?.id ?? null, rootId, depth, input.parent?.fromEmployeeId ?? null, input.parent?.fromName ?? null, input.handoffKey ?? null, parseGroupPriority(input.instruction), null, input.member.employeeName, workItemId, dedupKey);
        this.insertMessage(input.groupId, "task", input.member.employeeId, input.member.employeeName,
          `Gagal — tugas untuk ${input.member.employeeName} tidak bisa dibuat: ${error}`, groupTaskId,
          input.handoffKey ? `handoff-failed:${input.handoffKey}` : null, at);
        this.touch(input.groupId, at);
      });
    }
    return groupTaskId;
  }

  /**
   * Employee replies may hand work to another member with `@handle: tugas` lines.
   * Validation, depth cap, and handoff_key uniqueness make replay/restart safe.
   */
  private processHandoffs(parentRow: Row, resultText: string): void {
    const groupId = String(parentRow.group_id);
    const parentId = String(parentRow.id);
    const depth = Number(parentRow.handoff_depth ?? 0);
    const members = this.members(groupId);
    const parsed = parseGroupHandoffs(resultText, members, String(parentRow.employee_id));
    if (!parsed.accepted.length && !parsed.rejected.length) return;
    if (this.mustGroup(groupId).frozenAt) {
      const at = this.now();
      this.repo.tx(() => {
        this.insertMessage(groupId, "system", String(parentRow.employee_id), String(parentRow.employee_name),
          "Grup dibekukan — handoff baru dicegah, tidak ada tugas turunan yang lahir.", parentId, `frozen-handoff:${parentId}`, at);
        this.touch(groupId, at);
      });
      return;
    }
    const now = this.now();

    for (const rejected of parsed.rejected) {
      const reason = rejected.reason === "not_member"
        ? `@${rejected.handle} bukan anggota grup`
        : rejected.reason === "self"
          ? "employee tidak boleh menugaskan diri sendiri"
          : "@all hanya pengumuman dan tidak membuat tugas";
      this.repo.tx(() => {
        this.insertMessage(groupId, "system", String(parentRow.employee_id), String(parentRow.employee_name),
          `Handoff ditolak — ${reason}: ${rejected.task}`, parentId,
          `handoff-rejected:${parentId}:${rejected.handle}:${createHash("sha256").update(rejected.task).digest("hex").slice(0, 16)}`, now);
        this.touch(groupId, now);
      });
    }

    if (!parsed.accepted.length) return;
    if (depth >= MAX_GROUP_HANDOFF_DEPTH) {
      this.repo.tx(() => {
        this.insertMessage(groupId, "system", String(parentRow.employee_id), String(parentRow.employee_name),
          `Handoff berhenti — batas rantai ${MAX_GROUP_HANDOFF_DEPTH} sudah tercapai. Laporkan hasil ke Redy/Juno untuk keputusan berikutnya.`,
          parentId, `handoff-limit:${parentId}`, now);
        this.touch(groupId, now);
      });
      return;
    }

    const messageRow = this.db.prepare(
      "SELECT id FROM chat_group_messages WHERE group_task_id=? AND kind='employee' ORDER BY created_at DESC, rowid DESC LIMIT 1",
    ).get(parentId) as Row | undefined;
    const messageId = messageRow ? String(messageRow.id) : String(parentRow.message_id);
    for (const handoff of parsed.accepted) {
      const handoffKey = createHash("sha256")
        .update(`${parentId}\n${handoff.member.employeeId}\n${handoff.task.toLowerCase().replace(/\s+/g, " ")}`)
        .digest("hex");
      const existing = this.db.prepare("SELECT id FROM chat_group_tasks WHERE handoff_key=?").get(handoffKey) as Row | undefined;
      if (existing) continue;
      this.createGroupTask({
        groupId,
        messageId,
        member: handoff.member,
        members,
        instruction: handoff.task,
        requestedBy: String(parentRow.employee_name),
        parent: {
          id: parentId,
          rootId: String(parentRow.root_group_task_id ?? parentId),
          depth,
          fromEmployeeId: String(parentRow.employee_id),
          fromName: String(parentRow.employee_name),
        },
        handoffKey,
      });
    }
  }


  /** F2 Bekukan Grup: cancel every active group task, block new handoffs/tasks until resume. */
  freeze(groupId: string): GroupDetail {
    const group = this.mustGroup(groupId);
    if (group.frozenAt) return this.detail(groupId);
    const now = this.now();
    const active = this.db.prepare(
      "SELECT id, employee_task_code FROM chat_group_tasks WHERE group_id=? AND status IN ('claim','working','blocked','review')",
    ).all(groupId) as Row[];
    for (const r of active) {
      const code = S(r.employee_task_code);
      if (code) { try { this.staff.tasks.cancel(code); } catch { /* already terminal */ } }
    }
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_groups SET frozen_at=? WHERE id=?").run(now, groupId);
      this.db.prepare("UPDATE chat_group_tasks SET status='cancelled', updated_at=?, rev=? WHERE group_id=? AND status IN ('claim','working','blocked','review')")
        .run(now, this.repo.nextRev(), groupId);
      this.db.prepare("UPDATE chat_group_work_items SET status='frozen', updated_at=?, rev=? WHERE group_id=? AND status NOT IN ('done','failed')")
        .run(now, this.repo.nextRev(), groupId);
      this.insertMessage(groupId, "system", null, "Sistem",
        `Grup dibekukan oleh Redy — ${active.length} tugas aktif dihentikan. Tidak ada tugas/handoff baru selama beku.`, null, null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  resume(groupId: string): GroupDetail {
    this.mustGroup(groupId);
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_groups SET frozen_at=NULL WHERE id=?").run(groupId);
      this.db.prepare("UPDATE chat_group_work_items SET status='running', updated_at=?, rev=? WHERE group_id=? AND status='frozen'")
        .run(now, this.repo.nextRev(), groupId);
      this.insertMessage(groupId, "system", null, "Sistem", "Grup dilanjutkan (resume) — tugas baru diterima lagi; tugas lama yang dibatalkan tidak dihidupkan.", null, null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /** F4 artefak/patch attachment persisten (teks: patch/diff/log/laporan/tautan). */
  addArtifact(groupId: string, input: { name?: unknown; kind?: unknown; content?: unknown; workItemId?: unknown; groupTaskId?: unknown; createdBy?: unknown }): GroupDetail {
    this.mustGroup(groupId);
    const name = typeof input.name === "string" ? input.name.trim().slice(0, 200) : "";
    const content = typeof input.content === "string" ? input.content : "";
    if (!name || !content || content.length > 200_000) throw new CommandError("Artefak wajib punya nama dan isi (maksimal 200.000 karakter)", "validation");
    if (/(cookie|authorization|api[_-]?key|password|token)\s*[:=]/i.test(content.slice(0, 2000))) {
      throw new CommandError("Artefak ditolak: terdeteksi pola secret di awal isi", "validation");
    }
    const kind = typeof input.kind === "string" && input.kind ? input.kind.slice(0, 40) : "report";
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare(`INSERT INTO chat_group_artifacts(id,group_id,work_item_id,group_task_id,name,kind,content,created_by,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(`gart_${randomUUID()}`, groupId, S(input.workItemId as string), S(input.groupTaskId as string),
        name, kind, content, typeof input.createdBy === "string" ? input.createdBy.slice(0, 100) : "Redy", now);
      this.insertMessage(groupId, "system", null, "Sistem", `Artefak terhubung — [${kind}] ${name}`, S(input.groupTaskId as string), null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /** F7 kendala selesai hanya dengan bukti. */
  resolveBlocker(groupTaskId: string, evidence: unknown): GroupDetail {
    const row = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!row) throw new CommandError("Tugas grup tidak ditemukan", "not_found");
    const text = typeof evidence === "string" ? evidence.trim() : "";
    if (!text) throw new CommandError("Bukti penyelesaian kendala wajib diisi", "validation");
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_group_tasks SET blocker_resolved_at=?, blocker_evidence=?, status=CASE WHEN status='blocked' THEN 'review' ELSE status END, updated_at=?, rev=? WHERE id=?")
        .run(now, text.slice(0, 2000), now, this.repo.nextRev(), groupTaskId);
      this.insertMessage(String(row.group_id), "system", null, "Sistem", `Kendala teratasi dengan bukti — ${text.slice(0, 300)}`, groupTaskId, null, now);
      this.touch(String(row.group_id), now);
    });
    this.changed(String(row.group_id));
    return this.detail(String(row.group_id));
  }

  /** F9 gerbang bukti: pekerjaan Selesai hanya bila semua kriteria punya artefak sejenis. */
  completeWorkItem(workItemId: string): GroupDetail {
    const row = this.db.prepare("SELECT * FROM chat_group_work_items WHERE id=?").get(workItemId) as Row | undefined;
    if (!row) throw new CommandError("Pekerjaan tidak ditemukan", "not_found");
    const criteria = JSON.parse(String(row.criteria_json || "[]")) as string[];
    const kinds = new Set((this.db.prepare("SELECT DISTINCT kind FROM chat_group_artifacts WHERE work_item_id=?").all(workItemId) as Row[]).map((r) => String(r.kind)));
    const missing = criteria.filter((c) => !kinds.has(c));
    if (missing.length) throw new CommandError(`Pekerjaan belum bisa Selesai — bukti wajib belum terhubung: ${missing.join(", ")}`, "validation");
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_group_work_items SET status='done', updated_at=?, rev=? WHERE id=?").run(now, this.repo.nextRev(), workItemId);
      this.insertMessage(String(row.group_id), "system", null, "Sistem", `Pekerjaan SELESAI — ${String(row.title)} (semua bukti wajib terhubung)`, null, null, now);
      this.touch(String(row.group_id), now);
    });
    this.changed(String(row.group_id));
    return this.detail(String(row.group_id));
  }

  private workItems(groupId: string): GroupWorkItem[] {
    const rows = this.db.prepare("SELECT * FROM chat_group_work_items WHERE group_id=? ORDER BY created_at DESC LIMIT 50").all(groupId) as Row[];
    return rows.map((r) => {
      const counts = this.db.prepare(
        "SELECT COUNT(*) total, SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) done FROM chat_group_tasks WHERE work_item_id=?",
      ).get(String(r.id)) as Row;
      const kinds = (this.db.prepare("SELECT DISTINCT kind FROM chat_group_artifacts WHERE work_item_id=?").all(String(r.id)) as Row[]).map((x) => String(x.kind));
      const blocked = Number((this.db.prepare(
        "SELECT COUNT(*) c FROM chat_group_tasks WHERE work_item_id=? AND status='blocked' AND blocker_resolved_at IS NULL",
      ).get(String(r.id)) as Row).c);
      const stored = String(r.status);
      return {
        id: String(r.id), groupId, title: String(r.title), goal: String(r.goal ?? ""),
        priority: (S(r.priority) as GroupWorkItem["priority"]) ?? "normal",
        status: (stored === "done" || stored === "frozen" || stored === "failed" ? stored : blocked ? "blocked" : "running") as GroupWorkItem["status"],
        criteria: JSON.parse(String(r.criteria_json || "[]")) as string[],
        evidenceKinds: kinds,
        taskCount: Number(counts.total ?? 0), doneTasks: Number(counts.done ?? 0),
        createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
      };
    });
  }

  private artifacts(groupId: string): GroupArtifact[] {
    const rows = this.db.prepare("SELECT * FROM chat_group_artifacts WHERE group_id=? ORDER BY created_at DESC LIMIT 100").all(groupId) as Row[];
    return rows.map((r) => ({
      id: String(r.id), groupId, workItemId: S(r.work_item_id), groupTaskId: S(r.group_task_id),
      name: String(r.name), kind: String(r.kind), content: String(r.content).slice(0, 4000),
      createdBy: String(r.created_by), createdAt: Number(r.created_at),
    }));
  }

  private blockers(groupId: string): GroupBlocker[] {
    const rows = this.db.prepare(
      "SELECT * FROM chat_group_tasks WHERE group_id=? AND blocker IS NOT NULL ORDER BY created_at DESC LIMIT 100",
    ).all(groupId) as Row[];
    return rows.map((r) => ({
      groupTaskId: String(r.id), workItemId: S(r.work_item_id), employeeName: String(r.employee_name),
      blocker: String(r.blocker), followUpOwner: S(r.follow_up_owner),
      createdAt: Number(r.created_at), resolvedAt: N(r.blocker_resolved_at), evidence: S(r.blocker_evidence),
    }));
  }

  /** F5 paket konteks handoff terstruktur dari kartu pekerjaan. */
  private workContext(workItemId: string): string {
    const w = this.db.prepare("SELECT * FROM chat_group_work_items WHERE id=?").get(workItemId) as Row | undefined;
    if (!w) return "- (pekerjaan tidak ditemukan)";
    const arts = this.db.prepare("SELECT kind, name FROM chat_group_artifacts WHERE work_item_id=? ORDER BY created_at").all(workItemId) as Row[];
    const blockers = this.db.prepare(
      "SELECT blocker, follow_up_owner FROM chat_group_tasks WHERE work_item_id=? AND blocker IS NOT NULL AND blocker_resolved_at IS NULL",
    ).all(workItemId) as Row[];
    return [
      `- Pekerjaan: ${String(w.title)}`,
      `- Tujuan: ${String(w.goal).slice(0, 500)}`,
      `- Kriteria bukti selesai: ${(JSON.parse(String(w.criteria_json || "[]")) as string[]).join(", ") || "-"}`,
      `- Bukti sudah terhubung: ${arts.length ? arts.map((a) => `[${String(a.kind)}] ${String(a.name)}`).join("; ") : "belum ada"}`,
      `- Kendala aktif: ${blockers.length ? blockers.map((b) => `${String(b.blocker)} (tindak lanjut: ${S(b.follow_up_owner) ?? "-"})`).join("; ") : "tidak ada"}`,
      "- Kontrak/keputusan yang sudah ada di paket ini berlaku; jangan meminta kontrak/link yang sama berulang.",
    ].join("\n");
  }

  /** F4: patch fence / ARTEFAK line in an employee reply becomes a persistent artifact. */
  private storeReplyArtifacts(row: Row, resultText: string, now: number): void {
    const groupId = String(row.group_id);
    const workItemId = S(row.work_item_id);
    const existing = this.db.prepare("SELECT id FROM chat_group_artifacts WHERE group_task_id=? LIMIT 1").get(String(row.id)) as Row | undefined;
    if (existing) return;
    const patch = /```(?:patch|diff)\n([\s\S]*?)```/.exec(resultText);
    const declared = /^\s*ARTEFAK:\s*([a-z]+)\s*:\s*(.+?)\s*$/im.exec(resultText);
    const kind = patch ? "patch" : declared ? declared[1].toLowerCase() : "report";
    const name = patch ? `Patch dari ${String(row.employee_name)}` : declared ? declared[2].slice(0, 200) : `Laporan ${String(row.employee_name)} ${S(row.employee_task_code) ?? ""}`.trim();
    const content = (patch ? patch[1] : resultText).slice(0, 200_000);
    this.db.prepare(`INSERT INTO chat_group_artifacts(id,group_id,work_item_id,group_task_id,name,kind,content,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(`gart_${randomUUID()}`, groupId, workItemId, String(row.id), name, kind, content, String(row.employee_name), now);
  }

  cancelTask(groupTaskId: string): GroupDetail {
    const row = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!row) throw new CommandError("Tugas grup tidak ditemukan", "not_found");
    const code = S(row.employee_task_code);
    if (code) this.staff.tasks.cancel(code);
    this.syncGroup(String(row.group_id));
    this.changed(String(row.group_id));
    return this.detail(String(row.group_id));
  }

  /** Called from the main event stream whenever an employee task changes. */
  syncTaskSeq(seq: number): void {
    const row = this.db.prepare("SELECT id, group_id FROM chat_group_tasks WHERE employee_task_seq=?").get(seq) as Row | undefined;
    if (!row) return;
    if (this.syncGroupTask(String(row.id))) this.changed(String(row.group_id));
  }

  syncAll(): void {
    const rows = this.db.prepare("SELECT id FROM chat_group_tasks WHERE employee_task_seq IS NOT NULL AND status IN ('claim','working','blocked','review','done')").all() as Row[];
    for (const r of rows) this.syncGroupTask(String(r.id));
  }

  private syncGroup(groupId: string): void {
    const rows = this.db.prepare("SELECT id FROM chat_group_tasks WHERE group_id=? AND employee_task_seq IS NOT NULL").all(groupId) as Row[];
    for (const r of rows) this.syncGroupTask(String(r.id));
  }

  private syncGroupTask(groupTaskId: string): boolean {
    const row = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!row || !row.employee_task_code) return false;
    let task: Task;
    try {
      task = this.staff.tasks.get(String(row.employee_task_code));
    } catch {
      return false;
    }
    let status = groupStatusFromTask(task.state);
    let resultText = S(row.result_text);
    if (status === "done" && !resultText) {
      try {
        const detail = this.staff.tasks.detail(task.code);
        const answered = [...detail.turns].reverse().find((t) => t.answer?.text);
        resultText = answered?.answer?.text ?? "Tugas selesai tanpa teks balasan.";
      } catch {
        resultText = "Tugas selesai. Buka detail tugas employee untuk melihat hasil.";
      }
    }
    const signal = resultText ? parseGroupWorkflowSignal(resultText) : { status: null, blocker: null };
    if (status === "done" && signal.status) status = signal.status;
    const blocker = signal.blocker;
    let followUpOwner = S(row.follow_up_owner) ?? String(row.employee_name);
    if (signal.status && resultText) {
      const handoffs = parseGroupHandoffs(resultText, this.members(String(row.group_id)), String(row.employee_id));
      followUpOwner = handoffs.accepted[0]?.member.employeeName ?? String(row.employee_name);
    }
    const changed = status !== row.status || resultText !== S(row.result_text) || task.error !== S(row.error)
      || blocker !== S(row.blocker) || followUpOwner !== S(row.follow_up_owner);
    if (!changed) {
      if ((status === "done" || status === "blocked" || status === "review") && resultText) this.processHandoffs(row, resultText);
      return false;
    }
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_group_tasks SET status=?, result_text=?, error=?, blocker=?, follow_up_owner=?, updated_at=?, rev=? WHERE id=?")
        .run(status, resultText, task.error, blocker, followUpOwner, now, this.repo.nextRev(), groupTaskId);
      if (status === "done" || status === "blocked" || status === "review") {
        this.insertMessage(String(row.group_id), "employee", String(row.employee_id), String(row.employee_name),
          `${status === "done" ? "DONE" : status === "blocked" ? "TERHAMBAT" : "MENUNGGU REVIEW"} — ${task.code}\n\n${resultText ?? ""}`, groupTaskId, null, now);
      } else if (status === "failed" || status === "cancelled") {
        this.insertMessage(String(row.group_id), "task", String(row.employee_id), String(row.employee_name),
          `${status === "failed" ? "Gagal" : "Dibatalkan"} — ${task.code}${task.error ? `: ${task.error}` : ""}`,
          groupTaskId, null, now);
      }
      if ((status === "done" || status === "blocked" || status === "review") && resultText) {
        this.storeReplyArtifacts(row, resultText, now);
      }
      this.touch(String(row.group_id), now);
    });
    if ((status === "done" || status === "blocked" || status === "review") && resultText) this.processHandoffs(row, resultText);
    return true;
  }

  private validEmployees(ids: string[]): EmployeeView[] {
    const all = new Map(this.staff.employees.list().map((e) => [e.id, e]));
    const out: EmployeeView[] = [];
    for (const id of ids) {
      const e = all.get(id);
      if (!e) throw new CommandError("Employee tidak ditemukan", "not_found");
      out.push(e);
    }
    return out;
  }

  private insertMember(groupId: string, e: EmployeeView, now: number): void {
    this.db.prepare("INSERT OR IGNORE INTO chat_group_members(group_id,employee_id,role,joined_at) VALUES(?,?,?,?)")
      .run(groupId, e.id, e.description ?? "", now);
  }

  private insertMessage(
    groupId: string,
    kind: GroupMessage["kind"],
    senderEmployeeId: string | null,
    senderName: string,
    body: string,
    groupTaskId: string | null,
    clientRequestId: string | null,
    now: number,
    id = `gmsg_${randomUUID()}`,
  ): void {
    this.db.prepare(`INSERT OR IGNORE INTO chat_group_messages
      (id,group_id,kind,sender_employee_id,sender_name,body,group_task_id,client_request_id,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(id, groupId, kind, senderEmployeeId, senderName, body, groupTaskId, clientRequestId, now);
  }

  private touch(groupId: string, now: number): void {
    this.db.prepare("UPDATE chat_groups SET updated_at=?, rev=? WHERE id=?").run(now, this.repo.nextRev(), groupId);
  }

  private changed(groupId: string): void {
    this.emit("group", { id: groupId });
  }

  private members(groupId: string): GroupMember[] {
    const rows = this.db.prepare(`
      SELECT m.group_id, m.employee_id, m.role, m.joined_at,
        COALESCE(e.name, m.employee_id) employee_name,
        COALESCE(e.handle, '') employee_handle,
        COALESCE(e.description, '') description,
        COALESCE(e.avatar, 0) avatar
      FROM chat_group_members m LEFT JOIN employees e ON e.id=m.employee_id
      WHERE m.group_id=? ORDER BY m.joined_at, m.rowid`).all(groupId) as Row[];
    return rows.map((r) => ({
      groupId: String(r.group_id),
      employeeId: String(r.employee_id),
      employeeName: String(r.employee_name),
      employeeHandle: String(r.employee_handle),
      description: String(r.description ?? ""),
      avatar: Number(r.avatar ?? 0),
      role: String(r.role ?? ""),
      joinedAt: Number(r.joined_at),
    }));
  }

  private messages(groupId: string): GroupMessage[] {
    const rows = this.db.prepare("SELECT * FROM chat_group_messages WHERE group_id=? ORDER BY created_at, rowid LIMIT 1000").all(groupId) as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      groupId: String(r.group_id),
      kind: r.kind as GroupMessage["kind"],
      senderEmployeeId: S(r.sender_employee_id),
      senderName: String(r.sender_name),
      body: String(r.body),
      groupTaskId: S(r.group_task_id),
      createdAt: Number(r.created_at),
    }));
  }

  private tasks(groupId: string): GroupTask[] {
    const rows = this.db.prepare("SELECT * FROM chat_group_tasks WHERE group_id=? ORDER BY created_at DESC, rowid DESC LIMIT 200").all(groupId) as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      groupId: String(r.group_id),
      messageId: String(r.message_id),
      employeeId: String(r.employee_id),
      employeeName: String(r.employee_name),
      employeeHandle: String(r.employee_handle),
      employeeTaskSeq: N(r.employee_task_seq),
      employeeTaskCode: S(r.employee_task_code),
      title: String(r.title),
      prompt: String(r.prompt),
      status: r.status as GroupTaskStatus,
      priority: (S(r.priority) as GroupTask["priority"]) ?? "normal",
      blocker: S(r.blocker),
      followUpOwner: S(r.follow_up_owner),
      resultText: S(r.result_text),
      error: S(r.error),
      parentGroupTaskId: S(r.parent_group_task_id),
      rootGroupTaskId: S(r.root_group_task_id) ?? String(r.id),
      handoffDepth: Number(r.handoff_depth ?? 0),
      workItemId: S(r.work_item_id),
      handoffFromEmployeeId: S(r.handoff_from_employee_id),
      handoffFromName: S(r.handoff_from_name),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      rev: Number(r.rev),
    }));
  }
}
