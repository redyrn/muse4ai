import { MessagesSquare, Plus, Send, Square, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GROUP_TASK_LABEL, mentionAliases, type ChatGroup, type GroupDetail, type GroupTaskStatus } from "@shared/groups";
import type { StatusTone } from "@shared/accountMachine";
import { EmployeeAvatar } from "../components/EmployeeBits";
import { Button, Empty, Pill, SectionTitle, Spinner, TextInput } from "../components/ui";
import { call } from "../lib/api";
import { useEmployees } from "../lib/employees";
import { navigate, useRoute } from "../lib/router";
import { onEntity, useUi } from "../lib/store";
import { cx } from "../lib/ui";

// Grup Chat Fase 1 — ruang gotong royong lokal. Label layar ini Bahasa Indonesia sesuai permintaan Redy;
// gaya visual mengikuti Muse4AI existing (glass card, pill hitam/status, avatar employee).

const TONE: Record<GroupTaskStatus, StatusTone> = {
  claim: "attention",
  working: "accent",
  blocked: "danger",
  review: "attention",
  done: "ok",
  failed: "danger",
  cancelled: "neutral",
};

const time = (at: number) => new Date(at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
const requestId = () => `group-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function Groups() {
  const r = useRoute();
  const employees = useEmployees();
  const snapGroups = useUi((s) => s.snap?.groups ?? []);
  const [groups, setGroups] = useState<ChatGroup[]>(snapGroups);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("Tim Muse");
  const [description, setDescription] = useState("Ruang gotong royong Juno, Baxter, Pepper, Merlin, dan Pax");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const selectedId = r.name === "groups" ? r.id : undefined;

  const loadList = useCallback(async () => {
    const list = await call<ChatGroup[]>("group.list", {}, { quiet: true }).catch(() => []);
    setGroups(list);
    return list;
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const d = await call<GroupDetail>("group.detail", { id }, { quiet: true }).catch(() => null);
    setDetail(d);
    return d;
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const list = await loadList();
      if (!alive) return;
      const id = selectedId ?? list[0]?.id;
      if (id) await loadDetail(id);
      else setDetail(null);
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [loadDetail, loadList, selectedId]);

  useEffect(() => onEntity((type) => {
    if (type === "group" || type === "task" || type === "task.event") {
      void loadList();
      if (selectedId) void loadDetail(selectedId);
      else if (detail) void loadDetail(detail.group.id);
    }
  }), [detail, loadDetail, loadList, selectedId]);

  useEffect(() => {
    const id = detail?.group.id;
    if (!id || !detail.tasks.some((t) => ['claim','working','blocked','review'].includes(t.status))) return;
    const timer = setInterval(() => void loadDetail(id), 3000);
    return () => clearInterval(timer);
  }, [detail, loadDetail]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [detail?.messages.length]);

  useEffect(() => {
    if (!picked.size && employees.length) {
      const preferred = employees.filter((e) => /juno|baxter|pepper|merlin|pax/i.test(`${e.name} ${e.handle}`));
      setPicked(new Set((preferred.length ? preferred : employees.slice(0, 5)).map((e) => e.id)));
    }
  }, [employees, picked.size]);

  const create = async () => {
    const d = await call<GroupDetail>("group.create", { name, description, employeeIds: [...picked] }).catch(() => null);
    if (!d) return;
    setCreating(false);
    setDetail(d);
    await loadList();
    navigate(`/groups/${d.group.id}`);
  };

  const send = async () => {
    const text = draft.trim();
    if (!detail || !text || sending) return;
    setSending(true);
    try {
      const d = await call<GroupDetail>("group.send", { id: detail.group.id, text, clientRequestId: requestId() });
      setDraft("");
      setDetail(d);
      await loadList();
    } catch {
      /* toast dari call() */
    } finally {
      setSending(false);
    }
  };

  const addMembers = async (ids: string[]) => {
    if (!detail || !ids.length) return;
    const d = await call<GroupDetail>("group.addMembers", { id: detail.group.id, employeeIds: ids }).catch(() => null);
    if (d) {
      setDetail(d);
      setAdding(false);
      await loadList();
    }
  };

  const memberIds = useMemo(() => new Set(detail?.members.map((m) => m.employeeId) ?? []), [detail]);
  const nonMembers = employees.filter((e) => !memberIds.has(e.id));

  return (
    <div className="flex h-full flex-col px-8 pt-6">
      <SectionTitle
        help={false}
        sub="Ruang gotong royong: tag employee untuk memberi tugas, balasan dan status kembali ke timeline."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating((v) => !v)}>Grup Baru</Button>}
      >
        Grup
      </SectionTitle>

      {creating && (
        <div className="glass-card mt-4 rounded-lg p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              Nama grup
              <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Tim Muse" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              Deskripsi
              <TextInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tujuan grup" />
            </label>
          </div>
          <div className="mt-3 text-sm font-medium text-ink">Anggota employee</div>
          {employees.length === 0 ? (
            <p className="mt-1 text-sm text-ink-2">Belum ada employee. Buat employee dulu di menu Karyawan.</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {employees.map((e) => {
                const on = picked.has(e.id);
                return (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked((prev) => {
                      const next = new Set(prev);
                      if (on) next.delete(e.id); else next.add(e.id);
                      return next;
                    })}
                    className={cx("flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium", on ? "bg-ink text-on-ink" : "glass-card text-ink-2 hover:text-ink")}
                  >
                    <EmployeeAvatar avatar={e.avatar} size={22} />
                    {e.name} <span className="opacity-70">@{e.handle}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <Button variant="primary" disabled={!name.trim()} onClick={() => void create()}>Buat Grup</Button>
            <Button onClick={() => setCreating(false)}>Batal</Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center"><Spinner className="size-6" label="Memuat grup" /></div>
      ) : groups.length === 0 && !creating ? (
        <div className="min-h-0 flex-1">
          <Empty
            icon={<MessagesSquare className="size-6" />}
            title="Belum ada grup"
            body="Buat grup pertama, tambahkan Juno, Baxter, Pepper, Merlin, dan Pax, lalu tag mereka untuk bekerja gotong royong."
            action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Buat Grup Pertama</Button>}
          />
        </div>
      ) : (
        <div className="mt-4 grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)_300px] gap-4 pb-6">
          {/* Daftar grup */}
          <aside className="glass-card min-h-0 overflow-y-auto rounded-lg p-2">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => navigate(`/groups/${g.id}`)}
                className={cx("w-full rounded-[14px] px-3 py-2.5 text-left", detail?.group.id === g.id ? "bg-surface shadow-sm" : "hover:bg-surface/60")}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-base font-semibold text-ink">{g.name}</span>
                  {g.activeTasks > 0 && <Pill tone="accent">{g.activeTasks} aktif</Pill>}
                </span>
                <span className="mt-0.5 block truncate text-sm text-ink-2">{g.memberCount} anggota{g.lastMessage ? ` · ${g.lastMessage}` : ""}</span>
              </button>
            ))}
          </aside>

          {/* Timeline + composer */}
          <section className="glass-card flex min-h-0 flex-col rounded-lg">
            {detail ? (
              <>
                <header className="border-b border-line px-5 py-3">
                  <h2 className="text-md font-semibold text-ink">{detail.group.name}</h2>
                  <p className="truncate text-sm text-ink-2">{detail.group.description || `${detail.members.length} anggota`}</p>
                </header>
                <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-5 py-4">
                  <div className="flex flex-col gap-3">
                    {detail.messages.map((m) => {
                      const sender = detail.members.find((member) => member.employeeId === m.senderEmployeeId);
                      return (
                      <article key={m.id} className={cx("max-w-[85%] rounded-[16px] px-4 py-3", m.kind === "user" ? "self-end bg-ink text-on-ink" : "self-start bg-surface text-ink shadow-sm")}>
                        <div className={cx("flex items-center gap-2 text-xs font-semibold", m.kind === "user" ? "text-on-ink/80" : "text-ink-2")}>
                          {sender && <EmployeeAvatar avatar={sender.avatar} size={22} />}
                          <span>{m.senderName}{sender ? ` @${sender.employeeHandle}` : ""}</span>
                          {m.kind === "employee" && <Pill tone="ok">Anggota</Pill>}
                          <time className="font-normal opacity-70">{time(m.createdAt)}</time>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-base leading-relaxed">{m.body}</p>
                      </article>
                      );
                    })}
                    <div ref={bottomRef} />
                  </div>
                </div>
                <div className="border-t border-line p-4">
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {detail.members.map((m) => {
                      const alias = mentionAliases(m)[0] ?? m.employeeHandle;
                      return (
                        <button
                          key={m.employeeId}
                          type="button"
                          className="rounded-full bg-ink/5 px-2.5 py-1 text-xs font-medium text-ink-2 hover:bg-ink/10 hover:text-ink"
                          onClick={() => setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}@${alias} `)}
                        >
                          @{alias}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className="rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-on-ink"
                      onClick={() => setDraft("Prioritas: tinggi\nMasalah inti: \nHasil/bukti selesai: \n@juno rencanakan dan bagi tugas sesuai role. Fokus masalah terpenting dulu; laporkan BLOCKED bila ada kendala.")}
                    >
                      Template workflow
                    </button>
                    <span className="px-1 py-1 text-xs text-ink-3">Tag anggota untuk tugas. Employee dapat handoff dengan baris @handle: tugas. @all hanya pengumuman.</span>
                  </div>
                  <div className="flex items-end gap-2">
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                      rows={3}
                      placeholder="Tulis perintah gotong royong… contoh: @juno bagi tugas, @baxter UI, @pepper API, @merlin review, @pax dokumentasi"
                      aria-label="Pesan grup"
                      className="min-h-16 flex-1 resize-none rounded-[14px] border border-line-strong bg-surface px-3 py-2.5 text-base text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    />
                    <Button variant="primary" loading={sending} disabled={!draft.trim()} icon={<Send className="size-4" />} onClick={() => void send()}>
                      Kirim
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <Empty icon={<Users className="size-6" />} title="Pilih grup" body="Pilih grup di sebelah kiri atau buat grup baru." />
            )}
          </section>

          {/* Anggota + kartu tugas */}
          <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto">
            <section className="glass-card rounded-lg p-4">
              <h3 className="text-base font-semibold text-ink">Papan Gotong Royong</h3>
              {detail ? (
                <>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.active}</div><div className="text-xs text-ink-2">Aktif</div></div>
                    <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.done}</div><div className="text-xs text-ink-2">DONE</div></div>
                    <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.failed}</div><div className="text-xs text-ink-2">Gagal</div></div>
                    <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.handoffs}</div><div className="text-xs text-ink-2">Handoff</div></div>
                  </div>
                  <p className="mt-2 text-center text-xs text-ink-2">{detail.summary.blocked} terhambat · {detail.summary.review} menunggu review</p>
                  <ul className="mt-3 flex flex-col gap-1.5">
                    {detail.members.map((m) => {
                      const stats = detail.summary.members.find((x) => x.employeeId === m.employeeId);
                      return (
                        <li key={m.employeeId} className="flex items-center justify-between gap-2 text-sm">
                          <span className="flex min-w-0 items-center gap-2"><EmployeeAvatar avatar={m.avatar} size={24} /><span className="truncate font-medium text-ink">{m.employeeName}</span></span>
                          <span className="shrink-0 text-xs text-ink-2">{stats?.active ?? 0} aktif · {stats?.done ?? 0} DONE · {stats?.failed ?? 0} gagal</span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : <p className="mt-2 text-sm text-ink-2">Pilih grup untuk melihat ringkasan.</p>}
            </section>

                        <section className="glass-card rounded-lg p-4">
              <h3 className="text-base font-semibold text-ink">Aturan Workflow</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
                <li>Prioritas masalah terpenting dulu; yang tidak relevan ditunda.</li>
                <li>Setiap employee bekerja sesuai role; kendala dilaporkan spesifik dengan dampak dan bukti.</li>
                <li>Juno mandor mengoordinasikan dan memverifikasi; tim menyelesaikan bagian masing-masing.</li>
                <li>Status: Prioritas → CLAIM → Bekerja → Terhambat/Menunggu review → DONE/Gagal.</li>
                <li>Selesai berarti masalah inti tertuntaskan, bukti/test ada, review bila relevan, risiko sisa dicatat.</li>
              </ul>
            </section>

<section className="glass-card rounded-lg p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-ink">Anggota</h3>
                {nonMembers.length > 0 && (
                  <Button size="sm" icon={<UserPlus className="size-3.5" />} onClick={() => setAdding((v) => !v)}>Tambah</Button>
                )}
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                {(detail?.members ?? []).map((m) => (
                  <li key={m.employeeId} className="flex items-center gap-2.5">
                    <EmployeeAvatar avatar={m.avatar} size={34} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{m.employeeName}</span>
                      <span className="block truncate text-xs text-ink-2">@{m.employeeHandle}{m.role ? ` · ${m.role}` : ""}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {adding && (
                <div className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3">
                  {nonMembers.map((e) => (
                    <button key={e.id} type="button" className="flex items-center gap-2 rounded-[12px] px-2 py-1.5 text-left text-sm text-ink hover:bg-surface" onClick={() => void addMembers([e.id])}>
                      <EmployeeAvatar avatar={e.avatar} size={26} /> {e.name} <span className="text-ink-3">@{e.handle}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="glass-card rounded-lg p-4">
              <h3 className="text-base font-semibold text-ink">Kartu Tugas</h3>
              {(detail?.tasks.length ?? 0) === 0 ? (
                <p className="mt-2 text-sm text-ink-2">Belum ada tugas. Tag anggota di composer untuk membuat tugas nyata.</p>
              ) : (
                <ul className="mt-3 flex flex-col gap-2.5">
                  {detail!.tasks.map((t) => (
                    <li key={t.id} className="rounded-[14px] bg-surface p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 text-sm font-semibold text-ink">{t.title}</span>
                        <Pill tone={TONE[t.status]}>{GROUP_TASK_LABEL[t.status]}</Pill>
                      </div>
                      <p className="mt-1 text-xs text-ink-2">
                        {t.employeeName}{t.employeeTaskCode ? ` · ${t.employeeTaskCode}` : ""} · {time(t.createdAt)}
                      </p>
                      {t.parentGroupTaskId && (
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          Rantai handoff {t.handoffDepth}/5{t.handoffFromName ? ` · dari ${t.handoffFromName}` : ""}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-ink-2">Prioritas: {t.priority}{t.followUpOwner ? ` · Tindak lanjut: ${t.followUpOwner}` : ""}</p>
                      {t.blocker && <p className="mt-1.5 break-words text-sm text-danger-ink">{t.status === "review" ? "Review" : "Blocker"}: {t.blocker}</p>}
                      {t.error && <p className="mt-1.5 break-words text-sm text-danger-ink">{t.error}</p>}
                      {(['claim','working','blocked','review'].includes(t.status)) && (
                        <Button
                          size="sm"
                          className="mt-2"
                          icon={<Square className="size-3.5" />}
                          onClick={() => void call<GroupDetail>("group.cancelTask", { groupTaskId: t.id }).then(setDetail).catch(() => undefined)}
                        >
                          Hentikan
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
