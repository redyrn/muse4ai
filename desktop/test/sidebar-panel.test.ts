import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTINGS_VALIDATORS } from "../src/shared/ipc";

// Regression beta.11: panel sidebar tidak menutup ke kiri di PC Redy (screenshot 2026-12-20 19.55).
// Akar masalah: SETTINGS_VALIDATORS tidak punya sidebarCollapsed sehingga settings.set ditolak main
// dan call quiet menelan errornya; tombol juga tertutup drag region TitleBar.
const app = readFileSync(new URL("../src/renderer/App.tsx", import.meta.url), "utf8");
const chrome = readFileSync(new URL("../src/renderer/components/Chrome.tsx", import.meta.url), "utf8");

describe("beta.11 panel sidebar utama", () => {
  it("validator settings menerima sidebarCollapsed boolean", () => {
    expect(SETTINGS_VALIDATORS.sidebarCollapsed).toBeDefined();
    expect(SETTINGS_VALIDATORS.sidebarCollapsed.safeParse(true).success).toBe(true);
    expect(SETTINGS_VALIDATORS.sidebarCollapsed.safeParse(false).success).toBe(true);
    expect(SETTINGS_VALIDATORS.sidebarCollapsed.safeParse("ya").success).toBe(false);
  });

  it("tombol panel tidak tertutup drag region dan keyboard accessible", () => {
    expect(chrome).toContain('className="no-drag relative z-40"');
    expect(chrome).toContain("aria-expanded={!collapsed}");
    expect(chrome).toContain('aria-controls="sidebar-utama"');
    expect(chrome).toContain('collapsed ? "w-[72px] items-center" : "w-[264px]"');
  });

  it("klik toggle optimistis, menang atas auto-rail <1280, dan persisten", () => {
    expect(app).toContain("sidebarManual ?? (width < 1280 || sidebarCollapsed)");
    expect(app).toContain("setSidebarManual(next)");
    expect(app).toContain('key: "sidebarCollapsed", value: next');
    expect(app).toContain("collapsed={sidebarFolded} onToggle={toggleSidebar}");
  });
});
