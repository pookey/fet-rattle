// Checks that the app reads FET's files in each of FET's languages (src/engine/fetlang.ts) as it reads them in English.
//  1. src/engine/fetlang.json is what FET 7.14.1's translations give (scripts/fetlang-table.ts --check).
//  2. fet-cl (the image of app/Dockerfile's `app` target, with FET's translations built in) runs in every language on three
//     timetables, with the same seeds:
//     - FET's small Danish example, solved: the soft conflicts (how many, the total, the list's length), the seeds before and
//       after, the warnings FET gives and the activities XML are as in English;
//     - a timetable FET refuses (oracle/cases/impossible_teacher_never_available.fet): its error messages, as many as in English;
//     - a block-planning example stopped after a few seconds: what FET says about the difficult activities, against the
//       numbers in each line of the file (since FET stops on the clock, the run isn't the same as the English one).
//     Each language's soft conflicts list must also be in that language where FET has the words for it.
//   npx tsx scripts/fetlang-check.ts [--image timetabler:local] [--jobs 4] [--langs de,ja]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { FET_LANGUAGES, SOFT_LIST, variants } from "../src/engine/fetlang.js";
import { readDifficult, readFetMessages, readSeeds, readSoftConflicts } from "../src/translator/results.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const opt = (name: string, d: string) => (process.argv.indexOf(name) > 0 ? process.argv[process.argv.indexOf(name) + 1] : d);
const IMAGE = opt("--image", "timetabler:local");
const JOBS = Number(opt("--jobs", "4"));
const LANGS = opt("--langs", FET_LANGUAGES.join(",")).split(",");
const problems: string[] = [];
const say = (s: string) => console.log("- " + s);

// ---- 1. the table
try {
  await run("npx", ["tsx", path.join(import.meta.dirname, "fetlang-table.ts"), "--check"], { cwd: path.join(ROOT, "app") });
  say("src/engine/fetlang.json matches FET's translations");
} catch (e) {
  problems.push(String((e as { stdout?: string }).stdout ?? e).trim());
}

// ---- 2. fet-cl in each language
const CASES = {
  solved: { file: "upstream/fet-7.14.1/examples/FET-5-official/Denmark/small-school.fet", seconds: 60 },
  refused: { file: "oracle/cases/impossible_teacher_never_available.fet", seconds: 60 },
  stopped: { file: "upstream/fet-7.14.1/examples/FET-5-block-planning/by-Darren-McDonald/old/Blocks_anonymous_overflow.fet", seconds: 3 },
};
type Case = keyof typeof CASES;
const work = mkdtempSync(path.join(os.tmpdir(), "fetlang-"));
chmodSync(work, 0o777);
mkdirSync(path.join(work, "in"));
for (const [name, c] of Object.entries(CASES)) {
  const to = path.join(work, "in", `${name}.fet`);
  await run("cp", [path.join(ROOT, c.file), to]);
  chmodSync(to, 0o644);
}

async function fetCl(c: Case, lang: string) {
  const out = `/w/${c}-${lang}`;
  const args = ["run", "--rm", "--network", "none", "--entrypoint", "fet-cl", "-v", `${work}:/w`, IMAGE, `--inputfile=/w/in/${c}.fet`, `--outputdir=${out}`];
  args.push(`--timelimitseconds=${CASES[c].seconds}`, `--language=${lang}`);
  for (const [k, v] of [["10", 1], ["11", 2], ["12", 3], ["20", 4], ["21", 5], ["22", 6]]) args.push(`--randomseeds${k}=${v}`);
  const r = await run("docker", args, { maxBuffer: 1 << 26 }).catch((e) => e as { stdout: string });
  return r.stdout;
}

const tasks: [Case, string][] = [];
for (const lang of new Set(["en_US", ...LANGS])) for (const c of Object.keys(CASES) as Case[]) tasks.push([c, lang]);
const stdout = new Map<string, string>();
let next = 0;
await Promise.all(
  Array.from({ length: JOBS }, async () => {
    while (next < tasks.length) {
      const [c, lang] = tasks[next++];
      stdout.set(`${c}-${lang}`, await fetCl(c, lang));
    }
  }),
);
say(`fet-cl ran ${tasks.length} times: ${LANGS.length} languages and US English, on ${Object.keys(CASES).length} timetables`);

const read = (dir: string, f: string) => (existsSync(path.join(work, dir, f)) ? readFileSync(path.join(work, dir, f), "utf8") : null);
const tt = (c: Case, lang: string, suffix: string) => read(`${c}-${lang}`, `timetables/${c}/${c}_${suffix}`);
const log = (c: Case, lang: string, f: string) => read(`${c}-${lang}`, `logs/${f}`);

