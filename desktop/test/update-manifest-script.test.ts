import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseManifest, UPDATE_MANIFEST_URL } from "../src/shared/updates";

describe("fork update manifest script", () => {
  it("writes a manifest the app accepts, with real asset checksums", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m4-manifest-"));
    const windows = path.join(dir, "Muse4AI-2.1.1-beta.5-Setup-win-x64.exe");
    const android = path.join(dir, "Muse4AI-Android-Operator-0.3.0.apk");
    fs.writeFileSync(windows, Buffer.alloc(1_200_000, 3));
    fs.writeFileSync(android, Buffer.alloc(1_100_000, 4));
    const out = path.join(dir, "latest.json");
    execFileSync(process.execPath, [
      path.resolve(__dirname, "../scripts/make-update-manifest.mjs"),
      "--version", "2.1.1-beta.5",
      "--date", "2026-12-20",
      "--windows", windows,
      "--android", android,
      "--android-version", "0.3.0",
      "--android-version-code", "3",
      "--out", out,
    ]);
    const raw = JSON.parse(fs.readFileSync(out, "utf8"));
    expect(raw.windows.sha256).toBe(createHash("sha256").update(fs.readFileSync(windows)).digest("hex").toUpperCase());
    expect(raw.android.sha256).toBe(createHash("sha256").update(fs.readFileSync(android)).digest("hex").toUpperCase());
    expect(parseManifest(raw, UPDATE_MANIFEST_URL).ok).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
