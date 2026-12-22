// W4p's acceptance check (PLAN.md): pupils and their classes. Made-up years of up to 300 pupils, each in a tutor group, a maths
// set and one class in each of three option blocks, entered through the app's API. Then:
//   1. every pupil is in exactly one subgroup, whose groups are exactly the pupil's classes;
//   2. every class's group holds exactly its pupils' subgroups, and the numbers of students add up (subgroup, class, year);
//   3. FET reads the exported file, and writes it back byte for byte (the `readwrite` image, as in W1);
//   4. the app generates a timetable, and no pupil has two activities at the same time.
// Then a pupil changes options, and 1 to 3 hold again.
//
//   npx tsx scripts/w4p-check.ts [--url http://localhost:8080] [--pupils 300] [--image fet-app-readwrite] [--timelimit 300]
//
// Pupils' names are made up ("Pupil 1"). Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and
// contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { FetModel } from "../src/translator/model.js";

const run = promisify(execFile);
const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const URL_ = opt("--url", "http://localhost:8080");
const PUPILS = Number(opt("--pupils", "300"));
const IMAGE = opt("--image", "fet-app-readwrite");
const TIMELIMIT = Number(opt("--timelimit", "300"));

/** A small seeded random number generator, so that every run makes the same school. */
let seed = 20261222;
const rnd = (n: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};

const YEARS = ["Y10", "Y11"];
const TUTOR = (y: string) => ["A", "B", "C", "D", "E", "F"].map((x) => `${y.slice(1)}${x}`);
const MATHS = (y: string) => [1, 2, 3, 4, 5].map((x) => `${y} Maths set ${x}`);
const BLOCKS = (y: string) => [
  ["French", "Spanish", "German", "Latin"].map((x) => `${y} ${x}`),
  ["History", "Geography", "Art", "Music"].map((x) => `${y} ${x}`),
  ["Computing", "Drama", "Business", "PE studies"].map((x) => `${y} ${x}`),
];

/** The school before pupils: years, their classes as groups, and lessons. Tutor groups have English and Science; maths sets have
 * Maths, all at once across a year's sets would be one block in real life, but FET may place them freely; each option class has
 * three periods. Each class has its own teacher, so that only the pupils' clashes constrain the timetable. */
function school(): string {
  const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const hours = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const teachers: string[] = [];
  const subjects = new Set<string>();
  const acts: string[] = [];
  let id = 0;
  const act = (teacher: string, subject: string, group: string, n: number) => {
    teachers.push(teacher);
    subjects.add(subject);
    for (let i = 0; i < n; i++) {
      id++;
      acts.push(`<Activity><Teacher>${esc(teacher)}</Teacher><Subject>${esc(subject)}</Subject><Students>${esc(group)}</Students><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>${id}</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments></Comments></Activity>`);
    }
  };
  let years = "";
  for (const y of YEARS) {
    const groups = [...TUTOR(y), ...MATHS(y), ...BLOCKS(y).flat()];
    years += `<Year><Name>${y}</Name><Number_of_Students>0</Number_of_Students><Comments></Comments>${groups.map((g) => `<Group><Name>${esc(g)}</Name><Number_of_Students>0</Number_of_Students><Comments></Comments></Group>`).join("")}</Year>`;
    for (const g of TUTOR(y)) {
      act(`Teacher of English ${g}`, "English", g, 4);
      act(`Teacher of Science ${g}`, "Science", g, 4);
    }
    for (const g of MATHS(y)) act(`Teacher of ${g}`, "Maths", g, 4);
    for (const g of BLOCKS(y).flat()) act(`Teacher of ${g}`, g.slice(y.length + 1), g, 3);
    act(`Head of ${y}`, "Assembly", y, 1);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<fet version="7.14.1">
<Mode>Official</Mode>
<Institution_Name>A made-up school</Institution_Name>
<Comments></Comments>
<Days_List><Number_of_Days>${days.length}</Number_of_Days>${days.map((d) => `<Day><Name>${d}</Name></Day>`).join("")}</Days_List>
<Hours_List><Number_of_Hours>${hours.length}</Number_of_Hours>${hours.map((h) => `<Hour><Name>${h}</Name></Hour>`).join("")}</Hours_List>
<Subjects_List>${[...subjects].map((s) => `<Subject><Name>${esc(s)}</Name><Comments></Comments></Subject>`).join("")}</Subjects_List>
<Activity_Tags_List></Activity_Tags_List>
<Teachers_List>${teachers.map((t) => `<Teacher><Name>${esc(t)}</Name><Target_Number_of_Hours>0</Target_Number_of_Hours><Qualified_Subjects></Qualified_Subjects><Comments></Comments></Teacher>`).join("")}</Teachers_List>
<Students_List>${years}</Students_List>
<Activities_List>${acts.join("")}</Activities_List>
<Buildings_List></Buildings_List>
<Rooms_List></Rooms_List>
<Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List>
<Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List>
</fet>
`;
}

let cookie = "";
async function call(method: string, p: string, body?: BodyInit, type = "application/json") {
  const headers: Record<string, string> = { Origin: URL_, Cookie: cookie };
  if (body !== undefined) headers["Content-Type"] = type;
  const r = await fetch(URL_ + "/api/v1" + p, { method, headers, body });
  // Bytes, not text(): a text decoder drops the byte-order mark FET writes, and check 3 compares bytes.
  const b = Buffer.from(await r.arrayBuffer());
  const t = b.toString("utf8");
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t.slice(0, 300)}`);
  return { r, t, b };
}
const json = async (method: string, p: string, body?: object) => {
  const { t } = await call(method, p, body === undefined ? undefined : JSON.stringify(body));
  return t ? JSON.parse(t) : null;
};

