// Keeping generations from filling the server's disk, which other programs may share. FET writes its files to a temporary
// folder while it runs (hundreds of MB for the largest examples), and the app keeps them in the database afterwards.
// So a generation starts only with enough free space in both places, and its files are stored compressed.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { closeSync, existsSync, openSync, readSync, statfsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export const LOW_DISK = "The server is short of disk space, so no generation can start now. Please try again later, or tell the person who runs the app.";
export const LOW_DISK_FILES = "The server was short of disk space, so only the files the app needs were kept of FET's files: its timetable can still be opened and kept.";

export const TMP_FULL =
  "FET's files didn't fit in the server's temporary folder, so they were cut short and this timetable can't be read. Try a lower HTML level, or fewer of FET's files, in Settings for FET's files. The person who runs the app can give the temporary folder more room (FET_MIN_FREE_TMP_MB in the README).";

/** Left free in the temporary folder when FET ends: below this, it may have run out of room while writing. */
export const TMP_SLACK = 1024 * 1024;

/** The last bytes of a file, as text. */
function tail(file: string, n = 256): string {
  const size = statSync(file).size;
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(Math.min(n, size));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** Whether fet-cl's files of a run may have been cut short for lack of room: when it ended with less than TMP_SLACK free where it
 * wrote them, or when the files the app reads back don't end as FET ends them (TimetableExport::writeTimetableDataFile writes
 * "</fet>" last, and writeActivitiesTimetableXml "</Activities_Timetable>"). A write that fails for lack of room isn't fatal to
 * fet-cl: it notes it in logs/errors.txt, which may not fit either, and goes on, so its outcome alone doesn't tell. `stem` is
 * the folder's files' name (NAME in NAME_activities.xml). */
export function filesCutShort(workDir: string, timetableDir: string | null, stem: string, free: (dir: string) => number = freeBytes): boolean {
  if (free(workDir) < TMP_SLACK) return true;
  if (!timetableDir) return false;
  const acts = path.join(timetableDir, `${stem}_activities.xml`);
  if (!existsSync(acts) || !tail(acts).trimEnd().endsWith("</Activities_Timetable>")) return true;
  const fet = path.join(timetableDir, `${stem}_data_and_timetable.fet`);
  return existsSync(fet) && !tail(fet).trimEnd().endsWith("</fet>");
}

/** Free bytes for this program on the disk that holds `dir`, or the nearest folder above it that exists. */
export function freeBytes(dir: string): number {
  let d = path.resolve(dir);
  while (!existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  const s = statfsSync(d);
  return Number(s.bavail) * Number(s.bsize);
}

/** Whether the database's disk has at least `min` bytes free, and the temporary folder `minTmp`. 0 skips a check. */
export function enoughDisk(dbFile: string, min: number, minTmp: number, free: (dir: string) => number = freeBytes): boolean {
  return (min <= 0 || free(path.dirname(dbFile)) >= min) && (minTmp <= 0 || free(os.tmpdir()) >= minTmp);
}

/** A file's bytes as stored: gzip-compressed. FET's files are text (HTML, XML, CSV, .fet), which never starts with gzip's two
 * bytes, so files stored before compression came in are told apart by those (unpack). */
export function pack(data: Buffer): Buffer {
  return gzipSync(data, { level: 6 });
}

export function unpack(stored: Buffer): Buffer {
  return stored.length >= 2 && stored[0] === 0x1f && stored[1] === 0x8b ? gunzipSync(stored) : stored;
}

/** The files of a generation the app needs after it has ended (src/worker/main.ts, readResult, and "Keep this timetable"):
 * the placements, the soft conflicts, the seeds and FET's data-and-timetable file. The rest are FET's pages and lists. */
export function needed(file: string): boolean {
  return /_(activities\.xml|soft_conflicts\.txt|random_seed_before\.txt|random_seed_after\.txt|data_and_timetable\.fet)$/.test(file);
}
