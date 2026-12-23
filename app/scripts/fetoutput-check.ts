// Checks the settings for FET's files (src/engine/fetoutput.ts) against FET 7.14.1 itself.
//  1. Against its source: every option fet-cl reads in its loop over the arguments (src/cl/fetcl.cpp, main) is in the list or
//     left out on purpose, and each one's default is the one the source implies: an option FET turns on only with "true" is off
//     by default, one it turns off only with "false" is on.
//  2. Against fet-cl (the image of app/Dockerfile's `app` target): on a made-up timetable with something for every option
//     (long names, codes, comments, a break, a teacher not available, two lessons at the same time, a virtual room, subgroups
//     out of order), fet-cl writes the same files with every default given as with none; and other files for each change
//     from a default, on its own or on top of every other choice turned on.
//   npx tsx scripts/fetoutput-check.ts [--image timetabler:local] [--jobs 4]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { FET_LANGUAGES } from "../src/engine/fetlang.js";
import { OUTPUT_OPTIONS, type OutputSettings } from "../src/engine/fetoutput.js";
import { emptyModel, type Entity, type FetModel } from "../src/translator/model.js";
import { writeFet } from "../src/translator/write.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const opt = (name: string, d: string) => (process.argv.indexOf(name) > 0 ? process.argv[process.argv.indexOf(name) + 1] : d);
const IMAGE = opt("--image", "timetabler:local");
const JOBS = Number(opt("--jobs", "4"));
const problems: string[] = [];

// ---- 1. the source
const LEFT_OUT = new Set([
  "inputfile", "outputdir", "timelimitseconds", "timetablehtmllevel" /* the old name of htmllevel */,
  "randomseedx", "randomseedy", "randomseeds10", "randomseeds11", "randomseeds12", "randomseeds20", "randomseeds21", "randomseeds22",
  "warnsubgroupswiththesameactivities", "warnifusingactivitiesnotfixedtimefixedspacevirtualroomsrealrooms",
  "warnifusingmaxhoursdailywithlessthan100percentweight", "warnifusinggroupactivitiesininitialorder", "verbose",
  "exportcsv" /* always on: the app keeps FET's CSV files */, "overwritecsv" /* each run writes to a new folder */,
]);
const src = readFileSync(path.join(ROOT, "upstream/fet-7.14.1/src/cl/fetcl.cpp"), "utf8");
const found = new Map<string, string>();
const re = /(?:s\.left\(\d+\)=="--|s\.startsWith\("--)([a-z0-9]+)=?"\)?\)?\{?\s*([\s\S]*?)(?=\n\t\t\telse|\n\t\t\t\/\/|\n\t\t\t\n)/g;
const loop = src.slice(src.indexOf('if(s.left(12)=="--inputfile=")'), src.indexOf("unrecognizedOptions.append(s);"));
for (const m of loop.matchAll(re)) found.set(m[1], m[2]);
const mine = new Map(OUTPUT_OPTIONS.map((o) => [o.flag, o]));
for (const [flag, body] of found) {
  if (LEFT_OUT.has(flag)) continue;
  const o = mine.get(flag);
  if (!o) {
    problems.push(`fet-cl reads --${flag}, which the app neither offers nor leaves out on purpose`);
    continue;
  }
  if (flag === "language") {
    // fet-cl takes a language from its list (initLanguagesSet), which scripts/fetlang-check.ts checks in each language.
    const codes = o.choices!.map((c) => c.value).sort().join(",");
    if (codes !== [...FET_LANGUAGES].sort().join(",")) problems.push(`--language: the app offers ${codes}, fet-cl takes ${FET_LANGUAGES.join(",")}`);
  } else if (typeof o.default === "boolean") {
    const implied = /"false"\)|=="false"/.test(body) ? true : /"true"\)|=="true"/.test(body) ? false : null;
    if (implied !== o.default) problems.push(`--${flag}: the app's default is ${o.default}, FET's source implies ${implied}`);
  } else if (o.choices) {
    for (const c of o.choices) if (c.value !== o.default && typeof c.value === "string" && !body.includes(`"${c.value}"`)) problems.push(`--${flag}: FET doesn't read "${c.value}"`);
  }
}
for (const flag of mine.keys()) if (!found.has(flag)) problems.push(`the app offers --${flag}, which fet-cl doesn't read`);
console.log(`- source: fet-cl reads ${found.size} options; the app offers ${mine.size}, leaves out ${LEFT_OUT.size}`);

