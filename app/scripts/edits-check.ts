// Edits that W3's check (w3-check.py) doesn't make, checked against FET: for every FET example and hand-made case, the app adds a
// split activity (as AddActivityForm does, with its constraint min days between activities), changes an existing split one
// (as ModifyActivityForm does), makes a real room virtual (RoomMakeEditVirtualForm) and a virtual room real (RoomsForm::makeReal),
// and adds a constraint with sets of times, where the file has what each needs. The same changes are made to the XML of FET's own rewrite of the file, by hand, as
// Rules::addSplitActivityFast and Rules::modifyActivity would leave it; FET reads and writes that XML, and the app's export must be
// the same byte for byte.
//
//   npx tsx scripts/edits-check.ts [--image fet-app-readwrite] [--work DIR]
//
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { applyEdit, type Edit } from "../src/edit/index.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const IMAGE = opt("--image", "fet-app-readwrite");
const WORK = path.resolve(opt("--work", path.join(os.tmpdir(), "fet-edits-check")));

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith(".fet")) out.push(p);
  }
  return out.sort();
}

const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tag = (t: string, v: string | number | boolean) => `<${t}>${typeof v === "string" ? x(v) : v}</${t}>`;

async function readwrite(dir: string) {
  mkdirSync(path.join(dir, "out"), { recursive: true });
  await run("docker", ["run", "--rm", "--network", "none", "-e", "LANG=C.UTF-8", "-v", `${dir}:/w`, IMAGE, "/w/in", "/w/out"], { maxBuffer: 1 << 28 });
}

