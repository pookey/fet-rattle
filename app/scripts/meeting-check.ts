// The meeting finder (src/edit/meeting.ts) against FET's own list of free teachers. FET's examples are generated with fet-cl, whose
// "Teachers' Free Periods" page names every teacher who is free in each period, and those not available. For each period the
// finder, asked about all teachers, must find the same ones free. Then, for groups drawn at random, a meeting of 1 to 3 periods
// must suit everyone exactly when FET's page has them all in each of its periods.
//   FET_CL=/path/to/fet-cl npx tsx scripts/meeting-check.ts [folder or part of a name] [--timelimit 5] [--jobs 3]
// Examples that FET doesn't finish in the time are counted and left out, as are those without teachers.
// Left out: breaks, where FET lists nobody and the finder says who could come; and where a time falls in each teacher's day,
// which FET puts in other words.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { meetingTimes } from "../src/edit/meeting.js";
import { generate } from "../src/engine/fetcl.js";
import { readFet } from "../src/translator/read.js";
import { readActivitiesXml } from "../src/translator/results.js";
import { writeFet } from "../src/translator/write.js";

const EXAMPLES = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples");
const args = process.argv.slice(2);
const limitAt = args.indexOf("--timelimit");
const timeLimitSeconds = limitAt >= 0 ? Number(args.splice(limitAt, 2)[1]) : 5;
const jobsAt = args.indexOf("--jobs");
const jobs = jobsAt >= 0 ? Number(args.splice(jobsAt, 2)[1]) : 3;
const files = readdirSync(EXAMPLES, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".fet") && f.includes(args[0] ?? "")).sort();

const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** The teachers FET's page lists as free at each time, "day,hour" by position: every heading of a cell but "Not available". */
function freeOnFetPage(html: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const rows = html.slice(html.indexOf("<tbody>"), html.indexOf("</tbody>")).split("<tr>").slice(1);
  rows.forEach((row, hour) => {
    const cells = row.split("<td").slice(1);
    cells.forEach((cell, day) => {
      const free = new Set<string>();
      for (const part of cell.split('<div class="DESCRIPTION">').slice(1)) {
        const [heading, names] = part.split(":</div>");
        if (heading === "Not available") continue;
        for (const n of names.split("<br />").slice(0, -1)) free.add(plain(n.replace(/<[^>]*>/g, "")));
      }
      out.set(`${day},${hour}`, free);
    });
  });
  return out;
}

let [same, periods, groups, unsolved, noTeachers] = [0, 0, 0, 0, 0];
const problems: string[] = [];
let seed = 1;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

async function check(f: string) {
  const read = readFet(readFileSync(path.join(EXAMPLES, f)));
  if (!read.ok || !read.model.teachers.length) {
    noTeachers++;
    return;
  }
  const model = read.model;
  const workDir = mkdtempSync(path.join(os.tmpdir(), "meeting-"));
  try {
    const r = await generate({ workDir, baseName: "x", fet: writeFet(model), timeLimitSeconds, seeds: [1, 2, 3, 4, 5, 6] });
    const all = readdirSync(workDir, { recursive: true, encoding: "utf8" });
    const [page, xml] = ["_teachers_free_periods_days_horizontal.html", "_activities.xml"].map((e) => all.find((x) => x.endsWith(e) && !x.includes("highest") && !x.includes("current")));
    if (r.outcome !== "solved" || !page || !xml) {
      unsolved++;
      return;
    }
    const fet = freeOnFetPage(readFileSync(path.join(workDir, page), "utf8"));
    const placements = readActivitiesXml(readFileSync(path.join(workDir, xml), "utf8"), model);
    const names = model.teachers.map((t) => t.name);
    const before = problems.length;
    for (const t of meetingTimes(model, placements, names, 1)) {
      if (t.inBreak) continue;
      periods++;
      const theirs = fet.get(`${t.day},${t.hour}`);
      const ours = t.people.filter((p) => !p.busy).map((p) => p.teacher);
      if (!theirs || theirs.size !== ours.length || ours.some((n) => !theirs.has(n)))
        problems.push(`${f}: ${model.days[t.day].name} ${model.hours[t.hour].name}: we have ${ours.length} free, FET ${theirs?.size}`);
    }
    for (let i = 0; i < 20; i++) {
      groups++;
      const who = [...new Set(Array.from({ length: 2 + random(4) }, () => names[random(names.length)]))];
      const length = 1 + random(Math.min(3, model.hours.length));
      for (const t of meetingTimes(model, placements, who, length)) {
        if (t.inBreak) continue;
        const theirs = Array.from({ length }, (_, k) => fet.get(`${t.day},${t.hour + k}`)!).every((s) => who.every((n) => s.has(n)));
        if (theirs !== (t.free === who.length)) problems.push(`${f}: ${who.join(", ")} for ${length} from ${t.day},${t.hour}: FET ${theirs}`);
      }
    }
    if (problems.length === before) same++;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
const todo = [...files];
await Promise.all(
  Array.from({ length: jobs }, async () => {
    for (let f = todo.shift(); f; f = todo.shift()) await check(f);
  }),
);
console.log(`${files.length} examples: ${same} the same (${periods} periods, ${groups} groups), ${unsolved} not solved in ${timeLimitSeconds} s, ${noTeachers} without teachers or not read`);
for (const p of problems.slice(0, 20)) console.log("PROBLEM " + p);
if (problems.length) console.log(`${problems.length} problems, in ${[...new Set(problems.map((p) => p.split(": ")[0]))].join("; ")}`);
process.exit(problems.length || !same ? 1 : 0);
