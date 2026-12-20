// SWARM Tim Muse (beta.11 fondasi) — pure shared rules/types (no Electron/Node imports).
// Lima employee persisten = kepala swarm; sub-agen sementara terdaftar per kepala.
// Runtime sub-agen employee BELUM terbukti: status awal jujur "menunggu_runtime",
// tidak ada klaim paralel nyata sampai gerbang runtime blueprint §9 lulus.

export type SwarmMode = "aman" | "normal" | "besar";
export type SwarmRunStatus = "running" | "frozen" | "done" | "failed";
export type SwarmSubagentStatus =
  | "direncanakan" | "menunggu_runtime" | "berjalan" | "terhambat"
  | "menunggu_pemeriksaan" | "selesai" | "gagal" | "dibekukan";

export const SWARM_MODES: Record<SwarmMode, { label: string; perEmployee: number; total: number; depth: number; needsConfirm: boolean }> = {
  aman: { label: "Aman", perEmployee: 3, total: 15, depth: 1, needsConfirm: false },
  normal: { label: "Normal", perEmployee: 5, total: 25, depth: 2, needsConfirm: false },
  besar: { label: "Besar", perEmployee: 8, total: 40, depth: 2, needsConfirm: true },
};

export const SWARM_SUBAGENT_LABEL: Record<SwarmSubagentStatus, string> = {
  direncanakan: "Direncanakan",
  menunggu_runtime: "Menunggu runtime",
  berjalan: "Berjalan",
  terhambat: "Terhambat",
  menunggu_pemeriksaan: "Menunggu pemeriksaan",
  selesai: "Selesai",
  gagal: "Gagal",
  dibekukan: "Dibekukan",
};

export interface SwarmRun {
  id: string;
  groupId: string;
  workItemId: string | null;
  mode: SwarmMode;
  goal: string;
  status: SwarmRunStatus;
  perEmployeeQuota: number;
  totalQuota: number;
  createdAt: number;
  updatedAt: number;
  frozenAt: number | null;
}

export interface SwarmSubagent {
  id: string;
  runId: string;
  groupId: string;
  ownerEmployeeId: string;
  ownerName: string;
  name: string;
  purpose: string;
  allowedFiles: string;
  requiredEvidence: string;
  status: SwarmSubagentStatus;
  borrowedFromEmployeeId: string | null;
  /** Bukti terakhir dari balasan kepala (marker/hasil), kosong bila belum ada. */
  evidence: string;
  createdAt: number;
  updatedAt: number;
}

export interface SwarmState {
  run: SwarmRun | null;
  subagents: SwarmSubagent[];
  /** Jujur sampai gerbang runtime lulus: sub-agen terdaftar, paralel belum terbukti. */
  runtimeProven: boolean;
}

export function isSwarmMode(v: unknown): v is SwarmMode {
  return v === "aman" || v === "normal" || v === "besar";
}

/**
 * Validasi kuota rata + pinjam kuota: tiap kepala boleh melewati kuota dasarnya
 * hanya bila total grup mode aktif tidak dilewati (selisihnya = pinjaman tercatat).
 */
export function validateSwarmQuota(
  allocations: readonly number[],
  mode: SwarmMode,
): { ok: boolean; total: number; borrowed: number; reason: string | null } {
  const spec = SWARM_MODES[mode];
  const total = allocations.reduce((a, b) => a + Math.max(0, b), 0);
  const borrowed = allocations.reduce((a, b) => a + Math.max(0, b - spec.perEmployee), 0);
  if (allocations.some((n) => !Number.isInteger(n) || n < 0)) {
    return { ok: false, total, borrowed, reason: "Alokasi sub-agen harus bilangan bulat >= 0" };
  }
  const slack = Math.max(0, spec.total - allocations.length * spec.perEmployee);
  if (borrowed > slack) {
    return { ok: false, total, borrowed, reason: `Pinjaman sub-agen ${borrowed} melewati kuota menganggur (${slack})` };
  }
  if (total > spec.total) {
    return { ok: false, total, borrowed, reason: `Total sub-agen ${total} melewati batas Mode ${spec.label} (${spec.total})` };
  }
  return { ok: true, total, borrowed, reason: null };
}

/** Perintah SWARM dari Redy di composer: `SWARM [aman|normal|besar]: tujuan`. */
export function parseSwarmCommand(text: string): { mode: SwarmMode; goal: string } | null {
  const m = /^\s*SWARM(?:\s+(aman|normal|besar))?\s*[:\-]?\s*([\s\S]+)$/i.exec(text.trim());
  if (!m) return null;
  const goal = m[2].trim();
  if (!goal) return null;
  return { mode: (m[1]?.toLowerCase() as SwarmMode | undefined) ?? "aman", goal };
}

export interface DeclaredSubagent {
  name: string;
  purpose: string;
  requiredEvidence: string;
}

/**
 * Kepala swarm mendaftarkan sub-agennya di balasan, satu baris per sub-agen:
 * `SUBAGEN: nama | tujuan spesifik | bukti wajib`.
 * Duplikat nama+tujuan dalam satu balasan runtuh jadi satu.
 */