/** The edits, and the same edits to FET's XML. Null when the file has nothing to make them with. */
function edits(m: FetModel, xml: string): { edit: Edit; xml: string; what: string }[] {
  const out: { edit: Edit; xml: string; what: string }[] = [];
  if (m.subjects.length) {
    const teachers = m.teachers.slice(0, 1).map((t) => t.name);
    const students = m.studentsSets.slice(0, 1).map((s) => s.name);
    const tags = m.activityTags.slice(-1).map((t) => t.name);
    const subject = m.subjects[m.subjects.length - 1].name;
    const parts = [{ duration: 2, active: true }, { duration: 1, active: false }, { duration: 1, active: true }];
    const first = Math.max(0, ...m.activities.map((a) => a.id)) + 1;
    const days = m.mode === "Mornings_Afternoons" ? Math.trunc(m.days.length / 2) : m.days.length;
    const minDays = Math.min(2, days - 1);
    const acts = parts
      .map((p, i) =>
        [
          "<Activity>",
          ...teachers.map((t) => tag("Teacher", t)),
          tag("Subject", subject),
          ...tags.map((t) => tag("Activity_Tag", t)),
          ...students.map((s) => tag("Students", s)),
          tag("Duration", p.duration),
          tag("Total_Duration", 4),
          tag("Id", first + i),
          tag("Activity_Group_Id", first),
          tag("Active", p.active),
          tag("Comments", "Added split"),
          "</Activity>",
        ].join(""),
      )
      .join("\n");
    const c =
      minDays > 0
        ? `<ConstraintMinDaysBetweenActivities>${tag("Weight_Percentage", 95)}${tag("Consecutive_If_Same_Day", true)}${tag("Number_of_Activities", 3)}${[0, 1, 2].map((i) => tag("Activity_Id", first + i)).join("")}${tag("MinDays", minDays)}${tag("Active", true)}${tag("Comments", "")}</ConstraintMinDaysBetweenActivities>`
        : "";
    let y = /<Activities_List\s*\/>/.test(xml) ? xml.replace(/<Activities_List\s*\/>/, `<Activities_List>\n${acts}\n</Activities_List>`) : xml.replace("</Activities_List>", `${acts}\n</Activities_List>`);
    y = y.replace("</Time_Constraints_List>", `${c}\n</Time_Constraints_List>`);
    out.push({
      what: "add",
      edit: { op: "addActivity", activity: { teachers, subject, tags, students, duration: 2, active: true, comments: "Added split" }, split: { parts, minDays, weight: 95, consecutive: true } },
      xml: y,
    });
  }
  // Change the first split activity, from its last part (whose subject, tags and students go to all, as in Rules::modifyActivity):
  // another teacher, the durations reversed, the first part made inactive.
  const g = m.activities.find((a) => a.groupId !== 0)?.groupId;
  if (g !== undefined && m.teachers.length) {
    const group = m.activities.filter((a) => a.groupId === g);
    const a = group[group.length - 1];
    const teachers = [m.teachers[m.teachers.length - 1].name];
    const parts = group.map((p, i) => ({ duration: group[group.length - 1 - i].duration, active: i === 0 ? false : p.active }));
    const total = parts.reduce((t, p) => t + p.duration, 0);
    let i = 0;
    const y = xml.replace(/<Activity>[\s\S]*?<\/Activity>/g, (block) => {
      const gid = Number(/<Activity_Group_Id>(\d+)<\/Activity_Group_Id>/.exec(block)?.[1]);
      if (gid !== g) return block;
      const p = parts[i++];
      return block
        .replace(/\s*<(Teacher|Subject|Activity_Tag|Students)>[^<]*<\/\1>/g, "")
        .replace(/<Duration>/, `${[...teachers.map((t) => tag("Teacher", t)), tag("Subject", a.subject), ...a.tags.map((t) => tag("Activity_Tag", t)), ...a.students.map((t) => tag("Students", t))].join("")}<Duration>`)
        .replace(/<Duration>\d+<\/Duration>/, tag("Duration", p.duration))
        .replace(/<Total_Duration>\d+<\/Total_Duration>/, tag("Total_Duration", total))
        .replace(/<Active>\w+<\/Active>/, tag("Active", p.active));
    });
    if (i === group.length) {
      out.push({ what: "change", edit: { op: "changeActivity", id: a.id, activity: { teachers, subject: a.subject, tags: a.tags, students: a.students, duration: 1, active: true, comments: a.comments }, parts }, xml: y });
    }
  }
  // Make a real room virtual, with two sets of two other real rooms; and make the first virtual room real.
  const sets = (v: string[][]) => `${tag("Virtual", true)}${tag("Number_of_Sets_of_Real_Rooms", v.length)}${v.map((set) => `<Set_of_Real_Rooms>${tag("Number_of_Real_Rooms", set.length)}${set.map((r) => tag("Real_Room", r)).join("")}</Set_of_Real_Rooms>`).join("")}`;
  const room = (name: string, body: string) => {
    let n = 0;
    const y = xml.replace(/<Room>\s*<Name>([^<]*)<\/Name>[\s\S]*?<\/Room>/g, (block, nm) => {
      if (nm !== x(name)) return block;
      n++;
      return block.replace(/<Virtual>[\s\S]*<\/Set_of_Real_Rooms>|<Virtual>\w+<\/Virtual>/, body);
    });
    return n === 1 ? y : null;
  };
  const real = m.rooms.filter((r) => !r.virtual);
  const used = new Set([...m.rooms.flatMap((r) => r.sets.flat()), ...m.spaceConstraints.filter((c) => c.type === "ActivityPreferredRoom").flatMap((c) => (c.values.RealRooms as string[] | undefined) ?? [])]);
  const r = real.find((y) => !used.has(y.name));
  const others = real.filter((y) => y !== r).map((y) => y.name);
  if (r && others.length >= 3) {
    const v = [others.slice(0, 2), others.slice(1, 3)];
    const y = room(r.name, sets(v));
    if (y) out.push({ what: "virtual", edit: { op: "roomVirtual", name: r.name, sets: v }, xml: y });
  }
  const pref = (name: string) => m.spaceConstraints.some((c) => c.type === "ActivityPreferredRoom" && c.values.Room === name && ((c.values.RealRooms as string[] | undefined) ?? []).length > 0);
  const vr = m.rooms.find((y) => y.virtual && !pref(y.name));
  if (vr) {
    const y = room(vr.name, tag("Virtual", false));
    if (y) out.push({ what: "real", edit: { op: "roomReal", name: vr.name }, xml: y });
  }
  // A constraint with sets of times: the teacher occupies at most 1 of 2 sets (the first two hours of the first day, and of the last).
  if (m.teachers.length && m.hours.length >= 2 && m.days.length >= 2 && m.mode !== "Mornings_Afternoons") {
    const last = m.days.length - 1;
    const v = [[{ day: 0, hour: 0 }, { day: 0, hour: 1 }], [{ day: last, hour: 0 }, { day: last, hour: 1 }]];
    const t = m.teachers[0].name;
    const slot = (s: { day: number; hour: number }) => `<Selected_Time_Slot>${tag("Day", m.days[s.day].name)}${tag("Hour", m.hours[s.hour].name)}</Selected_Time_Slot>`;
    const c = `<ConstraintTeacherOccupiesMaxSetsOfTimeSlotsFromSelection>${tag("Weight_Percentage", 100)}${tag("Teacher", t)}${tag("Maximum_Number_of_Occupied_Sets", 1)}${tag("Number_of_Selected_Sets_of_Time_Slots", 2)}${v.map((set) => `<Selected_Set_of_Time_Slots>${tag("Number_of_Selected_Time_Slots", set.length)}${set.map(slot).join("")}</Selected_Set_of_Time_Slots>`).join("")}${tag("Active", true)}${tag("Comments", "")}</ConstraintTeacherOccupiesMaxSetsOfTimeSlotsFromSelection>`;
    out.push({
      what: "sets",
      edit: { op: "addConstraint", space: false, constraint: { type: "TeacherOccupiesMaxSetsOfTimeSlotsFromSelection", weight: 100, active: true, comments: "", values: { Teacher: t, MaxOccupiedSets: 1, SlotSets: v } } },
      xml: xml.replace("</Time_Constraints_List>", `${c}\n</Time_Constraints_List>`),
    });
  }
  return out;
}