const english = {
  soft: readSoftConflicts(tt("solved", "en_US", "soft_conflicts.txt") ?? "")!,
  before: readSeeds(tt("solved", "en_US", "random_seed_before.txt") ?? ""),
  after: readSeeds(tt("solved", "en_US", "random_seed_after.txt") ?? ""),
  acts: tt("solved", "en_US", "activities.xml"),
  warnings: readFetMessages(log("solved", "en_US", "warnings.txt") ?? ""),
  errors: readFetMessages(log("refused", "en_US", "errors.txt") ?? ""),
};
if (!english.soft || !english.soft.list.length || !english.before || !english.acts || !english.warnings.length || !english.errors.length)
  problems.push(`US English: something to compare with is missing: ${JSON.stringify({ ...english, acts: !!english.acts })}`);
say(`US English: ${english.soft.broken} soft constraints broken, ${english.warnings.length} warnings, ${english.errors.length} errors`);

/** What difficult_activities.txt says, without knowing its language: the last number of the paragraph before the line of
 * dashes, and the second number of each line after the paragraph that follows it (FET's "No: n, Id: id (...)"). */
function plainDifficult(text: string) {
  const t = text.replace(/^\uFEFF/, "");
  const [head, body] = t.split("\n\n----------\n\n");
  const numbers = (s: string) => [...s.matchAll(/\d+/g)].map((m) => Number(m[0]));
  const lastLine = head.trim().split("\n").pop()!;
  const lines = body.split("\n\n").slice(1).join("\n\n").split("\n").filter((l) => l.trim() !== "");
  return { suspect: numbers(lastLine)[0] ?? null, chain: lines.map((l) => numbers(l)[1]) };
}

let languagesRead = 0;
for (const lang of LANGS) {
  const p0 = problems.length;
  const where = (s: string) => problems.push(`${lang}: ${s}`);
  for (const c of Object.keys(CASES) as Case[]) {
    const out = stdout.get(`${c}-${lang}`) ?? "";
    if (/Specified language is incorrect|Translation for specified language not loaded/.test(out)) where(`fet-cl didn't load the translation`);
  }
  // solved
  const softText = tt("solved", lang, "soft_conflicts.txt") ?? "";
  const soft = readSoftConflicts(softText, lang);
  if (!soft) where("the soft conflicts can't be read");
  else if (soft.broken !== english.soft.broken || soft.total !== english.soft.total || soft.list.length !== english.soft.list.length)
    where(`soft conflicts ${soft.broken} ${soft.total} ${soft.list.length}, in English ${english.soft.broken} ${english.soft.total} ${english.soft.list.length}`);
  const header = variants(SOFT_LIST, lang);
  if (lang !== "en_GB" && header.length > 1 && !softText.includes(header[1])) where("the soft conflicts list isn't in this language");
  if (JSON.stringify(readSeeds(tt("solved", lang, "random_seed_before.txt") ?? "")) !== JSON.stringify(english.before)) where("the seeds before differ");
  if (JSON.stringify(readSeeds(tt("solved", lang, "random_seed_after.txt") ?? "")) !== JSON.stringify(english.after)) where("the seeds after differ");
  if (tt("solved", lang, "activities.xml") !== english.acts) where("the activities XML differs");
  const warnings = readFetMessages(log("solved", lang, "warnings.txt") ?? "", lang);
  if (warnings.length !== english.warnings.length || warnings.some((w) => w === "")) where(`${warnings.length} warnings, in English ${english.warnings.length}`);
  // refused
  const errors = readFetMessages(log("refused", lang, "errors.txt") ?? "", lang);
  if (errors.length !== english.errors.length) where(`${errors.length} errors, in English ${english.errors.length}`);
  // stopped
  const dText = log("stopped", lang, "difficult_activities.txt");
  if (!dText) where("no difficult_activities.txt after the time limit");
  else {
    const d = readDifficult(dText, lang);
    const plain = plainDifficult(dText);
    if (d.suspect === null || d.chain.length === 0 || JSON.stringify(d) !== JSON.stringify(plain))
      where(`difficult activities ${JSON.stringify(d).slice(0, 120)}, in the file ${JSON.stringify(plain).slice(0, 120)}`);
  }
  if (problems.length === p0) languagesRead++;
}
say(`${languagesRead} of ${LANGS.length} languages read as in English`);
rmSync(work, { recursive: true, force: true });

if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("fetlang: all checks passed");