export function parseDeclaredSubagents(text: string): DeclaredSubagent[] {
  const out: DeclaredSubagent[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*SUBAGEN\s*:\s*([^|]+?)\s*\|\s*([^|]+?)\s*(?:\|\s*(.+?)\s*)?$/i.exec(line);
    if (!m) continue;
    const name = m[1].trim().slice(0, 80);
    const purpose = m[2].trim().slice(0, 500);
    if (!name || !purpose) continue;
    const key = `${name.toLowerCase()}\n${purpose.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, purpose, requiredEvidence: (m[3] ?? "").trim().slice(0, 300) });
  }
  return out;
}

export interface SubagentEvidence {
  /** Nama sub-agen, atau "*" untuk kendala runtime yang berlaku ke semua sub-agen kepala itu. */
  name: string;
  status: "berjalan" | "selesai" | "terhambat";
  evidence: string;
}

/**
 * Bukti status sub-agen dari balasan kepala swarm. Jalur utama terstruktur:
 * `SUBAGEN-STATUS: nama | dispatched|selesai|terhambat | bukti/marker`.
 * Jalur lapangan (balasan bebas beta.11): baris yang menyebut nama sub-agen
 * bersama kata selesai/done/marker -OK = selesai; dispatched = berjalan;
 * `BLOCKED: ... runtime ...` = terhambat untuk semua sub-agen kepala itu.
 * Tanpa bukti seperti ini status tetap Menunggu runtime — tidak dikarang.
 */
export function parseSubagentEvidence(text: string, knownNames: readonly string[] = []): SubagentEvidence[] {
  const out: SubagentEvidence[] = [];
  const push = (name: string, status: SubagentEvidence["status"], evidence: string) => {
    const ev = evidence.trim().slice(0, 300);
    const prior = out.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
    const rank = { terhambat: 1, berjalan: 2, selesai: 3 } as const;
    if (prior >= 0 && rank[out[prior].status] >= rank[status]) return;
    if (prior >= 0) out.splice(prior, 1);
    out.push({ name, status, evidence: ev });
  };
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*SUBAGEN-STATUS\s*:\s*([^|]+?)\s*\|\s*(dispatched|berjalan|selesai|done|terhambat|blocked)\s*(?:\|\s*(.+?)\s*)?$/i.exec(line);
    if (m) {
      const raw = m[2].toLowerCase();
      push(m[1].trim(), raw === "selesai" || raw === "done" ? "selesai" : raw === "terhambat" || raw === "blocked" ? "terhambat" : "berjalan", m[3] ?? line);
      continue;
    }
    if (/^\s*BLOCKED\s*:.*runtime/i.test(line)) { push("*", "terhambat", line); continue; }
    for (const name of knownNames) {
      if (!name || !line.toLowerCase().includes(name.toLowerCase())) continue;
      if (/\b(selesai|done)\b|marker[^\n]*-OK\b|-OK\b/i.test(line)) push(name, "selesai", line);
      else if (/\b(dispatched|berjalan|bekerja paralel)\b/i.test(line)) push(name, "berjalan", line);
      else if (/\b(terhambat|blocked|gagal)\b/i.test(line)) push(name, "terhambat", line);
    }
  }
  return out;
}

/** Instruksi tugas kepala swarm: baca Otak Bersama, bagi maks kuota, laporkan terstruktur. */
export function swarmHeadInstruction(input: {
  goal: string;
  mode: SwarmMode;
  headName: string;
}): string {
  const spec = SWARM_MODES[input.mode];
  return [
    `SWARM Mode ${spec.label} — kamu kepala swarm-mu sendiri (kuota maks ${spec.perEmployee} sub-agen, total grup ${spec.total}, kedalaman rantai ${spec.depth}).`,
    `Tujuan SWARM dari Redy: ${input.goal}`,
    "",
    "Aturan SWARM Tim Muse:",
    "- Baca Otak Bersama Obsidian (folder SWARM di Vault Proyek Redy): Aturan SWARM, Kontrak Pekerjaan, Papan Pembagian Sub-Agen. Kalau chat dan Otak Bersama berbeda, Otak Bersama yang terakhir disetujui Redy/Juno yang berlaku.",
    `- Bagi bagianmu menjadi maks ${spec.perEmployee} sub-agen sementara. Kuota adalah hak maksimum, bukan kewajiban; kuota menganggur boleh dipinjam swarm lain lewat papan pembagian tanpa melewati total ${spec.total}.`,
    "- Daftarkan setiap sub-agen di balasanmu, satu baris persis: `SUBAGEN: nama | tujuan spesifik | bukti wajib`. Tanpa baris itu sub-agen dianggap tidak terdaftar.",
    "- Laporkan status tiap sub-agen dengan baris persis: `SUBAGEN-STATUS: nama | dispatched|selesai|terhambat | bukti/marker`. Status di Papan SWARM hanya naik dari baris bukti ini — selesai tanpa marker/bukti tidak dihitung.",
    "- Laporkan CLAIM di awal, kendala dengan `BLOCKED: kendala; dampak; bukti; bantuan`, dan DONE hanya dengan bukti nyata (commit/test/screenshot/artefak).",
    "- Pembagian berdasarkan kebutuhan di Otak Bersama, bukan terkunci label role; pemilik hasil dan pemeriksanya wajib jelas. Hasil swarm-mu diperiksa silang employee lain sebelum Juno mengintegrasikan.",
    "- Satu file hanya dipegang satu swarm pada satu waktu. Jangan menulis token/cookie/password/API key di chat, artefak, atau Otak Bersama.",
    "- Jujur soal runtime: bila kamu belum bisa menjalankan sub-agen paralel sungguhan, laporkan status Menunggu runtime dan kerjakan bagianmu sendiri — jangan mengklaim paralel yang tidak terjadi.",
    "- Dedup, anggaran tugas, dan Bekukan SWARM berlaku: tugas duplikat/loop dicegah sistem, pembekuan menghentikan semua kepala dan sub-agen.",
  ].join("\n");
}