const problems: string[] = [];
const problem = (s: string) => {
  problems.push(s);
  console.log("PROBLEM " + s);
};

type Pupil = { id: string; name: string | null; classes: string[]; subgroup: string };

/** Checks 1 and 2 on one revision. */
function structure(m: FetModel, years: { year: string; pupils: Pupil[] }[]) {
  const sets = new Map(m.studentsSets.map((s) => [s.name, s]));
  for (const { year, pupils } of years) {
    const y = sets.get(year)!;
    const groupsOf = (sg: string) => y.below.filter((g) => sets.get(g)!.below.includes(sg));
    for (const p of pupils) {
      const s = sets.get(p.subgroup);
      if (!s || s.level !== 2) problem(`${p.name}: no subgroup ${p.subgroup}`);
      else if (JSON.stringify(groupsOf(p.subgroup).sort()) !== JSON.stringify([...p.classes].sort())) problem(`${p.name}: subgroup ${p.subgroup} is in ${groupsOf(p.subgroup)}, the pupil takes ${p.classes}`);
    }
    if (new Set(pupils.map((p) => p.id)).size !== pupils.length) problem(`${year}: a pupil twice`);
    for (const g of y.below) {
      const want = new Set(pupils.filter((p) => p.classes.includes(g)).map((p) => p.subgroup));
      const got = new Set(sets.get(g)!.below);
      if ([...want].some((x) => !got.has(x)) || [...got].some((x) => !want.has(x))) problem(`${g}: holds ${[...got]}, its pupils are in ${[...want]}`);
      const n = pupils.filter((p) => p.classes.includes(g)).length;
      if (n && sets.get(g)!.number !== n) problem(`${g}: ${sets.get(g)!.number} students, ${n} pupils`);
    }
    for (const sg of new Set(pupils.map((p) => p.subgroup))) {
      const n = pupils.filter((p) => p.subgroup === sg).length;
      if (sets.get(sg)?.number !== n) problem(`${sg}: ${sets.get(sg)?.number} students, ${n} pupils`);
    }
    if (y.number !== pupils.length) problem(`${year}: ${y.number} students, ${pupils.length} pupils`);
  }
}

