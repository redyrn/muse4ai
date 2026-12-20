import { ArrowDown, MessagesSquare, PanelLeft, PanelLeftClose, PanelRight, Plus, Send, Square, UserPlus, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { buildMemberInbox, filterMemberInbox, GROUP_TASK_LABEL, mentionAliases, parseGroupMentions, shortMemberName, type ChatGroup, type GroupDetail, type GroupTaskStatus, type MemberInboxDirection } from "@shared/groups";
import { SWARM_MODES, SWARM_SUBAGENT_LABEL, type SwarmMode } from "@shared/swarm";
import type { StatusTone } from "@shared/accountMachine";
import { EmployeeAvatar } from "../components/EmployeeBits";
import { Button, Empty, IconButton, Pill, SectionTitle, Spinner, TextInput } from "../components/ui";
import { call } from "../lib/api";
import { useEmployees } from "../lib/employees";
import { navigate, useRoute } from "../lib/router";
import { onEntity, useUi } from "../lib/store";
import { cx } from "../lib/ui";

// Grup Chat — ruang gotong royong lokal. Label layar ini Bahasa Indonesia sesuai permintaan Redy;
// gaya visual mengikuti Muse4AI existing (glass card, pill hitam/status, avatar employee).
// P0 UI/UX: timeline dominan, daftar grup bisa diciutkan jadi rail, panel kanan jadi inspector
// bertab yang bisa ditutup (inline >=1280px, drawer overlay 900-1279px, satu kolom + drawer <900px),
// composer ringkas/stabil, auto-scroll kondisional dengan tombol "Pesan baru".
// Kontrak data tidak berubah: group.list/detail/create/send/addMembers/cancelTask apa adanya.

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

/** Jarak dari bawah (px) yang masih dianggap "sedang mengikuti pesan terbaru". */
const NEAR_BOTTOM_PX = 140;

/** Elemen yang bisa menerima fokus keyboard di dalam drawer (untuk focus trap). */
const DRAWER_FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type ViewportMode = "wide" | "mid" | "narrow";
type InspectorTab = "ringkasan" | "swarm" | "tugas" | "kendala" | "bukti" | "anggota" | "aturan";

const INSPECTOR_TABS: { id: InspectorTab; label: string }[] = [
  { id: "ringkasan", label: "Ringkasan" },
  { id: "swarm", label: "SWARM" },
  { id: "tugas", label: "Tugas" },
  { id: "kendala", label: "Kendala" },
  { id: "bukti", label: "Bukti" },
  { id: "anggota", label: "Anggota" },
  { id: "aturan", label: "Aturan" },
];

/** Breakpoint P0: inspector inline >=1280px, drawer 900-1279px, satu kolom penuh <900px. */
function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(() =>
    typeof window === "undefined" ? "wide" : window.innerWidth >= 1280 ? "wide" : window.innerWidth >= 900 ? "mid" : "narrow",
  );
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1280px)");
    const mid = window.matchMedia("(min-width: 900px)");
    const update = () => setMode(wide.matches ? "wide" : mid.matches ? "mid" : "narrow");
    update();
    wide.addEventListener("change", update);
    mid.addEventListener("change", update);
    return () => {
      wide.removeEventListener("change", update);
      mid.removeEventListener("change", update);
    };
  }, []);
  return mode;
}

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
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = detail ? drafts[detail.group.id] ?? "" : "";
  const setDraft = (value: string | ((d: string) => string)) => {
    const gid = detail?.group.id;
    if (!gid) return;
    setDrafts((prev) => ({ ...prev, [gid]: typeof value === "function" ? (value as (d: string) => string)(prev[gid] ?? "") : value }));
  };
  const [artifactName, setArtifactName] = useState("");
  const [artifactKind, setArtifactKind] = useState("patch");
  const [artifactContent, setArtifactContent] = useState("");
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);

  // Keadaan layout P0 (frontend saja, tidak persisten).
  const mode = useViewportMode();
  const [listCollapsed, setListCollapsed] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [listDrawerOpen, setListDrawerOpen] = useState(false);
  const [inspectorDrawerOpen, setInspectorDrawerOpen] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("ringkasan");
  const [hasNew, setHasNew] = useState(false);
  // Beta.10 Subgrup/Inbox Anggota (read-only): anggota terpilih + filter pengirim/arah/pencarian.
  const [inboxMemberId, setInboxMemberId] = useState<string | null>(null);
  const [inboxSender, setInboxSender] = useState("all");
  const [inboxDirection, setInboxDirection] = useState<"all" | MemberInboxDirection>("all");
  const [inboxQuery, setInboxQuery] = useState("");
  // Beta.11 SWARM fondasi: mode + tujuan perintah SWARM dari panel.
  const [swarmMode, setSwarmMode] = useState<SwarmMode>("aman");
  const [swarmGoal, setSwarmGoal] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const listToggleRef = useRef<HTMLButtonElement>(null);
  const inspectorToggleRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const listCollapseRef = useRef<HTMLButtonElement>(null);
  const railExpandRef = useRef<HTMLButtonElement>(null);
  const creatingNameRef = useRef<HTMLInputElement>(null);
  const listPanelRef = useRef<HTMLElement>(null);
  const inspectorPanelRef = useRef<HTMLElement>(null);
  // Zona panel yang terakhir memegang fokus; dipakai memulihkan fokus bila resize
  // melewati breakpoint meng-unmount panel itu (fokus jatuh ke body tanpa focusin baru).
  const focusZoneRef = useRef<"daftar" | "inspector" | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const nearBottomRef = useRef(true);
  const prevGroupRef = useRef<string | null>(null);
  const prevCountRef = useRef(0);

  const selectedId = r.name === "groups" ? r.id : undefined;
  const inspectorVisible = mode === "wide" ? inspectorOpen : inspectorDrawerOpen;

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
    if (!picked.size && employees.length) {
      const preferred = employees.filter((e) => /juno|baxter|pepper|merlin|pax/i.test(`${e.name} ${e.handle}`));
      setPicked(new Set((preferred.length ? preferred : employees.slice(0, 5)).map((e) => e.id)));
    }
  }, [employees, picked.size]);

  // Catat panel mana yang memegang fokus; fokus di luar panel (composer, toggle) mengosongkannya.
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as Node | null;
      if (t && listPanelRef.current?.contains(t)) focusZoneRef.current = "daftar";
      else if (t && inspectorPanelRef.current?.contains(t)) focusZoneRef.current = "inspector";
      else focusZoneRef.current = null;
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  /** Pulihkan fokus ke tombol pengganti hanya bila elemen yang fokus ter-unmount (fokus jatuh ke body). */
  const restoreFocusSoon = useCallback((ref: { current: HTMLElement | null }) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) ref.current?.focus({ preventScroll: true });
    }));
  }, []);

  // Pindah breakpoint: drawer overlay selalu mulai tertutup, timeline tidak pernah tertutup panel.
  // Bila fokus sedang di dalam panel yang ter-unmount karena resize, fokus dipulihkan ke tombol
  // toggle panel itu di mode baru, bukan dibiarkan jatuh ke body.
  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    const zone = focusZoneRef.current;
    setListDrawerOpen(false);
    setInspectorDrawerOpen(false);
    if (zone === "inspector") restoreFocusSoon(inspectorToggleRef);
    else if (zone === "daftar") {
      restoreFocusSoon(mode === "narrow" ? listToggleRef : listCollapsed ? railExpandRef : listCollapseRef);
    }
  }, [mode, listCollapsed, restoreFocusSoon]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    nearBottomRef.current = true;
    setHasNew(false);
  }, []);

  // Auto-scroll kondisional: ikuti pesan baru hanya bila user dekat bawah; bila sedang membaca
  // di atas, posisi baca dipertahankan dan tombol "Pesan baru" yang menawarkan lompat ke bawah.
  const detailGroupId = detail?.group.id;
  const messageCount = detail?.messages.length ?? 0;
  useEffect(() => {
    if (!detailGroupId) return;
    if (prevGroupRef.current !== detailGroupId) {
      prevGroupRef.current = detailGroupId;
      setInboxMemberId(null); setInboxSender("all"); setInboxDirection("all"); setInboxQuery("");
      prevCountRef.current = messageCount;
      nearBottomRef.current = true;
      setHasNew(false);
      requestAnimationFrame(scrollToBottom);
      return;
    }
    if (messageCount > prevCountRef.current) {
      if (nearBottomRef.current) requestAnimationFrame(scrollToBottom);
      else setHasNew(true);
    }
    prevCountRef.current = messageCount;
  }, [detailGroupId, messageCount, scrollToBottom]);

  const onTimelineScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (nearBottomRef.current) setHasNew(false);
  };

  /** Buka/tutup panel tanpa menggeser posisi baca: jarak dari bawah dipulihkan setelah reflow. */
  const preserveReading = (fn: () => void) => {
    const el = scrollRef.current;
    const wasNear = nearBottomRef.current;
    const fromBottom = el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0;
    fn();
    requestAnimationFrame(() => {
      const node = scrollRef.current;
      if (!node) return;
      if (wasNear) scrollToBottom();
      else node.scrollTop = Math.max(0, node.scrollHeight - node.clientHeight - fromBottom);
    });
  };

  const toggleInspector = () => preserveReading(() => {
    if (mode === "wide") setInspectorOpen((v) => !v);
    else setInspectorDrawerOpen((v) => !v);
  });
  const closeInspectorDrawer = useCallback(() => {
    setInspectorDrawerOpen(false);
    inspectorToggleRef.current?.focus();
  }, []);
  const closeListDrawer = useCallback(() => {
    setListDrawerOpen(false);
    listToggleRef.current?.focus();
  }, []);

  // Esc menutup drawer overlay (yang paling atas dulu) dan mengembalikan fokus ke tombolnya;
  // Tab/Shift+Tab terperangkap di dalam drawer teratas (focus trap) selama drawer terbuka.
  useEffect(() => {
    if (!listDrawerOpen && !inspectorDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (inspectorDrawerOpen) closeInspectorDrawer();
        else closeListDrawer();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = inspectorDrawerOpen ? inspectorPanelRef.current : listPanelRef.current;
      if (!panel) return;
      const focusable = [...panel.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE)].filter(
        (el) => el.getClientRects().length > 0,
      );
      if (!focusable.length) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !active || !panel.contains(active))) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && (active === last || !active || !panel.contains(active))) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listDrawerOpen, inspectorDrawerOpen, closeInspectorDrawer, closeListDrawer]);

  // Drawer yang baru terbuka menerima fokus di tombol tutupnya.
  useEffect(() => {
    if (listDrawerOpen || inspectorDrawerOpen) drawerCloseRef.current?.focus();
  }, [listDrawerOpen, inspectorDrawerOpen]);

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
      nearBottomRef.current = true; // pesan sendiri selalu diikuti ke bawah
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

  const openCreating = () => {
    const fromDrawer = listDrawerOpen || inspectorDrawerOpen;
    setListDrawerOpen(false);
    setInspectorDrawerOpen(false);
    setCreating(true);
    if (fromDrawer) restoreFocusSoon(creatingNameRef);
  };

  const appendMention = (alias: string) => {
    setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}@${alias} `);
    requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  const memberIds = useMemo(() => new Set(detail?.members.map((m) => m.employeeId) ?? []), [detail]);
  const nonMembers = employees.filter((e) => !memberIds.has(e.id));

  // ---------------------------------------------------------------- daftar grup (expanded / rail / drawer)
  const groupButton = (g: ChatGroup, inDrawer = false) => (
    <button
      key={g.id}
      type="button"
      aria-current={detail?.group.id === g.id ? "true" : undefined}
      onClick={() => {
        setListDrawerOpen(false);
        navigate(`/groups/${g.id}`);
        // Tombol pilihan ter-unmount bersama drawer; fokus dipulihkan ke tombol daftar di header.
        if (inDrawer) restoreFocusSoon(listToggleRef);
      }}
      className={cx("w-full rounded-[14px] px-3 py-2.5 text-left", detail?.group.id === g.id ? "bg-surface shadow-sm" : "hover:bg-surface/60")}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-base font-semibold text-ink">{g.name}</span>
        {g.activeTasks > 0 && <Pill tone="accent">{g.activeTasks} aktif</Pill>}
      </span>
      <span className="mt-0.5 block truncate text-sm text-ink-2">{g.memberCount} anggota{g.lastMessage ? ` · ${g.lastMessage}` : ""}</span>
    </button>
  );

  // Drawer daftar digeser 92px: sidebar app (collapsed di <1280px) berada di atas stacking context main.
  const listExpanded = (inDrawer: boolean): ReactNode => (
    <aside
      ref={listPanelRef}
      id={inDrawer ? "grup-daftar-drawer" : "grup-daftar"}
      role={inDrawer ? "dialog" : undefined}
      aria-modal={inDrawer || undefined}
      aria-label="Daftar grup"
      className={cx(
        "flex min-h-0 flex-col rounded-lg",
        inDrawer
          ? "grup-drawer glass-strong fixed inset-y-3 left-[92px] z-50 w-[min(300px,calc(100vw-104px))]"
          : "glass-card w-[208px] shrink-0",
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-3">
        <h2 className="text-sm font-semibold text-ink">Daftar grup</h2>
        {inDrawer ? (
          <IconButton ref={drawerCloseRef} size="sm" label="Tutup daftar grup" onClick={closeListDrawer}>
            <X className="size-4" aria-hidden />
          </IconButton>
        ) : (
          <IconButton
            ref={listCollapseRef}
            size="sm"
            label="Ciutkan daftar grup"
            aria-expanded={!listCollapsed}
            aria-controls="grup-daftar"
            onClick={() => preserveReading(() => {
              setListCollapsed(true);
              restoreFocusSoon(railExpandRef);
            })}
          >
            <PanelLeftClose className="size-4" aria-hidden />
          </IconButton>
        )}
      </div>
      <div className="scroll-area min-h-0 flex-1 overflow-y-auto p-2 pt-1">
        {groups.map((g) => groupButton(g, inDrawer))}
      </div>
      <div className="border-t border-line p-2">
        <Button className="w-full" icon={<Plus className="size-4" />} onClick={openCreating}>
          Grup Baru
        </Button>
      </div>
    </aside>
  );

  const listRail = (): ReactNode => (
    <aside ref={listPanelRef} id="grup-daftar" aria-label="Daftar grup" className="glass-card flex w-[68px] shrink-0 flex-col items-center gap-2 rounded-lg py-2">
      <IconButton
        ref={railExpandRef}
        label="Buka daftar grup"
        aria-expanded={!listCollapsed}
        aria-controls="grup-daftar"
        onClick={() => preserveReading(() => {
          setListCollapsed(false);
          restoreFocusSoon(listCollapseRef);
        })}
      >
        <PanelLeft className="size-5" aria-hidden />
      </IconButton>
      <IconButton label="Grup Baru" variant="secondary" onClick={openCreating}>
        <Plus className="size-5" aria-hidden />
      </IconButton>
      <div className="h-px w-10 bg-line" aria-hidden />
      <div className="scroll-area flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto px-1">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-label={g.name}
            aria-current={detail?.group.id === g.id ? "true" : undefined}
            title={g.name}
            onClick={() => navigate(`/groups/${g.id}`)}
            className={cx(
              "relative flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold",
              detail?.group.id === g.id ? "bg-ink text-on-ink" : "bg-surface text-ink-2 shadow-sm hover:text-ink",
            )}
          >
            {g.name.trim().charAt(0).toUpperCase() || "G"}
            {g.activeTasks > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs font-semibold text-white" aria-label={`${g.activeTasks} tugas aktif`}>
                {g.activeTasks}
              </span>
            )}
          </button>
        ))}
      </div>
    </aside>
  );

  // ---------------------------------------------------------------- inspector bertab
  const onTabKeyDown = (e: ReactKeyboardEvent, index: number) => {
    const last = INSPECTOR_TABS.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (e.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    setTab(INSPECTOR_TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  const tabPanel = (id: InspectorTab, children: ReactNode): ReactNode => (
    <div
      key={id}
      role="tabpanel"
      id={`grup-tabpanel-${id}`}
      aria-labelledby={`grup-tab-${id}`}
      hidden={tab !== id}
      className="scroll-area min-h-0 flex-1 overflow-y-auto p-4"
    >
      {children}
    </div>
  );

  const inspector = (inDrawer: boolean): ReactNode => (
    <aside
      ref={inspectorPanelRef}
      id="grup-inspector"
      role={inDrawer ? "dialog" : undefined}
      aria-modal={inDrawer || undefined}
      aria-label="Panel grup"
      onKeyDown={inDrawer ? undefined : (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        preserveReading(() => {
          setInspectorOpen(false);
          restoreFocusSoon(inspectorToggleRef);
        });
      }}
      className={cx(
        "flex min-h-0 flex-col rounded-lg",
        inDrawer
          ? tab === "swarm"
            ? "grup-drawer glass-strong fixed inset-y-3 right-3 z-50 w-[min(420px,94vw)]"
            : "grup-drawer glass-strong fixed inset-y-3 right-3 z-50 w-[min(340px,92vw)]"
          : tab === "swarm"
            ? "glass-card w-[360px] shrink-0"
            : "glass-card w-[280px] shrink-0",
      )}
    >
      <div className="flex items-center justify-between gap-2 px-4 pb-0 pt-3">
        <h2 className="text-base font-semibold text-ink">Panel Grup</h2>
        <IconButton
          ref={inDrawer ? drawerCloseRef : undefined}
          size="sm"
          label="Tutup panel grup"
          onClick={() => (inDrawer ? closeInspectorDrawer() : preserveReading(() => {
            setInspectorOpen(false);
            restoreFocusSoon(inspectorToggleRef);
          }))}
        >
          <X className="size-4" aria-hidden />
        </IconButton>
      </div>
      <div role="tablist" aria-label="Isi panel grup" data-grup-tabs className="mx-3 mt-2 flex flex-wrap gap-1 rounded-2xl bg-ink/5 p-1">
        {INSPECTOR_TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => { tabRefs.current[i] = el; }}
            type="button"
            role="tab"
            id={`grup-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`grup-tabpanel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKeyDown(e, i)}
            className={cx(
              "min-w-0 flex-1 basis-[30%] whitespace-nowrap rounded-full px-1.5 py-1.5 text-xs",
              tab === t.id ? "bg-surface font-semibold text-ink shadow-sm" : "font-medium text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
            {t.id === "tugas" && detail && detail.summary.active + detail.summary.blocked + detail.summary.review > 0 && (
              <span className="ml-1 text-xs font-semibold text-accent-ink">
                {detail.summary.active + detail.summary.blocked + detail.summary.review}
              </span>
            )}
          </button>
        ))}
      </div>

      {tabPanel("ringkasan", (
        <>
          <h3 className="text-base font-semibold text-ink">Papan Gotong Royong</h3>
          {detail ? (
            <>
              {(detail.workItems ?? []).slice(0, 3).map((w) => (
                <div key={w.id} className="mt-3 rounded-[12px] bg-surface p-2.5">
                  <p className="text-sm font-semibold text-ink">{w.title}</p>
                  <p className="text-xs text-ink-2">Pekerjaan: {w.status} · bukti {w.criteria.filter((c) => w.evidenceKinds.includes(c)).length}/{w.criteria.length} ({w.criteria.join(", ")}) · task DONE {w.doneTasks}/{w.taskCount} (aktivitas, bukan penyelesaian)</p>
                </div>
              ))}
              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.active}</div><div className="text-xs text-ink-2">Aktif</div></div>
                <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.done}</div><div className="text-xs text-ink-2">DONE</div></div>
                <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.failed}</div><div className="text-xs text-ink-2">Gagal</div></div>
                <div className="rounded-[12px] bg-surface p-2"><div className="text-lg font-semibold text-ink">{detail.summary.handoffs}</div><div className="text-xs text-ink-2">Handoff</div></div>
              </div>
              <p className="mt-2 text-center text-xs text-ink-2">{detail.summary.blocked} terhambat · {detail.summary.review} menunggu review</p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {detail.members.map((m) => {
                  const stats = detail.summary.members.find((x) => x.employeeId === m.employeeId);
                  return (
                    <li key={m.employeeId}>
                      <span className="flex min-w-0 items-center gap-2">
                        <EmployeeAvatar avatar={m.avatar} size={24} />
                        <span className="truncate text-sm font-medium text-ink">{shortMemberName(m)}</span> <span className="truncate text-xs text-ink-2">{m.employeeName}</span>
                      </span>
                      <span className="block pl-8 text-xs text-ink-2">{stats?.active ?? 0} aktif · {stats?.done ?? 0} DONE · {stats?.failed ?? 0} gagal</span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : <p className="mt-2 text-sm text-ink-2">Pilih grup untuk melihat ringkasan.</p>}
        </>
      ))}


      {tabPanel("swarm", (
        <>
          <h3 className="text-base font-semibold text-ink">Papan SWARM</h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">
            Lima employee = kepala swarm, sub-agen terdaftar per kepala, Otak Bersama folder SWARM Vault Proyek Redy.
            {detail?.swarm?.runtimeProven
              ? " Status naik dari bukti balasan kepala (dispatched/selesai + marker)."
              : " Runtime paralel employee belum terbukti — Menunggu runtime sampai ada bukti dispatched/selesai."}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Mode SWARM">
            {(Object.keys(SWARM_MODES) as SwarmMode[]).map((m) => (
              <button key={m} type="button" aria-pressed={swarmMode === m} onClick={() => setSwarmMode(m)}
                className={cx("min-w-0 flex-1 whitespace-nowrap rounded-full px-2 py-1.5 text-xs font-medium", swarmMode === m ? "bg-ink text-on-ink" : "bg-ink/5 text-ink-2 hover:text-ink")}>
                {SWARM_MODES[m].label} {SWARM_MODES[m].perEmployee}·{SWARM_MODES[m].total}
              </button>
            ))}
          </div>
          <textarea value={swarmGoal} onChange={(e) => setSwarmGoal(e.target.value)} rows={3}
            placeholder="Tujuan SWARM dari Redy…" aria-label="Tujuan SWARM"
            className="mt-2 w-full resize-none rounded-[12px] border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={!detail || !swarmGoal.trim() || !!detail.group.frozenAt} onClick={() => {
              if (!detail) return;
              if (swarmMode === "besar" && !window.confirm("Mode SWARM Besar: 8 sub-agen/employee, total maks 40. Hanya atas perintah eksplisit Redy. Lanjutkan?")) return;
              void call<GroupDetail>("group.swarm", { id: detail.group.id, text: swarmGoal.trim(), mode: swarmMode, confirmLarge: swarmMode === "besar", clientRequestId: requestId() })
                .then((d) => { setDetail(d); setSwarmGoal(""); }).catch(() => undefined);
            }}>Mulai SWARM</Button>
            <Button size="sm" disabled={!detail?.swarm?.run || detail.swarm.run.status !== "running"} onClick={() => {
              if (!detail) return;
              if (window.confirm("Bekukan SWARM? Semua kepala swarm dan sub-agen dihentikan.")) {
                void call<GroupDetail>("group.swarmFreeze", { id: detail.group.id }).then(setDetail).catch(() => undefined);
              }
            }}>Bekukan SWARM</Button>
          </div>
          {detail?.swarm?.run ? (
            <>
              <p className="mt-3 text-xs leading-relaxed text-ink-2">
                Run Mode {SWARM_MODES[detail.swarm.run.mode].label} · {detail.swarm.run.status === "running" ? "Berjalan" : detail.swarm.run.status === "frozen" ? "Dibekukan" : detail.swarm.run.status}
                {" "}· kuota {detail.swarm.run.perEmployeeQuota}/kepala, total maks {detail.swarm.run.totalQuota}
                {" "}· {detail.swarm.subagents.filter((x) => x.status === "selesai").length} selesai
                {" "}· {detail.swarm.subagents.filter((x) => x.status === "berjalan").length} berjalan
                {" "}· {detail.swarm.subagents.length} terdaftar
              </p>
              <p className="mt-1 line-clamp-3 break-words text-sm text-ink" title={detail.swarm.run.goal}>{detail.swarm.run.goal}</p>
              <ul className="mt-3 flex flex-col gap-2">
                {detail.members.map((m) => {
                  const subs = detail.swarm!.subagents.filter((x) => x.ownerEmployeeId === m.employeeId);
                  const headTasks = detail.tasks.filter((t) => t.employeeId === m.employeeId && t.workItemId === detail.swarm!.run!.workItemId);
                  const headBlockers = (detail.blockers ?? []).filter((b) => !b.resolvedAt && headTasks.some((t) => t.id === b.groupTaskId));
                  const headArtifacts = (detail.artifacts ?? []).filter((a) => a.workItemId === detail.swarm!.run!.workItemId && headTasks.some((t) => t.id === a.groupTaskId));
                  const done = subs.filter((x) => x.status === "selesai").length;
                  const running = subs.filter((x) => x.status === "berjalan").length;
                  const blocked = subs.filter((x) => x.status === "terhambat").length;
                  return (
                    <li key={m.employeeId}>
                      <details className="group rounded-[14px] bg-surface shadow-sm" open={running > 0 || blocked > 0}>
                        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden"
                          aria-label={`Sub-agen ${shortMemberName(m)}`}>
                          <EmployeeAvatar avatar={m.avatar} size={24} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-ink">{shortMemberName(m)}</span>
                            <span className="block truncate text-xs text-ink-2">
                              {done} selesai · {running} berjalan{blocked ? ` · ${blocked} terhambat` : ""} · kendala {headBlockers.length} · bukti {headArtifacts.length}
                            </span>
                          </span>
                          <Pill tone={done === subs.length && subs.length > 0 ? "ok" : blocked ? "danger" : running ? "accent" : "neutral"}>
                            {subs.length}/{detail.swarm!.run!.perEmployeeQuota}
                          </Pill>
                          <span aria-hidden className="text-xs text-ink-2 transition-transform group-open:rotate-90">›</span>
                        </summary>
                        <div className="px-3 pb-3">
                          <p className="text-xs text-ink-2">
                            Tugas kepala: {headTasks.length ? headTasks.map((t) => `${t.employeeTaskCode ?? ""} ${GROUP_TASK_LABEL[t.status]}`).join(", ") : "belum ada"}
                          </p>
                          <ul className="mt-2 flex flex-col gap-1.5">
                            {subs.map((sub) => (
                              <li key={sub.id} className="min-w-0 rounded-[10px] bg-ink/5 px-2.5 py-2">
                                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                  <span className="min-w-0 break-words text-xs font-semibold text-ink">{sub.name}</span>
                                  <Pill tone={sub.status === "selesai" ? "ok" : sub.status === "terhambat" || sub.status === "gagal" ? "danger" : sub.status === "dibekukan" || sub.status === "direncanakan" ? "neutral" : "attention"}>
                                    {SWARM_SUBAGENT_LABEL[sub.status]}
                                  </Pill>
                                  {sub.borrowedFromEmployeeId && <span className="text-xs text-ink-2">kuota pinjaman</span>}
                                </span>
                                <span className="mt-0.5 block break-words text-xs leading-relaxed text-ink-2">
                                  {sub.purpose}{sub.requiredEvidence ? ` · bukti wajib: ${sub.requiredEvidence}` : ""}
                                </span>
                                {sub.evidence && (
                                  <span className="mt-0.5 block break-words text-xs leading-relaxed text-ink-2">Bukti: {sub.evidence}</span>
                                )}
                              </li>
                            ))}
                            {subs.length === 0 && <li className="text-xs text-ink-2">Belum ada sub-agen terdaftar.</li>}
                          </ul>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-2">Belum ada run SWARM. Pilih mode, tulis tujuan, lalu Mulai SWARM — atau kirim perintah <code>SWARM aman: tujuan</code> di composer.</p>
          )}
        </>
      ))}

      {tabPanel("tugas", (
        <>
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
        </>
      ))}

      {tabPanel("kendala", (
        <>
          <h3 className="text-base font-semibold text-ink">Papan Kendala</h3>
          {(detail?.blockers ?? []).length === 0 ? <p className="mt-2 text-sm text-ink-2">Tidak ada kendala tercatat.</p> : (
            <ul className="mt-3 flex flex-col gap-2.5">
              {detail!.blockers.map((b) => (
                <li key={b.groupTaskId} className="rounded-[14px] bg-surface p-3 shadow-sm">
                  <p className="text-sm font-semibold text-ink">{b.employeeName}{b.resolvedAt ? " · teratasi" : " · aktif"}</p>
                  <p className="mt-1 break-words text-sm text-danger-ink">{b.blocker}</p>
                  <p className="text-xs text-ink-2">Tindak lanjut: {b.followUpOwner ?? "-"}</p>
                  {b.evidence && <p className="mt-1 text-xs text-ink-2">Bukti: {b.evidence}</p>}
                  {!b.resolvedAt && (
                    <Button size="sm" className="mt-2" onClick={() => {
                      const evidence = window.prompt("Bukti kendala teratasi:");
                      if (evidence) void call<GroupDetail>("group.resolveBlocker", { groupTaskId: b.groupTaskId, evidence }).then(setDetail).catch(() => undefined);
                    }}>Tandai Teratasi</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ))}

      {tabPanel("bukti", (
        <>
          <h3 className="text-base font-semibold text-ink">Bukti & Artefak</h3>
          {(detail?.workItems ?? []).map((w) => (
            <div key={w.id} className="mt-3 rounded-[14px] bg-surface p-3 shadow-sm">
              <p className="text-sm font-semibold text-ink">{w.title}</p>
              <p className="text-xs text-ink-2">Status {w.status} · kriteria: {w.criteria.map((c) => `${w.evidenceKinds.includes(c) ? "✓" : "○"} ${c}`).join(" · ")}</p>
              {w.status !== "done" && (
                <Button size="sm" className="mt-2" onClick={() => void call<GroupDetail>("group.completeWorkItem", { workItemId: w.id }).then(setDetail).catch(() => undefined)}>Tandai Pekerjaan Selesai</Button>
              )}
            </div>
          ))}
          <ul className="mt-3 flex flex-col gap-2">
            {(detail?.artifacts ?? []).map((a) => (
              <li key={a.id} className="rounded-[12px] bg-surface p-2.5">
                <p className="text-sm font-medium text-ink">[{a.kind}] {a.name}</p>
                <p className="text-xs text-ink-2">oleh {a.createdBy} · {time(a.createdAt)}</p>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-xs text-ink-2">{a.content}</pre>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-col gap-2 border-t border-line pt-3">
            <TextInput value={artifactName} onChange={(e) => setArtifactName(e.target.value)} placeholder="Nama artefak/patch" />
            <TextInput value={artifactKind} onChange={(e) => setArtifactKind(e.target.value)} placeholder="Jenis: patch/commit/test/screenshot/review/field" />
            <textarea value={artifactContent} onChange={(e) => setArtifactContent(e.target.value)} rows={4} placeholder="Tempel patch/diff/log/tautan bukti" className="resize-none rounded-[12px] border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
            <Button size="sm" variant="primary" disabled={!artifactName.trim() || !artifactContent.trim() || !detail} onClick={() => {
              if (!detail) return;
              void call<GroupDetail>("group.addArtifact", { id: detail.group.id, name: artifactName, kind: artifactKind, content: artifactContent, workItemId: detail.workItems?.[0]?.id })
                .then((d) => { setDetail(d); setArtifactName(""); setArtifactContent(""); }).catch(() => undefined);
            }}>Lampirkan Artefak</Button>
          </div>
        </>
      ))}

      {tabPanel("anggota", (
        <>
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
                  <span className="block truncate text-sm font-semibold text-ink">{shortMemberName(m)}</span>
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
        </>
      ))}

      {tabPanel("aturan", (
        <>
          <h3 className="text-base font-semibold text-ink">Aturan Workflow</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>Prioritas masalah terpenting dulu; yang tidak relevan ditunda.</li>
            <li>Setiap employee bekerja sesuai role; kendala dilaporkan spesifik dengan dampak dan bukti.</li>
            <li>Juno mandor mengoordinasikan dan memverifikasi; tim menyelesaikan bagian masing-masing.</li>
            <li>Status: Prioritas → CLAIM → Bekerja → Terhambat/Menunggu review → DONE/Gagal.</li>
            <li>Selesai berarti masalah inti tertuntaskan, bukti/test ada, review bila relevan, risiko sisa dicatat.</li>
          </ul>
        </>
      ))}
    </aside>
  );

  return (
    <div className="flex h-full flex-col px-5 pt-5">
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
              <TextInput ref={creatingNameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tim Muse" />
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
        <div className="relative mt-4 flex min-h-0 flex-1 gap-3 pb-5">
          {mode !== "narrow" && (listCollapsed ? listRail() : listExpanded(false))}

          {/* Timeline + composer: kolom dominan, konten dibatasi 880px di tengah. */}
          <section data-grup-timeline className="glass-card flex min-h-0 min-w-0 flex-1 flex-col rounded-lg">
            {detail ? (
              <>
                <header className="flex items-start gap-2 border-b border-line px-4 py-3">
                  {mode === "narrow" && (
                    <IconButton
                      ref={listToggleRef}
                      label="Buka daftar grup"
                      aria-expanded={listDrawerOpen}
                      aria-controls="grup-daftar-drawer"
                      onClick={() => setListDrawerOpen((v) => !v)}
                    >
                      <MessagesSquare className="size-5" aria-hidden />
                    </IconButton>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-md font-semibold text-ink">{detail.group.name}</h2>
                    <p className="truncate text-sm text-ink-2">{detail.group.description || `${detail.members.length} anggota`}</p>
                    <p className="mt-1 flex items-center gap-2 text-xs text-ink-2">
                      <span className="flex -space-x-1.5" aria-hidden>
                        {detail.members.slice(0, 5).map((m) => (
                          <EmployeeAvatar key={m.employeeId} avatar={m.avatar} size={20} className="ring-2 ring-surface" />
                        ))}
                      </span>
                      {detail.members.length} anggota · {detail.summary.active + detail.summary.blocked + detail.summary.review} tugas berjalan{detail.group.frozenAt ? " · DIBEKUKAN" : ""}
                    </p>
                  </div>
                  {detail.group.frozenAt ? (
                    <Button size="sm" variant="primary" onClick={() => void call<GroupDetail>("group.resume", { id: detail.group.id }).then(setDetail).catch(() => undefined)}>Resume Grup</Button>
                  ) : (
                    <Button size="sm" onClick={() => { if (window.confirm("Bekukan grup? Semua tugas aktif dihentikan dan tidak ada tugas/handoff baru sampai resume.")) void call<GroupDetail>("group.freeze", { id: detail.group.id }).then(setDetail).catch(() => undefined); }}>Bekukan Grup</Button>
                  )}
                  <Button size="sm" variant={tab === "swarm" && inspectorVisible ? "primary" : "secondary"} aria-label="Buka papan SWARM"
                    onClick={() => { setTab("swarm"); if (mode === "wide") setInspectorOpen(true); else setInspectorDrawerOpen(true); }}>
                    SWARM
                  </Button>
                  <Button
                    ref={inspectorToggleRef}
                    size="sm"
                    variant={inspectorVisible ? "primary" : "secondary"}
                    icon={<PanelRight className="size-4" aria-hidden />}
                    aria-expanded={inspectorVisible}
                    aria-controls="grup-inspector"
                    aria-label={inspectorVisible ? "Tutup panel grup" : "Buka panel grup"}
                    onClick={toggleInspector}
                  >
                    Panel
                  </Button>
                </header>


                {/* Beta.10 Subgrup Anggota: Semua Komunikasi + inbox per anggota (read-only). */}
                <nav aria-label="Subgrup anggota" className="grup-chip-row flex gap-1.5 overflow-x-auto border-b border-line px-4 py-2">
                  <button type="button" aria-pressed={!inboxMemberId} onClick={() => setInboxMemberId(null)}
                    className={cx("shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium", !inboxMemberId ? "bg-ink text-on-ink" : "bg-ink/5 text-ink-2 hover:text-ink")}>
                    Semua Komunikasi
                  </button>
                  {detail.members.map((m) => {
                    const stats = detail.summary.members.find((x) => x.employeeId === m.employeeId);
                    const on = inboxMemberId === m.employeeId;
                    return (
                      <button key={m.employeeId} type="button" aria-pressed={on} title={`${shortMemberName(m)} — ${m.employeeName}`}
                        onClick={() => { setInboxMemberId(on ? null : m.employeeId); setInboxSender("all"); setInboxDirection("all"); }}
                        className={cx("flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-medium", on ? "bg-ink text-on-ink" : "bg-ink/5 text-ink-2 hover:text-ink")}>
                        <EmployeeAvatar avatar={m.avatar} size={20} />
                        {shortMemberName(m)}
                        {(stats?.active ?? 0) > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-semibold text-white">{stats!.active}</span>}
                      </button>
                    );
                  })}
                </nav>
                {inboxMemberId && (() => {
                  const member = detail.members.find((m) => m.employeeId === inboxMemberId);
                  if (!member) return null;
                  const chip = (on: boolean) => cx("shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", on ? "bg-ink text-on-ink" : "bg-ink/5 text-ink-2 hover:text-ink");
                  return (
                    <div className="border-b border-line px-4 py-2" aria-label={`Filter inbox ${shortMemberName(member)}`}>
                      <p className="text-sm font-semibold text-ink">Inbox {shortMemberName(member)} <span className="font-normal text-ink-2">— siapa men-chat/menugaskan {shortMemberName(member)}, balasan & handoff-nya (read-only)</span></p>
                      <div className="grup-chip-row mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-1">
                        <button type="button" className={chip(inboxSender === "all")} aria-pressed={inboxSender === "all"} onClick={() => setInboxSender("all")}>Semua pengirim</button>
                        <button type="button" className={chip(inboxSender === "redy")} aria-pressed={inboxSender === "redy"} onClick={() => setInboxSender("redy")}>Dari Redy</button>
                        {detail.members.map((m) => (
                          <button key={m.employeeId} type="button" className={chip(inboxSender === m.employeeId)} aria-pressed={inboxSender === m.employeeId} onClick={() => setInboxSender(m.employeeId)}>Dari {shortMemberName(m)}</button>
                        ))}
                        <button type="button" className={chip(inboxSender === "system")} aria-pressed={inboxSender === "system"} onClick={() => setInboxSender("system")}>Dari Sistem</button>
                        <span className="mx-1 h-4 w-px shrink-0 bg-line" aria-hidden />
                        {([["all", "Semua arah"], ["masuk", "Masuk"], ["keluar", "Keluar"]] as const).map(([v, label]) => (
                          <button key={v} type="button" className={chip(inboxDirection === v)} aria-pressed={inboxDirection === v} onClick={() => setInboxDirection(v)}>{label}</button>
                        ))}
                        <input value={inboxQuery} onChange={(e) => setInboxQuery(e.target.value)} placeholder="Cari komunikasi…" aria-label="Cari komunikasi anggota"
                          className="ml-auto w-44 shrink-0 rounded-full border border-line-strong bg-surface px-3 py-1 text-sm text-ink placeholder:text-ink-3" />
                      </div>
                    </div>
                  );
                })()}

                <div className="relative min-h-0 flex-1">
                  <div
                    ref={scrollRef}
                    onScroll={onTimelineScroll}
                    role="log"
                    aria-label="Timeline grup"
                    className="scroll-area h-full overflow-y-auto px-4 py-4"
                  >
                    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-3">
                      {inboxMemberId ? (() => {
                        const member = detail.members.find((m) => m.employeeId === inboxMemberId);
                        if (!member) return null;
                        const entries = filterMemberInbox(buildMemberInbox(detail, inboxMemberId), { sender: inboxSender, direction: inboxDirection, query: inboxQuery });
                        if (!entries.length) return <p className="py-8 text-center text-sm text-ink-2">Tidak ada komunikasi {shortMemberName(member)} yang cocok dengan filter ini.</p>;
                        return entries.map((e) => {
                          const recipients = e.recipientIds.map((id) => { const r = detail.members.find((m) => m.employeeId === id); return r ? shortMemberName(r) : "Anggota"; });
                          const arrow = e.direction === "keluar" ? `${e.senderName} → ${recipients.length ? recipients.join(", ") : "Grup"}` : `${e.senderName} → ${shortMemberName(member)}`;
                          return (
                            <article key={e.key} data-inbox-entry className={cx("max-w-[85%] rounded-[16px] px-4 py-3", e.direction === "keluar" ? "self-end bg-ink text-on-ink" : "self-start bg-surface text-ink shadow-sm")}>
                              <div className={cx("flex flex-wrap items-center gap-2 text-xs font-semibold", e.direction === "keluar" ? "text-on-ink/80" : "text-ink-2")}>
                                <span>{arrow}</span>
                                <Pill tone={e.sourceType === "blocker" ? "danger" : e.sourceType === "artifact" ? "accent" : "neutral"}>{e.kindLabel}</Pill>
                                {e.status && <Pill tone={TONE[e.status]}>{GROUP_TASK_LABEL[e.status]}{e.taskCode ? ` · ${e.taskCode}` : ""}</Pill>}
                                <time className="ml-auto shrink-0 font-normal opacity-70">{time(e.createdAt)}</time>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap break-words text-base leading-relaxed">{e.body}</p>
                            </article>
                          );
                        });
                      })() : detail.messages.map((m) => {
                        const sender = detail.members.find((member) => member.employeeId === m.senderEmployeeId);
                        return (
                          <article key={m.id} className={cx("max-w-[85%] rounded-[16px] px-4 py-3", m.kind === "user" ? "self-end bg-ink text-on-ink" : "self-start bg-surface text-ink shadow-sm")}>
                            <div className={cx("flex items-center gap-2 text-xs font-semibold", m.kind === "user" ? "text-on-ink/80" : "text-ink-2")}>
                              {sender && <EmployeeAvatar avatar={sender.avatar} size={22} />}
                              <span className="min-w-0">
                                <span className="block truncate">{sender ? shortMemberName(sender) : m.senderName}</span>
                                {sender && <span className="block truncate font-normal opacity-80">@{sender.employeeHandle}</span>}
                              </span>
                              {m.kind === "employee" && <Pill tone="ok">Anggota</Pill>}
                              <time className="ml-auto shrink-0 font-normal opacity-70">{time(m.createdAt)}</time>
                            </div>
                            <p className="mt-1 whitespace-pre-wrap break-words text-base leading-relaxed">{m.body}</p>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                  {hasNew && (
                    <button
                      type="button"
                      onClick={scrollToBottom}
                      className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink px-3.5 py-2 text-sm font-medium text-on-ink shadow-pop hover:bg-ink/90"
                    >
                      <ArrowDown className="size-4" aria-hidden />
                      Pesan baru
                    </button>
                  )}
                </div>

                <div className="border-t border-line px-4 py-3">
                  <div className="mx-auto w-full max-w-[880px]">
                    <div className="grup-chip-row mb-2 flex gap-1.5 overflow-x-auto pb-1" aria-label="Tag anggota">
                      <button type="button" className="shrink-0 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-on-ink" onClick={() => appendMention("all")}>@all</button>
                      {detail.members.map((m) => {
                        const alias = mentionAliases(m)[0] ?? m.employeeHandle;
                        return (
                          <button
                            key={m.employeeId}
                            type="button"
                            className="shrink-0 whitespace-nowrap rounded-full bg-ink/5 px-2.5 py-1 text-xs font-medium text-ink-2 hover:bg-ink/10 hover:text-ink"
                            onClick={() => appendMention(alias)}
                          >
                            {shortMemberName(m)}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className="shrink-0 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-on-ink"
                        onClick={() => setDraft("Prioritas: tinggi\nMasalah inti: \nHasil/bukti selesai: \n@juno rencanakan dan bagi tugas sesuai role. Fokus masalah terpenting dulu; laporkan BLOCKED bila ada kendala.")}
                      >
                        Template workflow
                      </button>
                    </div>
                    <div className="flex items-end gap-2">
                      <textarea
                        ref={composerRef}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void send();
                          }
                        }}
                        rows={2}
                        placeholder="Tulis perintah gotong royong… contoh: @juno bagi tugas, @baxter UI, @pepper API, @merlin review, @pax dokumentasi"
                        aria-label="Pesan grup"
                        className="max-h-32 min-h-11 flex-1 resize-none overflow-y-auto rounded-[14px] border border-line-strong bg-surface px-3 py-2.5 text-base text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      />
                      <Button variant="primary" loading={sending} disabled={!draft.trim()} icon={<Send className="size-4" />} onClick={() => void send()}>
                        Kirim
                      </Button>
                    </div>
                    {draft.trim() && parseGroupMentions(draft, detail.members).length > 0 && (
                      <p className="mt-1.5 text-xs font-medium text-ink-2">Tugas akan dibuat untuk: {parseGroupMentions(draft, detail.members).map((m) => shortMemberName(m)).join(", ")}</p>
                    )}
                    <p className="mt-1.5 text-xs text-ink-3">
                      Enter kirim · Shift+Enter baris baru · @all memanggil semua anggota. Employee handoff dengan baris @handle: tugas.
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <Empty icon={<Users className="size-6" />} title="Pilih grup" body="Pilih grup di sebelah kiri atau buat grup baru." />
            )}
          </section>

          {mode === "wide" && inspectorOpen && inspector(false)}

          {(listDrawerOpen || inspectorDrawerOpen) && (
            <div
              aria-hidden
              className="fixed inset-0 z-40 bg-scrim"
              onClick={() => {
                if (inspectorDrawerOpen) closeInspectorDrawer();
                else closeListDrawer();
              }}
            />
          )}
          {mode === "narrow" && listDrawerOpen && listExpanded(true)}
          {mode !== "wide" && inspectorDrawerOpen && inspector(true)}
        </div>
      )}
    </div>
  );
}