// ---- 2. fet-cl itself
function madeUp(): FetModel {
  const m = emptyModel();
  m.institution = "Made-up school";
  m.days = [
    { name: "Mon", longName: "Monday" },
    { name: "Tue", longName: "Tuesday" },
    { name: "Wed", longName: "Wednesday" },
  ];
  m.hours = ["1", "2", "3", "4"].map((h, i) => ({ name: h, longName: `${8 + i}:00` }));
  const e = (name: string, longName: string, code: string): Entity => ({ name, longName, code, comments: `About ${name}` });
  m.subjects = [e("Maths", "Mathematics", "MA"), e("Art", "Art and design", "AR")];
  m.activityTags = [{ ...e("Lab", "Laboratory", "LB"), printable: true }, { ...e("Alpha", "Alpha tag", "AL"), printable: true }];
  m.teachers = [{ ...e("Ann", "Ann Example", "AE"), behavior: "", target: 0, qualified: [] }, { ...e("Bob", "Bob Example", "BE"), behavior: "", target: 0, qualified: [] }];
  const set = (level: 0 | 1 | 2, name: string, below: string[]) => ({ ...e(name, `${name} long`, name.slice(0, 2).toUpperCase()), level, number: 10, below, categories: [], permanent: false, separator: " " });
  m.studentsSets = [set(0, "Y1", ["G1"]), set(1, "G1", ["Zeta", "Alpha"]), set(2, "Zeta", []), set(2, "Alpha", [])];
  m.years = ["Y1"];
  m.buildings = [e("Main", "Main building", "MB")];
  m.rooms = [
    { ...e("R1", "Room one", "R1C"), building: "Main", capacity: 30, virtual: false, sets: [] },
    { ...e("R2", "Room two", "R2C"), building: "Main", capacity: 30, virtual: false, sets: [] },
    { ...e("V", "Virtual room", "VC"), building: "", capacity: 30, virtual: true, sets: [["R1"], ["R2"]] },
  ];
  const act = (id: number, subject: string, teachers: string[], students: string[], tags: string[], duration = 1) => ({ id, groupId: 0, teachers, subject, tags, students, duration, totalDuration: duration, number: null, active: true, comments: "" });
  m.activities = [act(1, "Maths", ["Ann"], ["Zeta"], ["Lab"], 2), act(2, "Art", ["Bob"], ["Alpha"], ["Lab"]), act(3, "Art", ["Ann"], ["Zeta"], ["Alpha"]), act(4, "Maths", ["Bob"], ["Alpha"], []), act(5, "Maths", ["Bob"], ["G1"], ["Alpha"])];
  const c = (type: string, values: Record<string, unknown>) => ({ type, weight: 100 as const, active: true, comments: "", values: values as FetModel["timeConstraints"][number]["values"] });
  m.timeConstraints = [
    c("BasicCompulsoryTime", {}),
    c("BreakTimes", { Slots: [{ day: 2, hour: 3 }] }),
    c("TeacherNotAvailableTimes", { Teacher: "Ann", Slots: [{ day: 0, hour: 0 }] }),
    c("ActivitiesSameStartingTime", { ActivityIds: [2, 3] }),
  ];
  m.spaceConstraints = [
    c("BasicCompulsorySpace", {}),
    c("ActivityPreferredRoom", { ActivityId: 1, Room: "V", RealRooms: [], PermanentlyLocked: false }),
    c("ActivityPreferredRoom", { ActivityId: 2, Room: "R1", RealRooms: [], PermanentlyLocked: false }),
    c("ActivityPreferredRoom", { ActivityId: 3, Room: "R2", RealRooms: [], PermanentlyLocked: false }),
    c("ActivityPreferredRoom", { ActivityId: 4, Room: "R2", RealRooms: [], PermanentlyLocked: false }),
    c("ActivityPreferredRoom", { ActivityId: 5, Room: "R1", RealRooms: [], PermanentlyLocked: false }),
  ];
  return m;
}

