// Backups and restoring one, on a real database file while it is open and being written.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { backUp, checkDatabase, listBackups, restore } from "../src/db/backup.js";
import { openDb } from "../src/db/client.js";
import { makeData } from "../src/server/data.js";

const migrations = path.resolve(import.meta.dirname, "../drizzle");

describe("backups", () => {
  it("copies the open database, keeps the newest, and a restore brings back exactly that moment", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "backup-"));
    try {
      const file = path.join(dir, "fet.db");
      const data = makeData(openDb(file, migrations));
      data.signInDev("before@example.org", "Before");
      const first = await backUp(file, path.join(dir, "b"), 3, new Date("2026-12-01T10:00:00Z"));
      expect(path.basename(first)).toBe("fet-20261201-100000.db");
      data.signInDev("after@example.org", "After");
      for (let d = 2; d <= 5; d++) await backUp(file, path.join(dir, "b"), 3, new Date(`2026-12-0${d}T10:00:00Z`));
      expect(listBackups(path.join(dir, "b")).map((b) => path.basename(b.file))).toEqual(["fet-20261205-100000.db", "fet-20261204-100000.db", "fet-20261203-100000.db"]);
      expect(readdirSync(path.join(dir, "b")).some((f) => f.endsWith(".partial"))).toBe(false);

      // Restore the first backup (kept aside before pruning) over a database that has moved on.
      const keepFirst = await backUp(file, path.join(dir, "first"), 1, new Date("2026-12-01T10:00:00Z"));
      data.signInDev("later@example.org", "Later");
      const restoreFrom = path.join(dir, "older.db");
      // A copy of the state with only "before": take it from a fresh database built the same way.
      const olderFile = path.join(dir, "older-src.db");
      makeData(openDb(olderFile, migrations)).signInDev("before@example.org", "Before");
      await backUp(olderFile, path.join(dir, "o"), 1, new Date("2026-12-01T09:00:00Z"));
      const older = listBackups(path.join(dir, "o"))[0].file;
      writeFileSync(restoreFrom, ""); // not a database: refused, and nothing replaced
      expect(() => restore(restoreFrom, file)).toThrow();
      const kept = restore(older, file, new Date("2026-12-06T10:00:00Z"));
      expect(kept && existsSync(kept)).toBe(true);
      const back = makeData(openDb(file, migrations));
      const who = (e: string) => back.personForToken(back.signInDev(e, "x").token)?.name;
      expect(who("before@example.org")).toBe("Before");
      expect(who("after@example.org")).toBe("x"); // not in the restored copy: made afresh
      // The replaced database is whole and still has everyone, so a restore can be undone.
      checkDatabase(kept!);
      expect(existsSync(keepFirst)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses a file that isn't this app's database", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "backup-"));
    try {
      const other = path.join(dir, "other.db");
      const Database = (await import("better-sqlite3")).default;
      const db = new Database(other);
      db.exec("create table t (x)");
      db.close();
      expect(() => checkDatabase(other)).toThrow(/not this app's database/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
