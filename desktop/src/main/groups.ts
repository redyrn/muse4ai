import { createHash, randomUUID } from "node:crypto";
import {
  formatTestItemTag,
  groupStatusFromTask,
  groupTaskFingerprint,
  groupTaskTitle,
  GROUP_ACTIVE_CAP,
  GROUP_WORK_BUDGET,
  isGroupLoopPhrase,
  MAX_GROUP_HANDOFF_DEPTH,
  parseGroupDecisionSignals,
  parseGroupHandoffs,
  parseGroupMentions,
  parseGroupPriority,
  parseGroupWorkflowSignal,
  summarizeGroup,
  TEST_ITEM_LABEL,
  TEST_SANDBOX_EMPLOYEE_ID,
  type ChatGroup,
  type GroupDetail,
  type GroupMember,
  type GroupMessage,
  type GroupTask,
  type GroupArtifact,
  type GroupBlocker,
  type GroupDecision,
  type GroupSteer,
  type GroupTaskStatus,
  type GroupWorkItem,
} from "../shared/groups";
import {
  isSwarmMode, parseDeclaredSubagents, parseSubagentEvidence, parseSwarmCommand, SWARM_MODES, swarmHeadInstruction,
  validateSwarmQuota, type SwarmMode, type SwarmRun, type SwarmState, type SwarmSubagent,
} from "../shared/swarm";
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
    reply(code: unknown, message: unknown): Task;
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
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_swarm_runs(
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, work_item_id TEXT, mode TEXT NOT NULL DEFAULT 'aman',
        goal TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'running',
        per_employee_quota INTEGER NOT NULL DEFAULT 3, total_quota INTEGER NOT NULL DEFAULT 15,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, frozen_at INTEGER)`);
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_swarm_subagents(
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, group_id TEXT NOT NULL,
        owner_employee_id TEXT NOT NULL, owner_name TEXT NOT NULL, name TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT '', allowed_files TEXT NOT NULL DEFAULT '',
        required_evidence TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'direncanakan',
        borrowed_from_employee_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_swarm_subagents_run ON chat_group_swarm_subagents(run_id)");
      const scols = new Set((this.db.prepare("PRAGMA table_info(chat_group_swarm_subagents)").all() as Row[]).map((r) => String(r.name)));
      if (scols.size && !scols.has("evidence")) this.db.exec("ALTER TABLE chat_group_swarm_subagents ADD COLUMN evidence TEXT NOT NULL DEFAULT ''");
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_artifacts(
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, work_item_id TEXT, group_task_id TEXT,
        name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'report', content TEXT NOT NULL,
        created_by TEXT NOT NULL, created_at INTEGER NOT NULL)`);
      // Multica Fase 1 (v13, also ensured here for stores opened before migration ran):
      // work-item owner, decision inbox, steer queue, per-turn result tracking.
      const wcols = new Set((this.db.prepare("PRAGMA table_info(chat_group_work_items)").all() as Row[]).map((r) => String(r.name)));
      if (wcols.size && !wcols.has("owner_employee_id")) this.db.exec("ALTER TABLE chat_group_work_items ADD COLUMN owner_employee_id TEXT");
      if (!cols.has("last_result_turn")) this.db.exec("ALTER TABLE chat_group_tasks ADD COLUMN last_result_turn INTEGER");
      // beta.14: arsip antrean lama — tugas terarsip hilang dari kartu/ringkasan, timeline tetap utuh.
      if (!cols.has("archived_at")) this.db.exec("ALTER TABLE chat_group_tasks ADD COLUMN archived_at INTEGER");
      this.db.exec("DROP INDEX IF EXISTS chat_group_messages_task_result");
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_messages_task ON chat_group_messages(group_task_id, kind)");
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_decisions(
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, work_item_id TEXT, group_task_id TEXT,
        kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open', critical INTEGER NOT NULL DEFAULT 0,
        priority TEXT NOT NULL DEFAULT 'normal', dedup_key TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, resolved_at INTEGER, evidence TEXT)`);
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_decisions_group ON chat_group_decisions(group_id, status, created_at)");
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_decisions_work ON chat_group_decisions(work_item_id, status)");
      this.db.exec(`CREATE TABLE IF NOT EXISTS chat_group_steers(
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, work_item_id TEXT, group_task_id TEXT NOT NULL,
        text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
        client_request_id TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, delivered_at INTEGER, error TEXT)`);
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_steers_task ON chat_group_steers(group_task_id, status, created_at)");
      this.db.exec("CREATE INDEX IF NOT EXISTS chat_group_steers_group ON chat_group_steers(group_id, created_at)");
      // Item uji sekali pakai: penanda internal is_test (bukan hanya label teks) agar terisolasi penuh.
      if (!cols.has("is_test")) this.db.exec("ALTER TABLE chat_group_tasks ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0");
      const dcols = new Set((this.db.prepare("PRAGMA table_info(chat_group_decisions)").all() as Row[]).map((r) => String(r.name)));
      if (dcols.size && !dcols.has("is_test")) this.db.exec("ALTER TABLE chat_group_decisions ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0");
      const stcols = new Set((this.db.prepare("PRAGMA table_info(chat_group_steers)").all() as Row[]).map((r) => String(r.name)));
      if (stcols.size && !stcols.has("is_test")) this.db.exec("ALTER TABLE chat_group_steers ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0");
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
        (SELECT COUNT(*) FROM chat_group_tasks t WHERE t.group_id=g.id AND t.status IN ('claim','working','blocked','review') AND t.archived_at IS NULL) active_tasks,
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
    this.backfillDecisions(groupId);
    const group = this.mustGroup(groupId);
    const members = this.members(groupId);
    const tasks = this.tasks(groupId);
    return { group, members, messages: this.messages(groupId), tasks, workItems: this.workItems(groupId), decisions: this.decisions(groupId), steers: this.steers(groupId), artifacts: this.artifacts(groupId), blockers: this.blockers(groupId), summary: summarizeGroup(members, tasks), swarm: this.swarmState(groupId) };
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
    const swarmCmd = group.frozenAt ? null : parseSwarmCommand(body);
    if (swarmCmd) return this.swarm(groupId, swarmCmd.goal, swarmCmd.mode, true, requestId ?? undefined);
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
      "SELECT id FROM chat_group_tasks WHERE group_id=? AND dedup_key=? AND created_at>=? AND archived_at IS NULL AND status NOT IN ('failed','cancelled') LIMIT 1",
    ).get(input.groupId, dedupKey, since) as Row | undefined;
    const workCount = workItemId
      ? Number((this.db.prepare("SELECT COUNT(*) c FROM chat_group_tasks WHERE work_item_id=?").get(workItemId) as Row).c)
      : 0;
    // beta.14: pesan langsung Redy (parent null) tidak dikunci dedup/anggaran —
    // review/keputusan penting selalu bisa masuk. Handoff employee dibatasi
    // dedup, anggaran pekerjaan, loop semantik, dan cap tugas aktif per grup.
    const activeCount = Number((this.db.prepare(
      "SELECT COUNT(*) c FROM chat_group_tasks WHERE group_id=? AND archived_at IS NULL AND status IN ('claim','working','blocked','review')",
    ).get(input.groupId) as Row).c);
    const redyDecision = !input.parent && /\b(review|keputusan|vonis|persetujuan|approval)\b/i.test(input.instruction);
    const preventReason = redyDecision
      ? null
      : duplicate
        ? "tugas duplikat dicegah (target dan tujuan sama dalam 24 jam)"
        : input.parent && activeCount >= GROUP_ACTIVE_CAP
          ? `batas tugas aktif grup tercapai (${GROUP_ACTIVE_CAP}); bersihkan antrean lama atau tunggu tugas selesai`
          : input.parent && workItemId && workCount >= GROUP_WORK_BUDGET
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
    this.mustGroup(groupId);
    // beta.14: Bekukan selalu membersihkan antrean aktif, walau grup sudah beku
    // (tugas lama bisa hidup lagi lewat sinkronisasi sebelum perbaikan ini).
    const now = this.now();
    const active = this.db.prepare(
      "SELECT id, employee_task_code FROM chat_group_tasks WHERE group_id=? AND archived_at IS NULL AND COALESCE(is_test,0)=0 AND status IN ('claim','working','blocked','review')",
    ).all(groupId) as Row[];
    for (const r of active) {
      const code = S(r.employee_task_code);
      if (code) { try { this.staff.tasks.cancel(code); } catch { /* already terminal */ } }
    }
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_groups SET frozen_at=? WHERE id=?").run(now, groupId);
      this.db.prepare("UPDATE chat_group_tasks SET status='cancelled', updated_at=?, rev=? WHERE group_id=? AND archived_at IS NULL AND COALESCE(is_test,0)=0 AND status IN ('claim','working','blocked','review')")
        .run(now, this.repo.nextRev(), groupId);
      this.db.prepare("UPDATE chat_group_work_items SET status='frozen', updated_at=?, rev=? WHERE group_id=? AND status NOT IN ('done','failed')")
        .run(now, this.repo.nextRev(), groupId);
      try {
        this.db.prepare("UPDATE chat_group_swarm_runs SET status='frozen', frozen_at=?, updated_at=? WHERE group_id=? AND status='running'").run(now, now, groupId);
        this.db.prepare("UPDATE chat_group_swarm_subagents SET status='dibekukan', updated_at=? WHERE group_id=? AND status IN ('direncanakan','menunggu_runtime','berjalan','terhambat','menunggu_pemeriksaan')").run(now, groupId);
      } catch { /* swarm tables appear with ensureHandoffColumns */ }
      this.db.prepare("UPDATE chat_group_steers SET status='failed', error='Grup dibekukan sebelum koreksi terkirim' WHERE group_id=? AND status IN ('queued','sending')")
        .run(groupId);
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
      // beta.14: Resume tidak menghidupkan pekerjaan/tugas lama yang dibekukan;
      // pekerjaan frozen tetap frozen, pesan baru membuat pekerjaan baru.
      // Resume grup TIDAK menghidupkan run/sub-agen SWARM lama yang dibekukan:
      // kepala sudah dibatalkan, run tetap frozen; SWARM baru membuat run baru.
      this.insertMessage(groupId, "system", null, "Sistem", "Grup dilanjutkan (resume) — tugas baru diterima lagi; tugas lama yang dibatalkan tidak dihidupkan.", null, null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /**
   * beta.14 Bersihkan antrean lama: batalkan semua tugas aktif grup ini lalu
   * arsipkan tugas batal/gagal dan duplikat selesai (simpan yang terbaru per
   * sidik jari). Timeline, artefak, keputusan, dan pekerjaan tidak dihapus.
   */
  cleanupQueue(groupId: string): GroupDetail {
    this.mustGroup(groupId);
    const now = this.now();
    const active = this.db.prepare(
      "SELECT id, employee_task_code FROM chat_group_tasks WHERE group_id=? AND archived_at IS NULL AND COALESCE(is_test,0)=0 AND status IN ('claim','working','blocked','review')",
    ).all(groupId) as Row[];
    for (const r of active) {
      const code = S(r.employee_task_code);
      if (code) { try { this.staff.tasks.cancel(code); } catch { /* already terminal */ } }
    }
    let archived = 0;
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_group_tasks SET status='cancelled', updated_at=?, rev=? WHERE group_id=? AND archived_at IS NULL AND COALESCE(is_test,0)=0 AND status IN ('claim','working','blocked','review')")
        .run(now, this.repo.nextRev(), groupId);
      this.db.prepare("UPDATE chat_group_steers SET status='failed', error='Antrean grup dibersihkan sebelum koreksi terkirim' WHERE group_id=? AND COALESCE(is_test,0)=0 AND status IN ('queued','sending')")
        .run(groupId);
      // Arsipkan semua batal/gagal + duplikat selesai (sisakan terbaru per dedup_key).
      const res = this.db.prepare(`UPDATE chat_group_tasks SET archived_at=?, updated_at=?, rev=?
        WHERE group_id=? AND archived_at IS NULL AND COALESCE(is_test,0)=0 AND (
          status IN ('cancelled','failed')
          OR (status='done' AND dedup_key IS NOT NULL AND id NOT IN (
            SELECT id FROM chat_group_tasks t2 WHERE t2.group_id=chat_group_tasks.group_id
              AND t2.dedup_key=chat_group_tasks.dedup_key AND t2.status='done' AND t2.archived_at IS NULL
            ORDER BY t2.created_at DESC, t2.rowid DESC LIMIT 1))
        )`).run(now, now, this.repo.nextRev(), groupId);
      archived = Number(res.changes ?? 0);
      this.insertMessage(groupId, "system", null, "Sistem",
        `Antrean grup dibersihkan oleh Redy — ${active.length} tugas aktif dibatalkan, ${archived} tugas lama diarsipkan. Timeline dan bukti tetap tersimpan.`,
        null, null, now);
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
    // Artefak hanya boleh menargetkan pekerjaan/tugas di grup yang sama.
    const workItemId = typeof input.workItemId === "string" && input.workItemId ? input.workItemId : null;
    const groupTaskId = typeof input.groupTaskId === "string" && input.groupTaskId ? input.groupTaskId : null;
    if (workItemId && !this.db.prepare("SELECT id FROM chat_group_work_items WHERE id=? AND group_id=?").get(workItemId, groupId)) {
      throw new CommandError("Pekerjaan artefak bukan milik grup ini", "validation");
    }
    if (groupTaskId && !this.db.prepare("SELECT id FROM chat_group_tasks WHERE id=? AND group_id=?").get(groupTaskId, groupId)) {
      throw new CommandError("Tugas artefak bukan milik grup ini", "validation");
    }
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare(`INSERT INTO chat_group_artifacts(id,group_id,work_item_id,group_task_id,name,kind,content,created_by,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(`gart_${randomUUID()}`, groupId, workItemId, groupTaskId,
        name, kind, content, typeof input.createdBy === "string" ? input.createdBy.slice(0, 100) : "Redy", now);
      this.insertMessage(groupId, "system", null, "Sistem", `Artefak terhubung — [${kind}] ${name}`, groupTaskId, null, now);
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
      this.db.prepare("UPDATE chat_group_decisions SET status='resolved', resolved_at=?, evidence=? WHERE group_task_id=? AND status='open' AND kind IN ('blocked','critical')")
        .run(now, text.slice(0, 2000), groupTaskId);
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
    const openDecisions = Number((this.db.prepare(
      "SELECT COUNT(*) c FROM chat_group_decisions WHERE work_item_id=? AND status='open'",
    ).get(workItemId) as Row).c);
    if (openDecisions) throw new CommandError(`Pekerjaan belum bisa Selesai — masih ada ${openDecisions} keputusan open di inbox keputusan`, "validation");
    const now = this.now();
    const blockingTasks = this.repo.tx(() => {
      const pendingCount = Number((this.db.prepare(
        "SELECT COUNT(*) c FROM chat_group_tasks WHERE work_item_id=? AND archived_at IS NULL AND status IN ('claim','working','blocked','review')",
      ).get(workItemId) as Row).c);
      if (pendingCount > 0) return pendingCount;
      this.db.prepare("UPDATE chat_group_work_items SET status='done', updated_at=?, rev=? WHERE id=?").run(now, this.repo.nextRev(), workItemId);
      this.insertMessage(String(row.group_id), "system", null, "Sistem", `Pekerjaan SELESAI — ${String(row.title)} (semua bukti wajib terhubung)`, null, null, now);
      this.touch(String(row.group_id), now);
      return 0;
    });
    if (blockingTasks > 0) {
      throw new CommandError(
        `Pekerjaan belum bisa Selesai — masih ada ${blockingTasks} tugas aktif/blocked/review (status tetap berjalan)`,
        "validation",
      );
    }
    this.changed(String(row.group_id));
    return this.detail(String(row.group_id));
  }

  /** Multica Fase 1: pemilik pekerjaan, hanya anggota grup yang sama (atau kosong). */
  setWorkItemOwner(workItemId: string, ownerEmployeeId: unknown): GroupDetail {
    const row = this.db.prepare("SELECT * FROM chat_group_work_items WHERE id=?").get(workItemId) as Row | undefined;
    if (!row) throw new CommandError("Pekerjaan tidak ditemukan", "not_found");
    const groupId = String(row.group_id);
    const ownerId = typeof ownerEmployeeId === "string" && ownerEmployeeId ? ownerEmployeeId : null;
    let ownerName: string | null = null;
    if (ownerId) {
      const member = this.members(groupId).find((m) => m.employeeId === ownerId);
      if (!member) throw new CommandError("Pemilik pekerjaan harus anggota grup ini", "validation");
      ownerName = member.employeeName;
    }
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_group_work_items SET owner_employee_id=?, updated_at=?, rev=? WHERE id=?")
        .run(ownerId, now, this.repo.nextRev(), workItemId);
      this.insertMessage(groupId, "system", null, "Sistem",
        ownerId ? `Pemilik pekerjaan — ${String(row.title)}: ${ownerName}` : `Pemilik pekerjaan dikosongkan — ${String(row.title)}`,
        null, null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /**
   * Multica Fase 1: selesaikan satu keputusan inbox dengan bukti/resolusi.
   * Tidak menyelesaikan pekerjaan dan tidak meng-steer tugas secara otomatis.
   */
  resolveDecision(decisionId: string, evidence: unknown): GroupDetail {
    const row = this.db.prepare("SELECT * FROM chat_group_decisions WHERE id=?").get(decisionId) as Row | undefined;
    if (!row) throw new CommandError("Keputusan tidak ditemukan", "not_found");
    const groupId = String(row.group_id);
    if (String(row.status) === "resolved") return this.detail(groupId);
    const text = typeof evidence === "string" ? evidence.trim() : "";
    if (!text || text.length > 2000) throw new CommandError("Resolusi keputusan wajib diisi (maksimal 2.000 karakter)", "validation");
    const now = this.now();
    this.repo.tx(() => {
      const updated = this.db.prepare("UPDATE chat_group_decisions SET status='resolved', resolved_at=?, evidence=? WHERE id=? AND status='open'")
        .run(now, text, decisionId);
      if (updated.changes === 0) return;
      const groupTaskId = S(row.group_task_id);
      if (groupTaskId && (String(row.kind) === "blocked" || String(row.kind) === "critical")) {
        this.db.prepare(`UPDATE chat_group_tasks SET blocker_resolved_at=COALESCE(blocker_resolved_at, ?),
          blocker_evidence=COALESCE(blocker_evidence, ?),
          status=CASE WHEN status='blocked' THEN 'review' ELSE status END, updated_at=?, rev=? WHERE id=?`)
          .run(now, text, now, this.repo.nextRev(), groupTaskId);
      }
      this.insertMessage(groupId, "system", null, "Sistem",
        `Keputusan teratasi — ${String(row.title)}: ${text.slice(0, 300)}`, groupTaskId, null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /**
   * Multica Fase 1 steer: koreksi terikat tugas asal, tanpa tugas duplikat.
   * claim/working mengantre FIFO persisten dan terkirim tepat sekali sebagai
   * follow-up employee task yang sama setelah giliran berjalan selesai;
   * blocked/review terkirim langsung; done/failed/cancelled/grup beku ditolak.
   * clientRequestId stabil membuat retry idempoten.
   */
  steerTask(input: { groupTaskId?: unknown; workItemId?: unknown; text?: unknown; clientRequestId?: unknown }): GroupDetail {
    const groupTaskId = typeof input.groupTaskId === "string" ? input.groupTaskId : "";
    const text = typeof input.text === "string" ? input.text.trim() : "";
    const clientRequestId = typeof input.clientRequestId === "string" ? input.clientRequestId.slice(0, 100) : "";
    if (!groupTaskId) throw new CommandError("Tugas grup wajib dipilih untuk koreksi", "validation");
    if (!text || text.length > 30_000) throw new CommandError("Isi koreksi wajib diisi (maksimal 30.000 karakter)", "validation");
    if (clientRequestId.length < 8) throw new CommandError("clientRequestId koreksi wajib stabil untuk retry idempoten", "validation");

    const prior = this.db.prepare("SELECT * FROM chat_group_steers WHERE client_request_id=?").get(clientRequestId) as Row | undefined;
    if (prior) {
      if (String(prior.group_task_id) !== groupTaskId || String(prior.text) !== text) {
        throw new CommandError("clientRequestId ini sudah dipakai untuk koreksi lain", "idempotency_conflict");
      }
      if (String(prior.status) !== "failed") return this.detail(String(prior.group_id));
      // Retry koreksi yang gagal terkirim: baris yang sama dicoba lagi di bawah.
    }

    this.syncGroupTask(groupTaskId);
    const row = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!row) throw new CommandError("Tugas grup tidak ditemukan", "not_found");
    const groupId = String(row.group_id);
    const group = this.mustGroup(groupId);
    if (group.frozenAt) throw new CommandError("Grup dibekukan — koreksi tugas ditolak sampai grup dilanjutkan", "validation");
    const status = String(row.status);
    if (status === "done" || status === "failed" || status === "cancelled") {
      throw new CommandError("Koreksi ditolak: tugas sudah selesai/gagal/dibatalkan", "validation");
    }
    const workItemId = S(row.work_item_id);
    if (typeof input.workItemId === "string" && input.workItemId && input.workItemId !== workItemId) {
      throw new CommandError("Koreksi harus menargetkan pekerjaan tugas asal", "validation");
    }
    const isTest = Number(row.is_test ?? 0) === 1;
    if (!isTest && !S(row.employee_task_code)) throw new CommandError("Tugas employee asal tidak ditemukan untuk koreksi", "not_found");

    const now = this.now();
    const steerId = prior ? String(prior.id) : `gsteer_${randomUUID()}`;
    this.repo.tx(() => {
      if (prior) {
        this.db.prepare("UPDATE chat_group_steers SET status='queued', error=NULL WHERE id=?").run(steerId);
      } else {
        this.db.prepare(`INSERT INTO chat_group_steers(id,group_id,work_item_id,group_task_id,text,status,client_request_id,created_at,delivered_at,error,is_test)
          VALUES(?,?,?,?,?,'queued',?,?,NULL,NULL,?)`).run(steerId, groupId, workItemId, groupTaskId, text, clientRequestId, now, isTest ? 1 : 0);
      }
      if (status === "claim" || status === "working") {
        const queued = Number((this.db.prepare(
          "SELECT COUNT(*) c FROM chat_group_steers WHERE group_task_id=? AND status IN ('queued','sending')",
        ).get(groupTaskId) as Row).c);
        this.insertMessage(groupId, "system", String(row.employee_id), String(row.employee_name),
          isTest
            ? `[UJI] Koreksi item uji terantre FIFO (${queued}) — terisolasi penuh, tidak dikirim ke tugas asli: ${text.slice(0, 300)}`
            : `Koreksi tugas terantre FIFO (${queued}) untuk ${String(row.employee_name)} ${S(row.employee_task_code) ?? ""} — terkirim tepat sekali ke tugas yang sama setelah giliran berjalan selesai: ${text.slice(0, 300)}`,
          groupTaskId, `steer-queued:${steerId}`, now);
      }
      this.touch(groupId, now);
    });

    if (status === "blocked" || status === "review") {
      const steer = this.db.prepare("SELECT * FROM chat_group_steers WHERE id=?").get(steerId) as Row;
      this.deliverSteer(steer, true);
    }
    this.changed(groupId);
    return this.detail(groupId);
  }

  private decisions(groupId: string): GroupDecision[] {
    const rows = this.db.prepare(
      "SELECT * FROM chat_group_decisions WHERE group_id=? ORDER BY CASE WHEN status='open' THEN 0 ELSE 1 END, created_at DESC, rowid DESC LIMIT 200",
    ).all(groupId) as Row[];
    return rows.map((r) => ({
      id: String(r.id), groupId, workItemId: S(r.work_item_id), groupTaskId: S(r.group_task_id),
      kind: String(r.kind) as GroupDecision["kind"], title: String(r.title), detail: String(r.detail),
      status: String(r.status) === "resolved" ? "resolved" : "open",
      critical: Number(r.critical ?? 0) === 1,
      priority: (S(r.priority) as GroupDecision["priority"]) ?? "normal",
      createdAt: Number(r.created_at), resolvedAt: N(r.resolved_at), evidence: S(r.evidence),
      isTest: Number(r.is_test ?? 0) === 1,
    }));
  }

  private steers(groupId: string): GroupSteer[] {
    const rows = this.db.prepare(
      "SELECT * FROM chat_group_steers WHERE group_id=? ORDER BY created_at DESC, rowid DESC LIMIT 200",
    ).all(groupId) as Row[];
    return rows.map((r) => ({
      id: String(r.id), groupId, workItemId: S(r.work_item_id), groupTaskId: String(r.group_task_id),
      text: String(r.text),
      status: (String(r.status) === "sent" ? "sent" : String(r.status) === "failed" ? "failed" : "queued") as GroupSteer["status"],
      clientRequestId: String(r.client_request_id),
      createdAt: Number(r.created_at), deliveredAt: N(r.delivered_at), error: S(r.error),
    }));
  }

  /** Persist decision signals from one employee reply; dedup_key makes resync/restart idempotent. */
  private recordDecisions(row: Row, resultText: string, now: number): void {
    const priority = (S(row.priority) as GroupDecision["priority"]) ?? "normal";
    const titles: Record<GroupDecision["kind"], string> = {
      blocked: "Keputusan terhambat",
      review: "Menunggu review",
      approval: "Menunggu persetujuan",
      critical: "Keputusan kritis",
    };
    for (const signal of parseGroupDecisionSignals(resultText, priority)) {
      const normalized = signal.detail.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
      const turnScope = S(row.employee_task_code) || String(row.id);
      const dedupKey = createHash("sha256").update(`${turnScope}\n${signal.kind}\n${normalized}`).digest("hex");
      this.db.prepare(`INSERT OR IGNORE INTO chat_group_decisions
        (id,group_id,work_item_id,group_task_id,kind,title,detail,status,critical,priority,dedup_key,created_at,resolved_at,evidence)
        VALUES(?,?,?,?,?,?,?,'open',?,?,?,?,NULL,NULL)`)
        .run(`gdec_${randomUUID()}`, String(row.group_id), S(row.work_item_id), String(row.id), signal.kind,
          `${titles[signal.kind]} — ${String(row.employee_name)}`, signal.detail,
          signal.critical ? 1 : 0, priority, dedupKey, now);
    }
  }

  private backfilledDecisionGroups = new Set<string>();
  /** One scan per service instance so pre-v13 replies enter the inbox; retries if empty/transient. */
  private backfillDecisions(groupId: string): void {
    if (this.backfilledDecisionGroups.has(groupId)) return;
    try {
      const rows = this.db.prepare(
        "SELECT * FROM chat_group_tasks WHERE group_id=? AND result_text IS NOT NULL ORDER BY created_at DESC LIMIT 200",
      ).all(groupId) as Row[];
      const now = this.now();
      this.repo.tx(() => {
        for (const row of rows) this.recordDecisions(row, String(row.result_text), Number(row.updated_at ?? now));
      });
      this.backfilledDecisionGroups.add(groupId);
    } catch (err) {
      console.warn("[groups] backfillDecisions retry pending:", err instanceof Error ? err.message : String(err));
    }
  }

  private steerPrompt(steer: Row, taskRow: Row): string {
    return [
      `[Koreksi tugas Grup Chat — steer ${String(steer.id)}]`,
      `Redy mengoreksi tugas asalmu ${S(taskRow.employee_task_code) ?? ""} (${String(taskRow.title)}). Ini follow-up pada tugas dan percakapan yang sama, bukan tugas baru.`,
      "",
      String(steer.text),
      "",
      "Lanjutkan dari konteks percakapan ini dengan koreksi di atas. Tetap bekerja sesuai role, sebutkan CLAIM singkat bila relevan, dan selesaikan dengan DONE + bukti ringkas, atau BLOCKED:/MENUNGGU REVIEW: bila terhambat. Handoff hanya lewat baris `@handle: tugas` ke anggota grup lain bila memang perlu.",
    ].join("\n");
  }

  /**
   * Deliver one steer as a follow-up turn of the same employee task, exactly once:
   * the steer id rides in the turn text, so a crash after the reply persisted is
   * detected on retry instead of sending the correction a second time.
   */
  private deliverSteer(steer: Row, throwOnError = false): boolean {
    const steerId = String(steer.id);
    const groupTaskId = String(steer.group_task_id);
    const taskRow = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!taskRow) return false;
    const groupId = String(taskRow.group_id);
    const now = this.now();
    // Item uji sekali pakai: terisolasi penuh, tidak pernah memanggil staff.tasks.reply().
    if (Number(taskRow.is_test ?? 0) === 1) {
      this.repo.tx(() => {
        this.db.prepare("UPDATE chat_group_steers SET status='sent', delivered_at=?, error=NULL WHERE id=?").run(now, steerId);
        this.db.prepare("UPDATE chat_group_tasks SET status='claim', error=NULL, updated_at=?, rev=? WHERE id=?")
          .run(now, this.repo.nextRev(), groupTaskId);
        this.insertMessage(groupId, "system", String(taskRow.employee_id), String(taskRow.employee_name),
          `[UJI] Koreksi tercatat pada item uji ${String(taskRow.title)} — terisolasi, tidak menyentuh tugas asli: ${String(steer.text).slice(0, 300)}`,
          groupTaskId, `steer-sent:${steerId}`, now);
        this.touch(groupId, now);
      });
      return true;
    }
    if (!S(taskRow.employee_task_code)) return false;
    const code = String(taskRow.employee_task_code);
    try {
      let alreadySent = false;
      try {
        const detail = this.staff.tasks.detail(code);
        alreadySent = detail.turns.some((t) => t.message.includes(`steer ${steerId}`));
      } catch { /* detail unavailable: fall through to reply, which validates state */ }
      if (!alreadySent) this.staff.tasks.reply(code, this.steerPrompt(steer, taskRow));
    } catch (e) {
      const error = e instanceof Error ? e.message : "Koreksi gagal terkirim";
      this.repo.tx(() => {
        this.db.prepare("UPDATE chat_group_steers SET status='failed', error=? WHERE id=?").run(error.slice(0, 500), steerId);
        this.insertMessage(groupId, "system", String(taskRow.employee_id), String(taskRow.employee_name),
          `Koreksi tugas gagal terkirim untuk ${String(taskRow.employee_name)} ${code}: ${error.slice(0, 300)}`,
          groupTaskId, `steer-failed:${steerId}:${now}`, now);
        this.touch(groupId, now);
      });
      if (throwOnError) throw e instanceof CommandError ? e : new CommandError(error, "validation");
      return false;
    }
    this.repo.tx(() => {
      this.db.prepare("UPDATE chat_group_steers SET status='sent', delivered_at=?, error=NULL WHERE id=?").run(now, steerId);
      this.db.prepare("UPDATE chat_group_tasks SET status='claim', error=NULL, follow_up_owner=?, updated_at=?, rev=? WHERE id=?")
        .run(String(taskRow.employee_name), now, this.repo.nextRev(), groupTaskId);
      this.insertMessage(groupId, "system", String(taskRow.employee_id), String(taskRow.employee_name),
        `Koreksi tugas terkirim ke tugas asal ${String(taskRow.employee_name)} ${code} — follow-up percakapan yang sama, tanpa tugas duplikat: ${String(steer.text).slice(0, 300)}`,
        groupTaskId, `steer-sent:${steerId}`, now);
      this.touch(groupId, now);
    });
    return true;
  }

  /** After a turn ends, deliver the oldest queued steer for that task (FIFO, one per turn). */
  private deliverNextQueuedSteer(groupTaskId: string): boolean {
    const steer = this.db.prepare(
      "SELECT * FROM chat_group_steers WHERE group_task_id=? AND status='queued' ORDER BY created_at, rowid LIMIT 1",
    ).get(groupTaskId) as Row | undefined;
    if (!steer) return false;
    const taskRow = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!taskRow) return false;
    if (this.mustGroup(String(taskRow.group_id)).frozenAt) return false;
    return this.deliverSteer(steer);
  }

  private failQueuedSteers(groupTaskId: string, reason: string, now: number): void {
    this.db.prepare("UPDATE chat_group_steers SET status='failed', error=? WHERE group_task_id=? AND status IN ('queued','sending')")
      .run(reason, groupTaskId);
    void now;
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
      const ownerEmployeeId = S(r.owner_employee_id);
      const ownerName = ownerEmployeeId
        ? S((this.db.prepare("SELECT name FROM employees WHERE id=?").get(ownerEmployeeId) as Row | undefined)?.name)
        : null;
      const openDecisionCount = Number((this.db.prepare(
        "SELECT COUNT(*) c FROM chat_group_decisions WHERE work_item_id=? AND status='open'",
      ).get(String(r.id)) as Row).c);
      const stored = String(r.status);
      const activeTasks = Number(counts.total ?? 0) - Number(counts.done ?? 0);
      const resolvedStatus = (
        stored === "done" && activeTasks > 0
          ? "running"
          : stored === "done" || stored === "frozen" || stored === "failed"
            ? stored
            : blocked
              ? "blocked"
              : "running"
      ) as GroupWorkItem["status"];
      return {
        id: String(r.id), groupId, title: String(r.title), goal: String(r.goal ?? ""),
        priority: (S(r.priority) as GroupWorkItem["priority"]) ?? "normal",
        status: resolvedStatus,
        criteria: JSON.parse(String(r.criteria_json || "[]")) as string[],
        evidenceKinds: kinds,
        ownerEmployeeId, ownerName, openDecisionCount,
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
    const ownerName = S(w.owner_employee_id)
      ? S((this.db.prepare("SELECT name FROM employees WHERE id=?").get(String(w.owner_employee_id)) as Row | undefined)?.name)
      : null;
    const openDecisions = this.db.prepare(
      "SELECT kind, title, detail FROM chat_group_decisions WHERE work_item_id=? AND status='open' ORDER BY created_at",
    ).all(workItemId) as Row[];
    return [
      `- Pekerjaan: ${String(w.title)}`,
      `- Tujuan: ${String(w.goal).slice(0, 500)}`,
      `- Pemilik pekerjaan: ${ownerName ?? "belum ditetapkan"}`,
      `- Keputusan open: ${openDecisions.length ? openDecisions.map((d) => `[${String(d.kind)}] ${String(d.detail)}`).join("; ") : "tidak ada"}`,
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
    const patch = /```(?:patch|diff)\n([\s\S]*?)```/.exec(resultText);
    const declared = /^\s*ARTEFAK:\s*([a-z]+)\s*:\s*(.+?)\s*$/im.exec(resultText);
    const kind = patch ? "patch" : declared ? declared[1].toLowerCase() : "report";
    const name = patch ? `Patch dari ${String(row.employee_name)}` : declared ? declared[2].slice(0, 200) : `Laporan ${String(row.employee_name)} ${S(row.employee_task_code) ?? ""}`.trim();
    const content = (patch ? patch[1] : resultText).slice(0, 200_000);
    // A steered task reports again: dedup identical artifacts, keep each new turn's report.
    const existing = this.db.prepare("SELECT id FROM chat_group_artifacts WHERE group_task_id=? AND kind=? AND content=? LIMIT 1")
      .get(String(row.id), kind, content) as Row | undefined;
    if (existing) return;
    this.db.prepare(`INSERT INTO chat_group_artifacts(id,group_id,work_item_id,group_task_id,name,kind,content,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(`gart_${randomUUID()}`, groupId, workItemId, String(row.id), name, kind, content, String(row.employee_name), now);
  }

  /**
   * SWARM Tim Muse fondasi (beta.11): perintah Redy membuat work item + run SWARM +
   * slot sub-agen terdaftar per kepala swarm + satu tugas kepala untuk tiap employee.
   * Runtime sub-agen employee belum terbukti — slot berstatus direncanakan/menunggu_runtime,
   * tidak ada klaim paralel nyata. Dedup/anggaran/Bekukan memakai jalur grup existing.
   */
  swarm(groupId: string, text: unknown, modeInput: unknown, confirmLarge = false, clientRequestId?: unknown): GroupDetail {
    const group = this.mustGroup(groupId);
    const goal = typeof text === "string" ? text.trim() : "";
    if (!goal || goal.length > 32000) throw new CommandError("Tujuan SWARM wajib diisi (maksimal 32.000 karakter)", "validation");
    const mode: SwarmMode = isSwarmMode(modeInput) ? modeInput : "aman";
    const spec = SWARM_MODES[mode];
    if (spec.needsConfirm && confirmLarge !== true) {
      throw new CommandError("Mode SWARM Besar (8/employee, total 40) hanya dengan konfirmasi eksplisit Redy", "validation");
    }
    if (group.frozenAt) throw new CommandError("Grup dibekukan — Resume grup dulu sebelum memerintahkan SWARM", "validation");
    const members = this.members(groupId);
    if (!members.length) throw new CommandError("Grup belum punya anggota untuk menjadi kepala swarm", "validation");
    const requestId = typeof clientRequestId === "string" && clientRequestId ? clientRequestId.slice(0, 100) : null;
    if (requestId) {
      const prior = this.db.prepare("SELECT group_id FROM chat_group_messages WHERE client_request_id=?").get(requestId) as Row | undefined;
      if (prior) return this.detail(String(prior.group_id));
    }
    const quota = validateSwarmQuota(members.map(() => spec.perEmployee), mode);
    if (!quota.ok) throw new CommandError(quota.reason ?? "Kuota SWARM tidak valid", "validation");
    const now = this.now();
    const messageId = `gmsg_${randomUUID()}`;
    const workItemId = `gwork_${randomUUID()}`;
    const runId = `gswarm_${randomUUID()}`;
    this.repo.tx(() => {
      this.insertMessage(groupId, "user", null, "Redy", `SWARM ${mode}: ${goal}`, null, requestId, now, messageId);
      this.db.prepare(`INSERT INTO chat_group_work_items(id,group_id,title,goal,priority,status,criteria_json,source_message_id,created_at,updated_at,rev)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(workItemId, groupId, `SWARM ${spec.label}: ${groupTaskTitle(goal)}`, goal.slice(0, 2000),
        parseGroupPriority(goal), "running", JSON.stringify(["patch", "test", "review", "field"]), messageId, now, now, this.repo.nextRev());
      this.db.prepare(`INSERT INTO chat_group_swarm_runs(id,group_id,work_item_id,mode,goal,status,per_employee_quota,total_quota,created_at,updated_at,frozen_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,NULL)`).run(runId, groupId, workItemId, mode, goal.slice(0, 2000), "running", spec.perEmployee, spec.total, now, now);
      for (const member of members) {
        for (let i = 1; i <= spec.perEmployee; i += 1) {
          this.db.prepare(`INSERT INTO chat_group_swarm_subagents
            (id,run_id,group_id,owner_employee_id,owner_name,name,purpose,allowed_files,required_evidence,status,borrowed_from_employee_id,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(`gsub_${randomUUID()}`, runId, groupId, member.employeeId, member.employeeName,
            `${member.employeeName.split(" ")[0]}-S${i}`, "Menunggu pembagian kepala swarm (Otak Bersama: folder SWARM Vault Proyek Redy)",
            "", "", "direncanakan", null, now, now);
        }
      }
      this.insertMessage(groupId, "system", null, "Sistem",
        `SWARM Mode ${spec.label} dimulai — ${members.length} kepala swarm, kuota ${spec.perEmployee} sub-agen/employee, total maks ${spec.total}. ` +
        "Sub-agen terdaftar berstatus Direncanakan/Menunggu runtime: runtime paralel employee belum terbukti, tidak ada klaim paralel nyata. " +
        "Otak Bersama: folder SWARM di Vault Proyek Redy.", null, null, now);
      this.touch(groupId, now);
    });
    for (const member of members) {
      this.createGroupTask({
        groupId, messageId, member, members,
        instruction: swarmHeadInstruction({ goal, mode, headName: member.employeeName }),
        requestedBy: "Redy (SWARM)", parent: null, workItemId,
      });
    }
    this.changed(groupId);
    return this.detail(groupId);
  }

  /** Bekukan SWARM: hentikan semua kepala + sub-agen (perluasan Bekukan Grup). */
  swarmFreeze(groupId: string): GroupDetail {
    const detail = this.freeze(groupId);
    const now = this.now();
    this.repo.tx(() => {
      this.insertMessage(groupId, "system", null, "Sistem",
        "SWARM dibekukan oleh Redy — semua kepala swarm dan sub-agen dihentikan, tidak ada sub-agen/tugas baru sampai Resume.", null, null, now);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId) ?? detail;
  }

  private swarmState(groupId: string): SwarmState {
    try {
      const runRow = this.db.prepare("SELECT * FROM chat_group_swarm_runs WHERE group_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(groupId) as Row | undefined;
      if (!runRow) return { run: null, subagents: [], runtimeProven: false };
      const run: SwarmRun = {
        id: String(runRow.id), groupId, workItemId: S(runRow.work_item_id),
        mode: (isSwarmMode(runRow.mode) ? runRow.mode : "aman") as SwarmMode,
        goal: String(runRow.goal ?? ""), status: String(runRow.status) as SwarmRun["status"],
        perEmployeeQuota: Number(runRow.per_employee_quota ?? 3), totalQuota: Number(runRow.total_quota ?? 15),
        createdAt: Number(runRow.created_at), updatedAt: Number(runRow.updated_at), frozenAt: N(runRow.frozen_at),
      };
      const rows = this.db.prepare("SELECT * FROM chat_group_swarm_subagents WHERE run_id=? ORDER BY owner_name, created_at, rowid").all(run.id) as Row[];
      const subagents: SwarmSubagent[] = rows.map((r) => ({
        id: String(r.id), runId: run.id, groupId, ownerEmployeeId: String(r.owner_employee_id),
        ownerName: String(r.owner_name), name: String(r.name), purpose: String(r.purpose ?? ""),
        allowedFiles: String(r.allowed_files ?? ""), requiredEvidence: String(r.required_evidence ?? ""),
        status: String(r.status) as SwarmSubagent["status"], borrowedFromEmployeeId: S(r.borrowed_from_employee_id),
        evidence: String(r.evidence ?? ""),
        createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
      }));
      // Derivasi jujur dari balasan kepala yang sudah tersimpan (termasuk run beta.11
      // yang dibekukan sebelum status sempat naik): bukti selesai mengalahkan
      // Menunggu runtime/Dibekukan, dispatched mengalahkan Menunggu runtime.
      if (run.workItemId) {
        const heads = this.db.prepare(
          "SELECT employee_id, result_text FROM chat_group_tasks WHERE work_item_id=? AND result_text IS NOT NULL",
        ).all(run.workItemId) as Row[];
        for (const head of heads) {
          const mine = subagents.filter((x) => x.ownerEmployeeId === String(head.employee_id));
          for (const ev of parseSubagentEvidence(String(head.result_text), mine.map((x) => x.name))) {
            for (const sub of mine) {
              if (ev.name !== "*" && ev.name.toLowerCase() !== sub.name.toLowerCase()) continue;
              if (ev.status === "selesai" && sub.status !== "selesai") { sub.status = "selesai"; sub.evidence = ev.evidence; }
              else if (ev.status === "berjalan" && (sub.status === "menunggu_runtime" || sub.status === "direncanakan")) { sub.status = "berjalan"; sub.evidence = ev.evidence; }
              else if (ev.status === "terhambat" && (sub.status === "menunggu_runtime" || sub.status === "direncanakan")) { sub.status = "terhambat"; sub.evidence = ev.evidence; }
            }
          }
        }
      }
      const runtimeProven = subagents.some((x) => x.status === "selesai" || x.status === "berjalan");
      return { run, subagents, runtimeProven };
    } catch {
      return { run: null, subagents: [], runtimeProven: false };
    }
  }

  /** Kepala swarm mendaftarkan sub-agen lewat baris SUBAGEN: di balasannya; mengisi slot kuotanya. */
  private registerDeclaredSubagents(row: Row, resultText: string, now: number): void {
    const declared = parseDeclaredSubagents(resultText);
    if (!row.work_item_id) return;
    const runRow = this.db.prepare("SELECT * FROM chat_group_swarm_runs WHERE work_item_id=? ORDER BY created_at DESC LIMIT 1")
      .get(String(row.work_item_id)) as Row | undefined;
    if (!runRow || String(runRow.status) !== "running") return;
    const mode = (isSwarmMode(runRow.mode) ? runRow.mode : "aman") as SwarmMode;
    for (const d of declared) {
      const existing = this.db.prepare(
        "SELECT id FROM chat_group_swarm_subagents WHERE run_id=? AND owner_employee_id=? AND lower(name)=lower(?) AND status!='dibekukan' LIMIT 1",
      ).get(String(runRow.id), String(row.employee_id), d.name) as Row | undefined;
      if (existing) continue;
      const slot = this.db.prepare(
        "SELECT id FROM chat_group_swarm_subagents WHERE run_id=? AND owner_employee_id=? AND status='direncanakan' ORDER BY created_at, rowid LIMIT 1",
      ).get(String(runRow.id), String(row.employee_id)) as Row | undefined;
      if (slot) {
        this.db.prepare("UPDATE chat_group_swarm_subagents SET name=?, purpose=?, required_evidence=?, status='menunggu_runtime', updated_at=? WHERE id=?")
          .run(d.name, d.purpose, d.requiredEvidence, now, String(slot.id));
        continue;
      }
      // Slot sendiri habis: pinjam kuota menganggur kepala lain bila total grup belum lewat.
      const counts = this.db.prepare(
        "SELECT owner_employee_id, COUNT(*) c FROM chat_group_swarm_subagents WHERE run_id=? AND status!='dibekukan' GROUP BY owner_employee_id",
      ).all(String(runRow.id)) as Row[];
      const allocations = counts.map((c) => Number(c.c));
      const mine = counts.findIndex((c) => String(c.owner_employee_id) === String(row.employee_id));
      if (mine >= 0) allocations[mine] += 1; else allocations.push(1);
      if (!validateSwarmQuota(allocations, mode).ok) continue;
      const lender = this.db.prepare(
        "SELECT id, owner_employee_id FROM chat_group_swarm_subagents WHERE run_id=? AND owner_employee_id!=? AND status='direncanakan' ORDER BY created_at, rowid LIMIT 1",
      ).get(String(runRow.id), String(row.employee_id)) as Row | undefined;
      if (!lender) continue;
      this.db.prepare(`UPDATE chat_group_swarm_subagents SET owner_employee_id=?, owner_name=?, name=?, purpose=?,
        required_evidence=?, status='menunggu_runtime', borrowed_from_employee_id=?, updated_at=? WHERE id=?`)
        .run(String(row.employee_id), String(row.employee_name), d.name, d.purpose, d.requiredEvidence,
          String(lender.owner_employee_id), now, String(lender.id));
    }
    // Bukti status dari balasan yang sama: dispatched/selesai/terhambat + marker.
    const mine = this.db.prepare(
      "SELECT id, name, status FROM chat_group_swarm_subagents WHERE run_id=? AND owner_employee_id=?",
    ).all(String(runRow.id), String(row.employee_id)) as Row[];
    for (const ev of parseSubagentEvidence(resultText, mine.map((r) => String(r.name)))) {
      for (const sub of mine) {
        if (ev.name !== "*" && ev.name.toLowerCase() !== String(sub.name).toLowerCase()) continue;
        const cur = String(sub.status);
        const next = ev.status === "selesai" ? "selesai"
          : ev.status === "berjalan" && (cur === "menunggu_runtime" || cur === "direncanakan") ? "berjalan"
          : ev.status === "terhambat" && (cur === "menunggu_runtime" || cur === "direncanakan") ? "terhambat" : null;
        if (next) {
          try {
            this.db.prepare("UPDATE chat_group_swarm_subagents SET status=?, evidence=?, updated_at=? WHERE id=?")
              .run(next, ev.evidence, now, String(sub.id));
          } catch { /* evidence column appears with ensureHandoffColumns */ }
        }
      }
    }
  }

  cancelTask(groupTaskId: string): GroupDetail {
    const row = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=?").get(groupTaskId) as Row | undefined;
    if (!row) throw new CommandError("Tugas grup tidak ditemukan", "not_found");
    const isTest = Number(row.is_test ?? 0) === 1;
    const code = S(row.employee_task_code);
    if (!isTest && code) this.staff.tasks.cancel(code);
    this.repo.tx(() => {
      if (isTest) {
        this.db.prepare("UPDATE chat_group_tasks SET status='cancelled', updated_at=?, rev=? WHERE id=?").run(this.now(), this.repo.nextRev(), groupTaskId);
      }
      this.failQueuedSteers(groupTaskId, "Tugas asal dibatalkan sebelum koreksi terkirim", this.now());
    });
    if (!isTest) this.syncGroup(String(row.group_id));
    this.changed(String(row.group_id));
    return this.detail(String(row.group_id));
  }

  /**
   * Item uji sekali pakai: buat keputusan uji terisolasi (beserta tugas sandbox pendamping)
   * tanpa membuat tugas employee nyata, tanpa menyentuh work item / keputusan / tugas asli.
   */
  createTestDecision(groupId: string, input?: { kind?: unknown; label?: unknown }): GroupDetail {
    this.mustGroup(groupId);
    const kindRaw = typeof input?.kind === "string" ? input.kind : "blocked";
    const kind: GroupDecision["kind"] = (["blocked", "review", "approval", "critical"] as const).includes(kindRaw as GroupDecision["kind"])
      ? (kindRaw as GroupDecision["kind"])
      : "blocked";
    const customLabel = typeof input?.label === "string" ? input.label.trim().slice(0, 120) : "";
    const now = this.now();
    const tag = formatTestItemTag(now);
    const displayLabel = customLabel ? `${TEST_ITEM_LABEL} — ${customLabel} (${tag})` : `${TEST_ITEM_LABEL} (${tag})`;
    const testTaskId = `gtask_test_${randomUUID()}`;
    const testDecisionId = `gdec_test_${randomUUID()}`;
    const taskStatus: GroupTaskStatus = kind === "review" || kind === "approval" ? "review" : "blocked";
    const detailText = `Item uji terisolasi (${tag}) untuk uji ketik, paste, resolve, badge, dan steer tanpa menyentuh keputusan atau tugas asli.`;
    this.repo.tx(() => {
      this.db.prepare(`INSERT INTO chat_group_tasks
        (id,group_id,message_id,employee_id,employee_name,employee_handle,employee_task_seq,employee_task_code,title,prompt,status,result_text,error,created_at,updated_at,rev,parent_group_task_id,root_group_task_id,handoff_depth,handoff_from_employee_id,handoff_from_name,handoff_key,priority,blocker,follow_up_owner,work_item_id,dedup_key,is_test)
        VALUES(?,?,?,?,?,?,NULL,NULL,?,?,?,NULL,NULL,?,?,?,NULL,?,0,NULL,NULL,NULL,'normal',?,?,NULL,NULL,1)`)
        .run(
          testTaskId, groupId, `gmsg_test_${randomUUID()}`,
          TEST_SANDBOX_EMPLOYEE_ID, "Sandbox Uji", "uji-sandbox",
          displayLabel, detailText, taskStatus,
          now, now, this.repo.nextRev(), testTaskId,
          detailText, "Sandbox Uji",
        );
      this.db.prepare(`INSERT INTO chat_group_decisions
        (id,group_id,work_item_id,group_task_id,kind,title,detail,status,critical,priority,dedup_key,created_at,resolved_at,evidence,is_test)
        VALUES(?,?,NULL,?,?,?,?,'open',?,'normal',?,?,NULL,NULL,1)`)
        .run(
          testDecisionId, groupId, testTaskId, kind,
          displayLabel, detailText, kind === "critical" ? 1 : 0,
          `test-dec:${testDecisionId}`, now,
        );
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /**
   * Item uji sekali pakai: buat kartu tugas uji terisolasi (is_test = 1) tanpa memanggil
   * TaskService/AI dan tanpa menyentuh work item atau tugas asli.
   */
  createTestTask(groupId: string, input?: { status?: unknown; label?: unknown }): GroupDetail {
    this.mustGroup(groupId);
    const statusRaw = typeof input?.status === "string" ? input.status : "review";
    const status: GroupTaskStatus = (["claim", "working", "blocked", "review"] as const).includes(statusRaw as "claim" | "working" | "blocked" | "review")
      ? (statusRaw as GroupTaskStatus)
      : "review";
    const customLabel = typeof input?.label === "string" ? input.label.trim().slice(0, 120) : "";
    const now = this.now();
    const tag = formatTestItemTag(now);
    const displayLabel = customLabel ? `${TEST_ITEM_LABEL} — ${customLabel} (${tag})` : `${TEST_ITEM_LABEL} (${tag})`;
    const testTaskId = `gtask_test_${randomUUID()}`;
    const detailText = `Tugas uji terisolasi (${tag}) untuk uji steer, status, dan hapus tanpa menyentuh tugas asli.`;
    this.repo.tx(() => {
      this.db.prepare(`INSERT INTO chat_group_tasks
        (id,group_id,message_id,employee_id,employee_name,employee_handle,employee_task_seq,employee_task_code,title,prompt,status,result_text,error,created_at,updated_at,rev,parent_group_task_id,root_group_task_id,handoff_depth,handoff_from_employee_id,handoff_from_name,handoff_key,priority,blocker,follow_up_owner,work_item_id,dedup_key,is_test)
        VALUES(?,?,?,?,?,?,NULL,NULL,?,?,?,NULL,NULL,?,?,?,NULL,?,0,NULL,NULL,NULL,'normal',?,?,NULL,NULL,1)`)
        .run(
          testTaskId, groupId, `gmsg_test_${randomUUID()}`,
          TEST_SANDBOX_EMPLOYEE_ID, "Sandbox Uji", "uji-sandbox",
          displayLabel, detailText, status,
          now, now, this.repo.nextRev(), testTaskId,
          status === "blocked" || status === "review" ? detailText : null,
          "Sandbox Uji",
        );
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
  }

  /**
   * Hapus satu item uji berdasarkan penanda internal is_test === 1 (BUKAN label teks).
   * Item asli selalu ditolak keras.
   */
  deleteTestItem(groupId: string, itemType: string, itemId: string): GroupDetail {
    this.mustGroup(groupId);
    if (itemType !== "decision" && itemType !== "task") {
      throw new CommandError("Jenis item uji tidak valid", "validation");
    }
    const now = this.now();
    if (itemType === "decision") {
      const row = this.db.prepare("SELECT * FROM chat_group_decisions WHERE id=? AND group_id=?").get(itemId, groupId) as Row | undefined;
      if (!row) throw new CommandError("Keputusan uji tidak ditemukan", "not_found");
      if (Number(row.is_test ?? 0) !== 1) {
        throw new CommandError("Ditolak: hanya item uji (penanda internal) yang boleh dihapus. Item asli dilindungi.", "forbidden");
      }
      const linkedTaskId = S(row.group_task_id);
      this.repo.tx(() => {
        this.db.prepare("DELETE FROM chat_group_decisions WHERE id=? AND group_id=? AND is_test=1").run(itemId, groupId);
        if (linkedTaskId) {
          const remaining = Number((this.db.prepare("SELECT COUNT(*) c FROM chat_group_decisions WHERE group_task_id=?").get(linkedTaskId) as Row).c);
          if (remaining === 0) {
            this.db.prepare("DELETE FROM chat_group_steers WHERE group_task_id=? AND is_test=1").run(linkedTaskId);
            this.db.prepare("DELETE FROM chat_group_tasks WHERE id=? AND group_id=? AND is_test=1").run(linkedTaskId, groupId);
          }
        }
        this.touch(groupId, now);
      });
    } else {
      const row = this.db.prepare("SELECT * FROM chat_group_tasks WHERE id=? AND group_id=?").get(itemId, groupId) as Row | undefined;
      if (!row) throw new CommandError("Tugas uji tidak ditemukan", "not_found");
      if (Number(row.is_test ?? 0) !== 1) {
        throw new CommandError("Ditolak: hanya item uji (penanda internal) yang boleh dihapus. Item asli dilindungi.", "forbidden");
      }
      this.repo.tx(() => {
        this.db.prepare("DELETE FROM chat_group_steers WHERE group_task_id=? AND is_test=1").run(itemId);
        this.db.prepare("DELETE FROM chat_group_decisions WHERE group_task_id=? AND group_id=? AND is_test=1").run(itemId, groupId);
        this.db.prepare("DELETE FROM chat_group_tasks WHERE id=? AND group_id=? AND is_test=1").run(itemId, groupId);
        this.touch(groupId, now);
      });
    }
    this.changed(groupId);
    return this.detail(groupId);
  }

  /** Bersihkan semua item uji tertinggal (is_test = 1) di grup ini tanpa menyentuh item asli. */
  cleanupTestItems(groupId: string): GroupDetail {
    this.mustGroup(groupId);
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare("DELETE FROM chat_group_steers WHERE group_id=? AND is_test=1").run(groupId);
      this.db.prepare("DELETE FROM chat_group_decisions WHERE group_id=? AND is_test=1").run(groupId);
      this.db.prepare("DELETE FROM chat_group_tasks WHERE group_id=? AND is_test=1").run(groupId);
      this.touch(groupId, now);
    });
    this.changed(groupId);
    return this.detail(groupId);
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
    // beta.14: tugas batal/terarsip tidak pernah dihidupkan lagi oleh sinkronisasi
    // status employee (akar 137 tugas aktif setelah Bekukan).
    if (row.archived_at !== null && row.archived_at !== undefined) return false;
    if (String(row.status) === "cancelled") return false;
    let task: Task;
    try {
      task = this.staff.tasks.get(String(row.employee_task_code));
    } catch {
      return false;
    }
    let status = groupStatusFromTask(task.state);
    let resultText = S(row.result_text);
    const lastResultTurn = N(row.last_result_turn);
    let resultTurn = lastResultTurn;
    let newResult = false;
    if (task.state === "done") {
      try {
        const detail = this.staff.tasks.detail(task.code);
        const answered = [...detail.turns].reverse().find((t) => t.answer?.text);
        if (answered?.answer?.text) {
          // A steered task answers again in the same conversation: the newest
          // turn replaces the old result; the old reply is never reprocessed.
          newResult = lastResultTurn === null
            ? answered.answer.text !== resultText
            : answered.no !== lastResultTurn;
          resultText = answered.answer.text;
          resultTurn = answered.no;
        } else if (!resultText) {
          resultText = "Tugas selesai tanpa teks balasan.";
          resultTurn = detail.turns.at(-1)?.no ?? 1;
          newResult = lastResultTurn === null;
        }
      } catch {
        if (!resultText) {
          resultText = "Tugas selesai. Buka detail tugas employee untuk melihat hasil.";
          newResult = lastResultTurn === null;
        }
      }
    }
    const signal = task.state === "done" && resultText
      ? parseGroupWorkflowSignal(resultText)
      : { status: null, blocker: null };
    if (status === "done" && signal.status) status = signal.status;
    const blocker = status === "claim" || status === "working" ? null : signal.blocker;
    let followUpOwner = String(row.employee_name);
    if (signal.status && resultText) {
      const handoffs = parseGroupHandoffs(resultText, this.members(String(row.group_id)), String(row.employee_id));
      followUpOwner = handoffs.accepted[0]?.member.employeeName ?? String(row.employee_name);
    } else if (status === "blocked" || status === "review") {
      followUpOwner = S(row.follow_up_owner) ?? String(row.employee_name);
    }
    const terminalReply = status === "done" || status === "blocked" || status === "review";
    const changed = status !== row.status || resultText !== S(row.result_text) || task.error !== S(row.error)
      || blocker !== S(row.blocker) || followUpOwner !== S(row.follow_up_owner) || resultTurn !== lastResultTurn;
    if (!changed) {
      if (terminalReply && resultText) this.processHandoffs(row, resultText);
      // Restart recovery: a queued steer whose turn already ended still delivers once.
      if (task.state === "done") return this.deliverNextQueuedSteer(groupTaskId);
      return false;
    }
    const now = this.now();
    this.repo.tx(() => {
      this.db.prepare(`UPDATE chat_group_tasks SET status=?, result_text=?, error=?, blocker=?, follow_up_owner=?,
        last_result_turn=?, blocker_resolved_at=CASE WHEN ? THEN NULL ELSE blocker_resolved_at END,
        blocker_evidence=CASE WHEN ? THEN NULL ELSE blocker_evidence END,
        updated_at=?, rev=? WHERE id=?`)
        .run(status, resultText, task.error, blocker, followUpOwner, resultTurn,
          newResult ? 1 : 0, newResult ? 1 : 0, now, this.repo.nextRev(), groupTaskId);
      if (newResult && terminalReply) {
        this.insertMessage(String(row.group_id), "employee", String(row.employee_id), String(row.employee_name),
          `${status === "done" ? "DONE" : status === "blocked" ? "TERHAMBAT" : "MENUNGGU REVIEW"} — ${task.code}\n\n${resultText ?? ""}`,
          groupTaskId, `group-result:${groupTaskId}:${resultTurn ?? createHash("sha256").update(resultText ?? "").digest("hex").slice(0, 16)}`, now);
      } else if ((status === "failed" || status === "cancelled") && status !== row.status) {
        this.insertMessage(String(row.group_id), "task", String(row.employee_id), String(row.employee_name),
          `${status === "failed" ? "Gagal" : "Dibatalkan"} — ${task.code}${task.error ? `: ${task.error}` : ""}`,
          groupTaskId, `group-terminal:${groupTaskId}:${status}:${resultTurn ?? 0}:${createHash("sha256").update(task.error ?? "").digest("hex").slice(0, 12)}`, now);
        this.failQueuedSteers(groupTaskId, status === "failed" ? "Tugas asal gagal sebelum koreksi terkirim" : "Tugas asal dibatalkan sebelum koreksi terkirim", now);
      }
      if (newResult && terminalReply && resultText) {
        const fresh = { ...row, status, priority: row.priority, work_item_id: row.work_item_id };
        this.recordDecisions(fresh, resultText, now);
        this.storeReplyArtifacts(row, resultText, now);
        this.registerDeclaredSubagents(row, resultText, now);
      }
      this.touch(String(row.group_id), now);
    });
    if (terminalReply && resultText) this.processHandoffs(row, resultText);
    if (task.state === "done") this.deliverNextQueuedSteer(groupTaskId);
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
    const rows = this.db.prepare("SELECT * FROM chat_group_tasks WHERE group_id=? AND archived_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 200").all(groupId) as Row[];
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
      archivedAt: N(r.archived_at),
      isTest: Number(r.is_test ?? 0) === 1,
    }));
  }
}