const SEEDS = ["--randomseeds10=1", "--randomseeds11=2", "--randomseeds12=3", "--randomseeds20=4", "--randomseeds21=5", "--randomseeds22=6"];
const work = mkdtempSync(path.join(os.tmpdir(), "fetoutput-"));
mkdirSync(path.join(work, "in"));
writeFileSync(path.join(work, "in", "x.fet"), writeFet(madeUp()));

/** Every file under a folder, with the lines that hold the time it was written left out. */
function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d).sort()) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (!p.includes(`${path.sep}logs${path.sep}`)) out.push(`== ${path.relative(dir, p)}\n` + readFileSync(p, "utf8").split("\n").filter((l) => !/(generated|Generated|written|Written|on \d{4}|\d{1,2}:\d{2}:\d{2}| at \d)/.test(l)).join("\n"));
    }
  };
  walk(dir);
  return out.join("\n");
}

let n = 0;
async function fetcl(settings: OutputSettings): Promise<string> {
  const name = `run${n++}`;
  const args = Object.entries(settings).map(([k, v]) => `--${k}=${v}`);
  let stdout = "";
  try {
    stdout = (await run("docker", ["run", "--rm", "--network", "none", "--user", String(process.getuid?.() ?? 0), "-e", "LANG=C.UTF-8", "--entrypoint", "fet-cl", "-v", `${work}:/w`, IMAGE,
      "--inputfile=/w/in/x.fet", `--outputdir=/w/${name}`, "--timelimitseconds=30", "--exportcsv=true", ...SEEDS, ...args], { maxBuffer: 1 << 26 })).stdout;
  } catch (e) {
    problems.push(`fet-cl failed with ${args.join(" ")}: ${(e as { stdout?: string }).stdout?.slice(-300)}`);
  }
  const s = snapshot(path.join(work, name));
  if (/Unrecognized option/.test(stdout)) problems.push(`fet-cl didn't know ${args.join(" ")}`);
  rmSync(path.join(work, name), { recursive: true, force: true });
  return s;
}

async function pool<T>(items: T[], f: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: JOBS }, async () => {
    while (i < items.length) await f(items[i++]);
  }));
}

const other = (o: (typeof OUTPUT_OPTIONS)[number]) => (o.choices ? o.choices.find((c) => c.value !== o.default)!.value : !o.default);
const defaults: OutputSettings = Object.fromEntries(OUTPUT_OPTIONS.map((o) => [o.flag, o.default]));
// Every choice that adds something on: the true ones, the highest HTML level but colours, and the CSV's other choices.
const allOn: OutputSettings = Object.fromEntries(OUTPUT_OPTIONS.map((o) => [o.flag, o.choices ? (o.flag === "htmllevel" ? 6 : o.default) : o.fixed ? o.default : true]));
const [none, given, onBase] = await Promise.all([fetcl({}), fetcl(defaults), fetcl(allOn)]);
if (!none.includes("== timetables/x/x_activities.xml")) problems.push("the made-up timetable wasn't solved");
if (none !== given) problems.push("fet-cl wrote other files with every default given than with none");
console.log(`- fet-cl: every default given writes the same ${none.split("\n== ").length} files as none`);
const changed: string[] = [];
const unchanged: string[] = [];
await pool(OUTPUT_OPTIONS.filter((o) => !o.fixed), async (o) => {
  const alone = await fetcl({ [o.flag]: other(o) });
  let differs = alone !== none;
  if (!differs) {
    const flipped = typeof o.default === "boolean" ? { ...allOn, [o.flag]: false } : { ...allOn, [o.flag]: other(o) };
    differs = (await fetcl(flipped)) !== onBase;
  }
  (differs ? changed : unchanged).push(o.flag);
});
console.log(`- fet-cl: ${changed.length} of ${changed.length + unchanged.length} changes write other files`);
for (const f of unchanged) problems.push(`--${f}: no change in FET's files on the made-up timetable`);
rmSync(work, { recursive: true, force: true });
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("fet output: all passed");
