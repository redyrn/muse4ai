import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, readSchemaVersion, SCHEMA_VERSION } from "../src/main/db";
import { defaultSettings, Repo } from "../src/main/repo";
import { sqlite } from "./helpers";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function storeAtV9(seed?: (db: import("node:sqlite").DatabaseSync) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-v10-"));
  dirs.push(dir);
  const file = path.join(dir, "store.sqlite");
  const backups = path.join(dir, "backups");
  const v9 = openDatabase(sqlite, file, backups, { targetVersion: 9 });
  seed?.(v9.db);
  v9.db.close();
  return { file, backups };
}

describe("store schema 9 → 10 Server Login defaults", () => {
  it("keeps a pre-v10 store with no API rows on the old off/local defaults", () => {
    const { file, backups } = storeAtV9();
    const v10 = openDatabase(sqlite, file, backups);
    expect(v10.migratedFrom).toBe(9);
    expect(readSchemaVersion(v10.db)).toBe(SCHEMA_VERSION); // v11 Grup Chat migrates on top of the v10 defaults
    expect(new Repo(v10.db).getSettings(defaultSettings("/lib"))).toMatchObject({
      apiEnabled: false,
      apiAccess: "local",
      apiDomainEnabled: false,
    });
    v10.db.close();
  });

  it("preserves saved API enablement without widening absent access to LAN", () => {
    const { file, backups } = storeAtV9((db) => {
      db.prepare("INSERT INTO settings(key,value) VALUES('apiEnabled','true')").run();
    });
    const v10 = openDatabase(sqlite, file, backups);
    expect(new Repo(v10.db).getSettings(defaultSettings("/lib"))).toMatchObject({
      apiEnabled: true,
      apiAccess: "local",
    });
    v10.db.close();
  });

  it("does not seed legacy rows into a genuinely fresh store", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-v10-fresh-"));
    dirs.push(dir);
    const fresh = openDatabase(sqlite, path.join(dir, "store.sqlite"), path.join(dir, "backups"));
    expect(fresh.migratedFrom).toBeNull();
    expect(new Repo(fresh.db).getSettings(defaultSettings("/lib"))).toMatchObject({
      apiEnabled: true,
      apiAccess: "lan",
      apiDomainEnabled: false,
    });
    fresh.db.close();
  });
});
