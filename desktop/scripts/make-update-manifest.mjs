import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Builds the fork update manifest published as latest.json in a GitHub Release.
// Usage:
// node scripts/make-update-manifest.mjs --version 2.1.1-beta.5 --date 2026-12-20 \
//   --windows release/Muse4AI-2.1.1-beta.5-Setup-win-x64.exe \
//   --android release/Muse4AI-Android-Operator-0.3.0.apk \
//   --android-version 0.3.0 --android-version-code 3 --out release/latest.json

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const need = (name) => {
  const value = args.get(name);
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};

const version = need("--version");
const date = need("--date");
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error("Invalid --version");
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid --date");

const repo = "redyrn/muse4ai";
const tag = `v${version}`;
const asset = (file) => {
  const bytes = fs.statSync(file).size;
  const sha256 = createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
  return {
    url: `https://github.com/${repo}/releases/download/${tag}/${path.basename(file)}`,
    sha256,
    bytes,
  };
};

const windowsFile = need("--windows");
if (path.basename(windowsFile) !== `Muse4AI-${version}-Setup-win-x64.exe`) throw new Error("Windows asset name must match the version");

const androidFile = args.get("--android");
const androidVersion = args.get("--android-version");
const androidVersionCodeRaw = args.get("--android-version-code");
const hasAnyAndroid = !!(androidFile || androidVersion || androidVersionCodeRaw);
let android;
if (hasAnyAndroid) {
  const aFile = need("--android");
  const aVersion = need("--android-version");
  const aCode = Number(need("--android-version-code"));
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(aVersion)) throw new Error("Invalid --android-version");
  if (!Number.isInteger(aCode) || aCode < 1) throw new Error("Invalid --android-version-code");
  if (path.basename(aFile) !== `Muse4AI-Android-Operator-${aVersion}.apk`) throw new Error("Android asset name must match the Android version");
  android = { version: aVersion, versionCode: aCode, ...asset(aFile) };
}

const manifest = {
  version,
  date,
  page: `https://github.com/${repo}/releases/tag/${tag}`,
  notes: [
    {
      en: "Fork release: Server Login, Android Operator, and in-app updates directly from redyrn/muse4ai. Data, sessions, and Android pairing are preserved when updating over the previous version.",
      vi: "Bản fork: Server Login, Android Operator và cập nhật trong app trực tiếp từ redyrn/muse4ai. Dữ liệu, phiên đăng nhập và ghép nối Android được giữ nguyên khi cài đè bản trước.",
    },
  ],
  windows: asset(windowsFile),
  ...(android ? { android } : {}),
};

const out = need("--out");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(android ? `Wrote ${out} for ${tag} / Android ${android.version} (${android.versionCode})` : `Wrote ${out} for ${tag} (windows-only)`);