/** Check 3: FET reads the file and writes the same bytes. */
async function fetReads(fet: Buffer) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "w4p-"));
  try {
    const inDir = path.join(dir, "in");
    const out = path.join(dir, "out");
    mkdirSync(inDir);
    mkdirSync(out);
    writeFileSync(path.join(inDir, "0.fet"), fet);
    for (const d of [dir, inDir, out]) chmodSync(d, 0o777);
    await run("docker", ["run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", `${dir}:/w`, IMAGE, "/w/in", "/w/out", "text"], { maxBuffer: 1 << 26 });
    const status = readFileSync(path.join(out, "0.status"), "utf8").trim();
    if (status !== "exit 0") return problem(`FET refuses the export: ${status}`);
    if (!readFileSync(path.join(out, "0.fet")).equals(fet)) problem("FET's rewrite of the export differs from it");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const { r } = await call("POST", "/dev/sign-in", JSON.stringify({ email: "w4p-check@example.org", name: "W4p check" }));
  cookie = r.headers.get("set-cookie")!.split(";")[0];
  const org = (await json("GET", "/me")).orgs[0].id;
  const up = await call("POST", `/orgs/${org}/timetables?name=made-up-school.fet`, school(), "application/octet-stream");
  const tt = JSON.parse(up.t).id;
  const base = `/orgs/${org}/timetables/${tt}`;
  console.log(`made-up school uploaded; ${PUPILS} pupils in each of ${YEARS.join(" and ")}`);

  let n = 0;
  for (const y of YEARS) {
    const list = Array.from({ length: PUPILS }, () => {
      n++;
      return { name: `Pupil ${n}`, code: `P${n}`, classes: [TUTOR(y)[rnd(6)], MATHS(y)[rnd(5)], ...BLOCKS(y).map((b) => b[rnd(4)])] };
    });
    await json("PUT", `${base}/pupils/${y}`, { pupils: list });
  }
  const check = async (what: string) => {
    const p = await json("GET", `${base}/pupils`);
    const model = (await json("GET", `${base}/model?rev=${p.revision}`)).model as FetModel;
    structure(model, p.years);
    const fet = (await call("GET", `${base}/fet?rev=${p.revision}`)).b;
    if (/Pupil \d/.test(fet.toString("utf8"))) problem("a pupil's name is in the .fet file");
    await fetReads(fet);
    const sub = model.studentsSets.filter((s) => s.level === 2).length;
    console.log(`${what}: revision ${p.revision}, ${p.years.reduce((a: number, y: { pupils: unknown[] }) => a + y.pupils.length, 0)} pupils in ${sub} subgroups; structure and FET's reading checked`);
    return { p, model };
  };
  const { p, model } = await check("entered");

  // 4. Generate, and look for a pupil in two places.
  const { id } = await json("POST", `${base}/jobs`, { timeLimitSeconds: TIMELIMIT, seeds: [1234567, 2345678, 3456789, 4567890, 5678901, 6789012] });
  let job: any;
  for (;;) {
    await new Promise((res) => setTimeout(res, 2000));
    job = await json("GET", `/orgs/${org}/jobs/${id}`);
    if (job.state !== "queued" && job.state !== "running") break;
  }
  if (job.outcome !== "solved") problem(`generation: ${job.state}/${job.outcome}`);
  else {
    const at = new Map<number, { day: number; hour: number }>(job.result.placements.map((x: any) => [x.activityId, x]));
    const sets = new Map(model.studentsSets.map((s) => [s.name, s]));
    let lessons = 0;
    for (const y of p.years as { year: string; pupils: Pupil[] }[]) {
      for (const pupil of y.pupils) {
        const mine = new Set([y.year, pupil.subgroup, ...sets.get(y.year)!.below.filter((g) => sets.get(g)!.below.includes(pupil.subgroup))]);
        const slots = new Map<string, number>();
        for (const a of model.activities) {
          if (!a.students.some((s) => mine.has(s))) continue;
          const t = at.get(a.id)!;
          for (let k = 0; k < a.duration; k++) {
            const key = `${t.day}:${t.hour + k}`;
            if (slots.has(key)) problem(`${pupil.name} has activities ${slots.get(key)} and ${a.id} at the same time`);
            slots.set(key, a.id);
            lessons++;
          }
        }
      }
    }
    console.log(`generated (${job.outcome}): ${lessons} pupil-lessons, none at the same time as another of the same pupil`);
  }

  // A pupil changes options: the old combination goes if nobody else has it, the new one comes.
  const y = p.years[0];
  const list = y.pupils.map((x: Pupil & { code: string }, i: number) => ({ id: x.id, name: x.name, code: x.code, classes: i === 0 ? [TUTOR(y.year)[0], MATHS(y.year)[0], ...BLOCKS(y.year).map((b) => b[3])] : x.classes }));
  await json("PUT", `${base}/pupils/${y.year}`, { pupils: list });
  await check("after a change of options");

  console.log(problems.length ? `${problems.length} problems` : "W4p check passed");
  process.exit(problems.length ? 1 : 0);
}

main();
