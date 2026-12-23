// The trial behind sharing out teachers (docs/status/teacher-choice.md): in FET's own examples, every subject with several teachers has its
// lessons opened to all of them, with each teacher's own hours as their target. The lessons are shared out again, and FET is given
// the result. Compares, by whether FET places everything within the time limit: the example's own teachers ("own"), hours shared
// evenly without a look at anyone's times ("even"), the app's sharing out ("app"), and for those that fail, up to two more
// goes with the lessons FET couldn't place kept from their teacher ("again").
//
//   FET_CL=/path/to/fet-cl npx tsx scripts/share-trial.ts [--limit 20] [--files 40] [--only NAME] [--share 100]
//
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { choices, give, shareOut, withOptions } from "../src/edit/teacherchoice.js";
import { generate } from "../src/engine/fetcl.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { readDifficult } from "../src/translator/results.js";
import { writeFet } from "../src/translator/write.js";

const args = process.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const LIMIT = Number(opt("--limit", "20"));
const FILES = Number(opt("--files", "40"));
const SHARE = Number(opt("--share", "100"));
const ROOT = new URL("../../upstream/fet-7.14.1/examples", import.meta.url).pathname;
const SEEDS = [101, 202, 303, 404, 505, 606];

const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".fet") ? [path.join(d, e.name)] : []));

async function run(m: FetModel): Promise<{ solved: boolean; seconds: number; difficult: number[] }> {
  const workDir = mkdtempSync(path.join(os.tmpdir(), "share-"));
  const t0 = Date.now();
  try {
    const r = await generate({ fet: writeFet(m), baseName: "t", timeLimitSeconds: LIMIT, seeds: SEEDS, workDir, output: { htmllevel: 0 } });
    let difficult: number[] = [];
    try {
      const d = readDifficult(readFileSync(path.join(r.outDir, "logs", "difficult_activities.txt"), "utf8"));
      difficult = [...(d.suspect === null ? [] : [d.suspect]), ...d.chain.slice(-5)];
    } catch {
      /* it has none when it is solved */
    }
    return { solved: r.outcome === "solved", seconds: (Date.now() - t0) / 1000, difficult };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** The example with its lessons opened: subjects that two or more teachers teach alone, 2 to 6 of them. */
export function open(m: FetModel): FetModel {
  const by = new Map<string, Set<string>>();
  for (const a of m.activities) if (a.active && a.teachers.length === 1) by.set(a.subject, (by.get(a.subject) ?? new Set()).add(a.teachers[0]));
  const hours = new Map<string, number>();
  for (const a of m.activities) if (a.active) for (const t of a.teachers) hours.set(t, (hours.get(t) ?? 0) + a.duration);
  return {
    ...m,
    teachers: m.teachers.map((t) => ({ ...t, target: hours.get(t.name) ?? 0 })),
    activities: m.activities.map((a) => {
      const who = by.get(a.subject);
      const n = ((a.groupId || a.id) * 7919) % 100;
      if (!a.active || a.teachers.length !== 1 || !who || who.size < 2 || n >= SHARE) return a;
      const list = [...who];
      const i = list.indexOf(a.teachers[0]);
      return { ...a, comments: withOptions(a.comments, Array.from({ length: Math.min(6, list.length) }, (_, k) => list[(i + k) % list.length]).sort()) };
    }),
  };
}

async function one(file: string) {
  const text = readFileSync(file, "utf8");
  const read = readFet(text);
  if (!read.ok) return null;
  const m = open(read.model);
  const list = choices(m).filter((c) => !c.byHand);
  if (list.length < 5) return null;
  // An example whose lessons are mostly locked in place is a finished timetable: only its own teachers can fit it.
  if (m.timeConstraints.filter((c) => c.type === "ActivityPreferredStartingTime" && c.active && c.weight === 100).length > m.activities.length / 2) return null;
  const own = await run(m);
  if (!own.solved) return { file, own };
  const blank = give(m, list.map((c) => ({ id: c.id, teacher: null })));
  const even = await run(give(m, shareOut({ ...blank, timeConstraints: [] }, { again: true, seed: 1 }).given));
  const t0 = Date.now();
  const s = shareOut(blank, { again: true, seed: 1 });
  const ms = Date.now() - t0;
  const app = await run(give(m, s.given));
  let last = app;
  let teachers = give(m, s.given);
  let goes = 0;
  const avoid: { id: number; teacher: string }[] = [];
  while (!last.solved && goes < 2) {
    goes++;
    const now = new Map(choices(teachers).map((c) => [c.id, c]));
    for (const id of last.difficult) for (const c of now.values()) if (c.teacher && c.lessons.some((a) => a.id === id)) avoid.push({ id: c.id, teacher: c.teacher });
    teachers = give(m, shareOut(blank, { again: true, seed: 1 + goes, avoid }).given);
    last = await run(teachers);
  }
  return { file, own, even, app, again: last.solved, goes, choices: list.length, ms, problems: s.problems };
}

const files = walk(ROOT)
  .filter((f) => !opt("--only", "") || f.includes(opt("--only", "")))
  .filter((f) => statSync(f).size < 3_000_000 && /<Mode>Official|official/i.test(f + readFileSync(f, "utf8").slice(0, 2000)))
  .sort((a, b) => statSync(a).size - statSync(b).size);
const step = Math.max(1, Math.floor(files.length / FILES));
const queue = files.filter((_, i) => i % step === 0);
const totals = { tried: 0, own: 0, even: 0, app: 0, again: 0 };
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const r = await one(f);
      if (!r || !("app" in r)) continue;
      totals.tried++;
      totals.own++;
      totals.even += Number(r.even!.solved);
      totals.app += Number(r.app!.solved);
      totals.again += Number(r.again);
      console.log(`${path.basename(f).slice(0, 44).padEnd(44)} choices ${String(r.choices).padStart(4)} own ${r.own.seconds.toFixed(1)}s even ${r.even!.solved ? r.even!.seconds.toFixed(1) + "s" : "NO"} app ${r.app!.solved ? r.app!.seconds.toFixed(1) + "s" : "NO"}${r.goes ? ` after ${r.goes} more: ${r.again ? "yes" : "NO"}` : ""} (shared in ${r.ms} ms${r.problems!.length ? "; " + r.problems!.length + " problems: " + r.problems![0] : ""})`);
    }
  }),
);
console.log(totals);
