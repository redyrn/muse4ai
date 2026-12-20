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

  it("keyboard: drawer modal dengan focus trap Tab/Shift+Tab yang melingkar di drawer teratas", () => {
    // Kedua drawer (daftar + inspector) berdialog modal; panel inline bukan dialog.
    expect(src.match(/role=\{inDrawer \? "dialog" : undefined\}/g)).toHaveLength(2);
    expect(src.match(/aria-modal=\{inDrawer \|\| undefined\}/g)).toHaveLength(2);
    expect(src).toContain("DRAWER_FOCUSABLE");
    expect(src).toContain('if (e.key !== "Tab") return;');
    // Shift+Tab di elemen pertama / fokus di luar drawer -> elemen terakhir; Tab di terakhir -> pertama.
    expect(src).toContain("e.shiftKey && (active === first");
    expect(src).toContain("!e.shiftKey && (active === last");
    expect(src).toContain("!panel.contains(active)");
    expect(src).toContain("inspectorDrawerOpen ? inspectorPanelRef.current : listPanelRef.current");
  });

  it("keyboard: pemulihan fokus toggle rail, tutup inspector inline, resize dari drawer, pilihan grup dari drawer", () => {
    // Collapse -> fokus tombol expand di rail; expand -> fokus tombol collapse di daftar.
    expect(src).toContain("ref={listCollapseRef}");
    expect(src).toContain("ref={railExpandRef}");
    expect(src).toContain("restoreFocusSoon(railExpandRef)");
    expect(src).toContain("restoreFocusSoon(listCollapseRef)");
    // Tutup inspector inline (X maupun Esc dari dalam panel) -> fokus tombol Panel.
    expect(src.match(/restoreFocusSoon\(inspectorToggleRef\)/g)?.length).toBeGreaterThanOrEqual(2);
    // Pilihan grup dari drawer daftar -> fokus tombol daftar di header.
    expect(src).toContain("if (inDrawer) restoreFocusSoon(listToggleRef)");
    // Resize melewati breakpoint saat fokus di panel: zona fokus terakhir dipulihkan ke toggle mode baru.
    expect(src).toContain("focusZoneRef");
    expect(src).toContain("prevModeRef");
    expect(src).toContain('mode === "narrow" ? listToggleRef : listCollapsed ? railExpandRef : listCollapseRef');
    // Pemulihan hanya bila fokus benar-benar hilang ke body, tidak merebut fokus yang masih hidup.
    expect(src).toContain("active === document.body");
  });

  it("kontrak data grup tidak berubah dan tidak ada backend baru", () => {
    for (const cmd of ["group.list", "group.detail", "group.create", "group.send", "group.addMembers", "group.cancelTask"]) {
      expect(src).toContain(`"${cmd}"`);
    }
    expect(src).not.toContain("localStorage");
    expect(src).not.toContain("sessionStorage");
  });
});

describe("Tab Panel Grup beta.13", () => {
  it("semua 7 tab wrap terlihat, tidak terpotong scroll horizontal tersembunyi", () => {
    for (const label of ["Ringkasan", "SWARM", "Tugas", "Kendala", "Bukti", "Anggota", "Aturan"]) {
      expect(src).toContain(`label: "${label}"`);
    }
    expect(src).toContain("data-grup-tabs");
    expect(src).toContain("flex flex-wrap gap-1 rounded-2xl");
    expect(src).toContain("basis-[30%]");
    expect(src).not.toContain('aria-label="Isi panel grup" data-grup-tabs className="grup-chip-row');
  });
});

describe("Papan SWARM beta.12", () => {
  it("panel SWARM lebih lebar, kartu kepala dapat dilipat, bukti status tampil", () => {
    expect(src).toContain('tab === "swarm"');
    expect(src).toContain("w-[360px]");
    expect(src).toContain("w-[min(420px,94vw)]");
    expect(src).toContain("<details");
    expect(src).toContain("Sub-agen ${shortMemberName(m)}");
    expect(src).toContain("sub.evidence");
    expect(src).toContain("line-clamp-3");
  });
});
