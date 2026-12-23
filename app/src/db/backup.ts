// Backups of the SQLite database, and restoring one. A backup is SQLite's own online copy (taken while the app runs, with
// every committed change up to that moment), then checked with integrity_check before it counts. The oldest are deleted
// beyond a number kept. FET's files of generations that aren't published are left out of the copy. Restoring checks the copy
// the same way, keeps the database it replaces, and must run with the app stopped (README, "Backups").
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import Database from "better-sqlite3";
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";

const NAME = /^fet-(\d{8}-\d{6})\.db$/;

/** The backups in a folder, newest first. */
export function listBackups(dir: string): { file: string; at: Date; bytes: number }[] {
  if (!existsSync(dir)) return [];
  const out: { file: string; at: Date; bytes: number }[] = [];
  for (const f of readdirSync(dir)) {
    const m = NAME.exec(f);
    if (!m) continue;
    const s = m[1];
    const at = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15)));
    out.push({ file: path.join(dir, f), at, bytes: statSync(path.join(dir, f)).size });
  }
  out.sort((a, b) => b.at.getTime() - a.at.getTime());
  return out;
}

/** Fails unless SQLite finds the file whole and the app's tables in it. */
export function checkDatabase(file: string) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const r = db.pragma("integrity_check", { simple: true });
    if (r !== "ok") throw new Error(`${path.basename(file)} is damaged: ${String(r)}`);
    const tables = new Set((db.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map((t) => t.name));
    for (const t of ["orgs", "people", "timetables", "revisions"]) if (!tables.has(t)) throw new Error(`${path.basename(file)} has no ${t} table: not this app's database`);
  } finally {
    db.close();
  }
}

/** Takes a backup now, checks it, and deletes the oldest beyond `keep`. Returns the new file. */
export async function backUp(dbFile: string, dir: string, keep: number, now = new Date()): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(dir, `fet-${stamp}.db`);
  const partial = file + ".partial";
  const src = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    await src.backup(partial);
  } finally {
    src.close();
  }
  try {
    // A plain single file: the copy is in WAL mode like its source, which would leave -wal and -shm files beside it.
    const copy = new Database(partial);
    copy.pragma("journal_mode = DELETE");
    // FET's files of each generation are left out, but for a published one: they are most of the database, a backup is kept
    // for each of many days, and generating again with the recorded seeds gives them back. Kept timetables are revisions, which
    // stay; so do the generations' placements and seeds.
    const hasFiles = copy.prepare("select 1 from sqlite_master where type = 'table' and name = 'job_files'").get();
    if (hasFiles) {
      copy.exec("delete from job_files where job_id not in (select published_job_id from timetables where published_job_id is not null)");
      copy.exec("vacuum");
    }
    copy.close();
    checkDatabase(partial);
  } catch (e) {
    for (const f of [partial, partial + "-wal", partial + "-shm"]) rmSync(f, { force: true });
    throw e;
  }
  renameSync(partial, file);
  const all = listBackups(dir);
  for (let i = keep; i < all.length; i++) rmSync(all[i].file, { force: true });
  return file;
}

/** Replaces the database with a backup, after checking the backup. The database replaced is kept beside it as
 * NAME.before-restore-STAMP, with its WAL files, so a restore can itself be undone. Run it with the app stopped. */
export function restore(backupFile: string, dbFile: string, now = new Date()): string | null {
  checkDatabase(backupFile);
  let kept: string | null = null;
  if (existsSync(dbFile)) {
    // Folds the WAL into the file first, so what is kept is whole.
    const db = new Database(dbFile);
    db.pragma("wal_checkpoint(TRUNCATE)");
    db.close();
    kept = `${dbFile}.before-restore-${now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}`;
    renameSync(dbFile, kept);
    for (const ext of ["-wal", "-shm"]) if (existsSync(dbFile + ext)) rmSync(dbFile + ext);
  }
  mkdirSync(path.dirname(dbFile), { recursive: true });
  copyFileSync(backupFile, dbFile + ".restoring");
  renameSync(dbFile + ".restoring", dbFile);
  return kept;
}

/** Backs up when the newest backup is older than `hours`, now and every hour after. Errors are logged, never fatal: the app
 * keeps working, and the log says why there is no backup. */
export function scheduleBackups(dbFile: string, dir: string, keep: number, hours: number, log: (s: string) => void = console.log) {
  const due = async () => {
    try {
      const newest = listBackups(dir)[0];
      if (newest && Date.now() - newest.at.getTime() < hours * 3600e3) return;
      const f = await backUp(dbFile, dir, keep);
      log(`backup: ${path.basename(f)} (${Math.round(statSync(f).size / 1024)} KB), checked`);
    } catch (e) {
      log(`backup FAILED: ${(e as Error).message}`);
    }
  };
  void due();
  return setInterval(due, 3600e3);
}
