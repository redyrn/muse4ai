import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// P0 UI/UX Grup Chat — kontrak layout/interaksi layar Grup (frontend saja).
// Test statis atas sumber Groups.tsx: memastikan struktur P0 ada dan kontrak data grup tidak berubah.
// Bukti visual/perilaku datang dari screenshot + harness Chromium (di luar repo).

const src = fs.readFileSync(path.join(__dirname, "../src/renderer/screens/Groups.tsx"), "utf8");
const styles = fs.readFileSync(path.join(__dirname, "../src/renderer/styles.css"), "utf8");

describe("P0 Grup Chat UI/UX", () => {
  it("timeline dominan: kolom flex-1, konten dibatasi 880px, daftar 208px, inspector 280px", () => {
    expect(src).toContain("data-grup-timeline");
    expect(src).toContain("min-w-0 flex-1 flex-col");
    expect(src).toContain("max-w-[880px]");
    expect(src).toContain("w-[208px]");
    expect(src).toContain("w-[280px]");
  });

  it("daftar grup bisa diciutkan jadi rail 68px tanpa kehilangan Grup Baru", () => {
    expect(src).toContain("w-[68px]");
    expect(src).toContain('label="Buka daftar grup"');
    expect(src).toContain('label="Ciutkan daftar grup"');
    expect(src).toContain('label="Grup Baru"');
    expect(src).toContain("aria-expanded={!listCollapsed}");
    expect(src).toContain('aria-controls="grup-daftar"');
  });

  it("inspector tepat 4 tab: Ringkasan | Tugas | Anggota | Aturan, isi existing dipindah", () => {
    for (const label of ["Ringkasan", "Tugas", "Anggota", "Aturan"]) expect(src).toContain(`label: "${label}"`);
    expect(src.match(/label: "(Ringkasan|Tugas|Anggota|Aturan)"/g)).toHaveLength(4);
    for (const heading of ["Papan Gotong Royong", "Kartu Tugas", "Aturan Workflow"]) expect(src).toContain(heading);
    expect(src).toContain("Tambah"); // Tambah anggota tetap di tab Anggota
    expect(src).toContain('role="tablist"');
    expect(src).toContain('role="tab"');
    expect(src).toContain('role="tabpanel"');
    expect(src).toContain("aria-selected={tab === t.id}");
  });

  it("responsif: inspector inline >=1280px, drawer 900-1279px, satu kolom + drawer <900px", () => {
    expect(src).toContain('matchMedia("(min-width: 1280px)")');
    expect(src).toContain('matchMedia("(min-width: 900px)")');
    expect(src).toContain('mode === "wide" && inspectorOpen');
    expect(src).toContain('mode !== "wide" && inspectorDrawerOpen');
    expect(src).toContain('mode === "narrow" && listDrawerOpen');
    expect(src).toContain('mode !== "narrow"');
  });

  it("aksesibilitas: toggle aria-expanded/controls, Esc menutup overlay, label Bahasa Indonesia", () => {
    expect(src).toContain("aria-expanded={inspectorVisible}");
    expect(src).toContain('aria-controls="grup-inspector"');
    expect(src).toContain('aria-controls="grup-daftar-drawer"');
    expect(src).toContain('e.key !== "Escape"');
    expect(src).toContain('"Tutup panel grup"');
    expect(src).toContain('"Buka panel grup"');
  });

  it("auto-scroll kondisional + tombol Pesan baru, posisi baca dipertahankan saat panel toggle", () => {
    expect(src).toContain("nearBottomRef");
    expect(src).toContain("NEAR_BOTTOM_PX");
    expect(src).toContain("Pesan baru");
    expect(src).toContain("preserveReading");
    expect(src).not.toContain("scrollIntoView"); // pola lama: selalu lompat ke bawah
  });

  it("composer ringkas: chip mention satu baris scroll horizontal, Enter kirim, Shift+Enter baris baru", () => {
    expect(src).toContain("grup-chip-row");
    expect(src).toContain("overflow-x-auto");
    expect(styles).toContain(".grup-chip-row");
    expect(src).toContain('e.key === "Enter" && !e.shiftKey');
    expect(src).toContain("rows={2}");
  });

  it("kontrak data grup tidak berubah dan tidak ada backend baru", () => {
    for (const cmd of ["group.list", "group.detail", "group.create", "group.send", "group.addMembers", "group.cancelTask"]) {
      expect(src).toContain(`"${cmd}"`);
    }
    expect(src).not.toContain("localStorage");
    expect(src).not.toContain("sessionStorage");
  });
});