async function main() {
  const files = [...walk(path.join(ROOT, "upstream/fet-7.14.0/examples")), ...walk(path.join(ROOT, "oracle/cases"))];
  rmSync(WORK, { recursive: true, force: true });
  // FET's own rewrite of each file is what the hand-made edits start from, so that only the edit differs.
  mkdirSync(path.join(WORK, "a", "in"), { recursive: true });
  files.forEach((f, i) => copyFileSync(f, path.join(WORK, "a", "in", `${i}.fet`)));
  await readwrite(path.join(WORK, "a"));
  mkdirSync(path.join(WORK, "b", "in"), { recursive: true });
  const ours = new Map<string, Buffer | string>();
  const failures: string[] = [];
  let made = 0;
  const count: Record<string, number> = {};
  files.forEach((f, i) => {
    const rewritten = path.join(WORK, "a", "out", `${i}.fet`);
    if (!existsSync(rewritten) || readFileSync(path.join(WORK, "a", "out", `${i}.status`), "utf8").trim() !== "exit 0") return;
    const r = readFet(readFileSync(f));
    if (!r.ok) return failures.push(`${path.relative(ROOT, f)}: FET reads it but the app doesn't`);
    for (const e of edits(r.model, readFileSync(rewritten, "utf8"))) {
      const key = `${i}-${e.what}`;
      const a = applyEdit(r.model, e.edit);
      if (!a.ok) {
        failures.push(`${path.relative(ROOT, f)} ${e.what}: the app refuses it: ${a.refusal}`);
        continue;
      }
      writeFileSync(path.join(WORK, "b", "in", `${key}.fet`), e.xml);
      ours.set(key, writeFet(a.model));
      ours.set(key + " file", path.relative(ROOT, f));
      made++;
      count[e.what] = (count[e.what] ?? 0) + 1;
    }
  });
  await readwrite(path.join(WORK, "b"));
  let same = 0;
  for (const [key, got] of ours) {
    if (key.endsWith(" file")) continue;
    const rel = ours.get(key + " file");
    const status = readFileSync(path.join(WORK, "b", "out", `${key}.status`), "utf8").trim();
    if (status !== "exit 0") {
      failures.push(`${rel} ${key}: FET refuses the hand-made XML (${status})`);
      continue;
    }
    const want = readFileSync(path.join(WORK, "b", "out", `${key}.fet`));
    if (!want.equals(Buffer.from(got as string, "utf8"))) failures.push(`${rel} ${key}: the file differs from FET's`);
    else same++;
  }
  for (const f of failures.slice(0, 30)) console.log("FAIL " + f);
  console.log(`${same} of ${made} same as FET (${count.add ?? 0} split activities added, ${count.change ?? 0} changed; ${count.virtual ?? 0} rooms made virtual, ${count.real ?? 0} made real; ${count.sets ?? 0} constraints with sets of times added)`);
  if (failures.length) {
    console.log(`${failures.length} failures`);
    process.exit(1);
  }
  console.log("Edits check passed");
}

main();
