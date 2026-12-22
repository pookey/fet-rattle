// Keeping generations from filling the server's disk, which other programs may share. FET writes its files to a temporary
// folder while it runs (hundreds of MB for the largest examples), and the app keeps them in the database afterwards.
// So a generation starts only with enough free space in both places, and its files are stored compressed.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { existsSync, statfsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export const LOW_DISK = "The server is short of disk space, so no generation can start now. Please try again later, or tell the person who runs the app.";
export const LOW_DISK_FILES = "The server was short of disk space, so only the files the app needs were kept of FET's files: its timetable can still be opened and kept.";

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
