// FET's activity planning (src/edit/planning.ts). The tables are checked against FET itself by scripts/planning-check.ts; these
// tests check the actions, which FET has only in its dialog, against what activityplanningform.cpp does.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit, preview } from "../src/edit/index.js";
import { cellText, forChange, plan, type PlanAction, planAsk, planStudents, pseudo, selected, shownRows, teacherLabel } from "../src/edit/planning.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const act = (id: number, teachers: string[], subject: string, students: string[], o: { d?: number; total?: number; group?: number; active?: boolean; tag?: string } = {}) =>
  `<Activity>${teachers.map((t) => `<Teacher>${t}</Teacher>`).join("")}<Subject>${subject}</Subject>${o.tag ? `<Activity_Tag>${o.tag}</Activity_Tag>` : ""}${students.map((s) => `<Students>${s}</Students>`).join("")}<Duration>${o.d ?? 1}</Duration><Total_Duration>${o.total ?? o.d ?? 1}</Total_Duration><Id>${id}</Id><Activity_Group_Id>${o.group ?? 0}</Activity_Group_Id><Active>${o.active ?? true}</Active><Comments></Comments></Activity>`;
const ACTS = [
  act(1, ["Ann"], "Maths", ["7a"], { d: 2 }),
  act(2, ["Bob"], "Maths", ["7b"]),
  act(3, ["Ann"], "English", ["7a", "7b"]),
  act(4, ["Cat"], "Art", ["7a"], { total: 2, group: 4 }),
  act(5, ["Cat"], "Art", ["7a"], { total: 2, group: 4 }),
  act(6, ["Bob"], "English", ["7a"], { active: false, tag: "Lab" }),
  act(7, [], "Maths", ["Y8"]),
  act(8, ["Ann", "Bob"], "English", ["Y8"]),
].join("");
const group = (n: string) => `<Group><Name>${n}</Name><Number_of_Students>10</Number_of_Students></Group>`;
const teacher = (n: string, target = 0, subjects: string[] = []) => `<Teacher><Name>${n}</Name><Target_Number_of_Hours>${target}</Target_Number_of_Hours><Qualified_Subjects>${subjects.map((s) => `<Qualified_Subject>${s}</Qualified_Subject>`).join("")}</Qualified_Subjects></Teacher>`;
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>3</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour><Hour><Name>3</Name></Hour></Hours_List><Subjects_List><Subject><Name>Maths</Name></Subject><Subject><Name>English</Name></Subject><Subject><Name>Art</Name></Subject></Subjects_List><Activity_Tags_List><Activity_Tag><Name>Lab</Name><Printable>true</Printable></Activity_Tag></Activity_Tags_List><Teachers_List>${teacher("Ann", 4, ["Maths"])}${teacher("Bob", 2)}${teacher("Cat")}</Teachers_List><Students_List><Year><Name>Y7</Name><Number_of_Students>20</Number_of_Students>${group("7a")}${group("7b")}</Year><Year><Name>Y8</Name><Number_of_Students>20</Number_of_Students>${group("7a")}</Year></Students_List><Activities_List>${ACTS}</Activities_List><Rooms_List></Rooms_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime><ConstraintMinDaysBetweenActivities><Weight_Percentage>95</Weight_Percentage><Consecutive_If_Same_Day>true</Consecutive_If_Same_Day><Number_of_Activities>2</Number_of_Activities><Activity_Id>4</Activity_Id><Activity_Id>5</Activity_Id><MinDays>1</MinDays><Active>true</Active><Comments></Comments></ConstraintMinDaysBetweenActivities></Time_Constraints_List><Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const base = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const run = (e: PlanAction, m: FetModel = base) => {
  const a = applyEdit(m, { op: "planning", plan: e } as Edit);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const refusal = (e: PlanAction, m: FetModel = base) => {
  const a = applyEdit(m, { op: "planning", plan: e } as Edit);
  return a.ok ? null : a.refusal;
};
const NO = { teachers: false, students: false, subjects: false };
const YES = { teachers: true, students: true, subjects: true };
const ids = (m: FetModel) => m.activities.map((a) => a.id);
const teachersOf = (m: FetModel) => Object.fromEntries(m.activities.map((a) => [a.id, a.teachers.join("+")]));

describe("the tables", () => {
  it("list each year, its groups and theirs, marking a set listed again", () => {
    expect(planStudents(base).map((s) => `${s.name}${s.duplicate ? "*" : ""}`)).toEqual(["Y7", "7a", "7b", "Y8", "7a*"]);
  });
  it("count hours per set, subject and teacher, as FET's cells and headings do", () => {
    const p = plan(base, { shown: "active", teachers: true, tags: false });
    const at = (s: number, j: number) => (p.cells[s][j] ? cellText(p.cells[s][j]!) : null);
    expect(at(1, 0)).toBe("2 Ann ");
    expect(at(1, 2)).toBe("2 Cat ");
    expect(at(0, 0)).toBe(null); // a year's row shows only what names the year itself
    expect(at(3, 1)).toBe("1 Ann, Bob ");
    expect(p.students[3]).toMatchObject({ hours: 2, hours2: 2 });
    expect(p.subjects[1]).toMatchObject({ hours: 2, hours4: 4 });
    expect(teacherLabel(p.teachers[0])).toBe("Ann\n=0 (+1)");
    expect(teacherLabel(p.teachers[2])).toBe("Cat\n2");
    const inactive = plan(base, { shown: "inactive", teachers: true, tags: true });
    expect(cellText(inactive.cells[1][1]!)).toBe("1 Bob Lab");
  });
  it("count an hour once for each teacher in brackets, and leave the teachers out when asked", () => {
    const m = structuredClone(base);
    m.activities = m.activities.filter((a) => a.id !== 7);
    const p = plan(m, { shown: "active", teachers: false, tags: false });
    expect(p.students[3]).toMatchObject({ hours: 1, hours2: 2 });
    expect(cellText(p.cells[1][0]!)).toBe("2  "); // FET's key is " " with neither teachers nor tags
  });
  it("hide what is asked to be hidden", () => {
    const p = plan(base, { shown: "active", teachers: true, tags: false });
    const r = shownRows(p, { years: false, groups: true, subgroups: false, duplicates: false, hideEmpty: true, hideFullTeachers: true });
    expect(r.students).toEqual([false, true, true, false, false]);
    expect(r.teachers).toEqual([false, false, true]);
  });
  it("find activities without teachers or students", () => {
    expect(pseudo(base, "all").noTeachers.map((a) => a.id)).toEqual([7]);
  });
});

describe("choosing the activities to change", () => {
  it("takes those of the subject naming the set, or the teacher's, in order", () => {
    expect(selected(base, "active", { students: "7a", subject: "English" }).map((a) => a.id)).toEqual([3]);
    expect(selected(base, "all", { students: "7a", subject: "English" }).map((a) => a.id)).toEqual([3, 6]);
    expect(selected(base, "active", { teacher: "Bob" }).map((a) => a.id)).toEqual([2, 8]);
  });
  it("keeps one part of a split activity for deleting, all for modifying, and counts the whole", () => {
    const d = forChange(base, { students: "7a", subject: "Art" }, [4, 5], true);
    expect(d).toMatchObject({ ids: [4], total: 2, otherStudents: [false], otherSubjects: [false] });
    expect(forChange(base, { students: "7a", subject: "Art" }, [4, 5], false).ids).toEqual([4, 5]);
    expect(forChange(base, { students: "7a", subject: "English" }, [3], true).otherStudents).toEqual([true]);
  });
});

describe("deleting", () => {
  it("asks about activities of other students sets, and keeps them if the answer is no", () => {
    const e: PlanAction = { action: "delete", shown: "active", where: { students: "7a", subject: "English" }, related: NO };
    expect(planAsk(base, e).ask).toEqual({ teachers: false, students: true, subjects: false });
    expect(refusal(e)).toBe("No activities were changed.");
    expect(ids(run({ ...e, related: YES }))).not.toContain(3);
  });
  it("takes a split activity whole, with its constraints", () => {
    const m = run({ action: "delete", shown: "active", where: { students: "7a", subject: "Art" }, related: NO });
    expect(ids(m)).toEqual([1, 2, 3, 6, 7, 8]);
    expect(m.timeConstraints.map((c) => c.type)).toEqual(["BasicCompulsoryTime"]);
    expect(preview(base, { op: "planning", plan: { action: "delete", shown: "active", where: { students: "7a", subject: "Art" }, related: NO } })).toMatchObject({ activities: 2, timeConstraints: 1 });
  });
  it("from a teacher, asks about other teachers", () => {
    const e: PlanAction = { action: "delete", shown: "active", where: { teacher: "Bob" }, related: NO };
    expect(planAsk(base, e).ask.teachers).toBe(true);
    expect(ids(run(e))).toEqual([1, 3, 4, 5, 6, 7, 8]);
  });
  it("everything", () => {
    expect(run({ action: "deleteAll" }).activities).toEqual([]);
  });
});

describe("a new teacher", () => {
  it("for a cell asks about other students sets only", () => {
    const e: PlanAction = { action: "changeTeacher", shown: "active", where: { students: "7a", subject: "English" }, teacher: "Cat", related: NO };
    expect(planAsk(base, e).ask).toEqual({ teachers: false, students: true, subjects: false });
    expect(refusal(e)).toBe("No activities were changed.");
    expect(teachersOf(run({ ...e, related: YES }))[3]).toBe("Cat");
  });
  it("for a cell doesn't ask about split activities with parts of other subjects", () => {
    const m = structuredClone(base);
    m.activities.find((a) => a.id === 5)!.subject = "Maths";
    const e: PlanAction = { action: "changeTeacher", shown: "active", where: { students: "7a", subject: "Art" }, teacher: "Bob", related: NO };
    expect(planAsk(m, e).ask.subjects).toBe(false);
    expect(teachersOf(run(e, m))[4]).toBe("Bob");
  });
  it("for a subject's column changes every activity without asking", () => {
    const e: PlanAction = { action: "changeTeacher", shown: "active", where: { subject: "English" }, teacher: "Cat", related: NO };
    expect(planAsk(base, e).ask).toEqual({ teachers: false, students: false, subjects: false });
    const t = teachersOf(run(e));
    expect([t[3], t[6], t[8]]).toEqual(["Cat", "Bob", "Cat"]);
  });
  it("for a teacher replaces all their teachers with the one chosen, if related ones may change", () => {
    const t = teachersOf(run({ action: "changeTeacher", shown: "active", where: { teacher: "Bob" }, teacher: "Cat", related: NO }));
    expect([t[2], t[8]]).toEqual(["Cat", "Ann+Bob"]);
    expect(teachersOf(run({ action: "changeTeacher", shown: "active", where: { teacher: "Bob" }, teacher: "Cat", related: YES }))[8]).toBe("Cat");
  });
});

describe("swapping", () => {
  it("swaps the teachers of two cells", () => {
    const t = teachersOf(run({ action: "swapTeachers", shown: "active", a: { students: "7a", subject: "Maths" }, b: { students: "7b", subject: "Maths" }, clearEmpty: false }));
    expect([t[1], t[2]]).toEqual(["Bob", "Ann"]);
  });
  it("won't when a cell has different teachers, with FET's warning", () => {
    expect(refusal({ action: "swapTeachers", shown: "all", a: { students: "7a", subject: "English" }, b: { students: "7b", subject: "Maths" }, clearEmpty: false })).toBe(
      "Cannot change teachers, because there are different teachers in 7a English.",
    );
  });
  it("takes the teachers away with an empty cell only if asked to", () => {
    const e: PlanAction = { action: "swapTeachers", shown: "active", a: { students: "7a", subject: "Maths" }, b: { students: "7b", subject: "Art" }, clearEmpty: false };
    expect(planAsk(base, e).empty).toBe(true);
    expect(refusal(e)).toBe("No activities were changed.");
    expect(teachersOf(run({ ...e, clearEmpty: true }))[1]).toBe("");
  });
  it("gives an empty cell's students set when swapping students", () => {
    const m = run({ action: "swapStudents", shown: "active", a: { students: "7a", subject: "Maths" }, b: { students: "7b", subject: "Art" }, clearEmpty: false });
    expect(m.activities[0].students).toEqual(["7b"]);
    const back = run({ action: "swapStudents", shown: "active", a: { students: "7b", subject: "Art" }, b: { students: "7a", subject: "Maths" }, clearEmpty: false });
    expect(back.activities[0].students).toEqual(["7b"]);
  });
  it("swaps two sets' rows subject by subject, and two subjects' columns set by set, a set listed twice twice", () => {
    const rows = run({ action: "swapTeachers", shown: "active", a: { students: "7a" }, b: { students: "7b" }, clearEmpty: false });
    expect([teachersOf(rows)[1], teachersOf(rows)[2]]).toEqual(["Bob", "Ann"]);
    // 7a is listed under Y7 and Y8, so its Maths and Art are swapped and swapped back.
    const cols = run({ action: "swapTeachers", shown: "active", a: { subject: "Maths" }, b: { subject: "Art" }, clearEmpty: true });
    expect([teachersOf(cols)[1], teachersOf(cols)[4], teachersOf(cols)[2]]).toEqual(["Ann", "Cat", ""]);
    expect(refusal({ action: "swapStudents", shown: "active", a: { subject: "Maths" }, b: { subject: "Art" }, clearEmpty: false })).toBe("These can't be swapped.");
  });
  it("swaps two teachers, asking about activities with other teachers", () => {
    const e: PlanAction = { action: "swapTeacher", shown: "active", teacher: "Ann", other: "Cat", related: NO };
    expect(planAsk(base, e).ask.teachers).toBe(true);
    const t = teachersOf(run(e));
    expect([t[1], t[3], t[4], t[8]]).toEqual(["Cat", "Cat", "Ann", "Ann+Bob"]);
    const b = teachersOf(run({ action: "swapTeacher", shown: "active", teacher: "Bob", other: "Ann", related: YES }));
    expect([b[1], b[2], b[8]]).toEqual(["Bob", "Ann", "Bob"]);
    // Cat's activities affect no other teacher, so FET doesn't ask, and Bob's shared one stays.
    expect(teachersOf(run({ action: "swapTeacher", shown: "active", teacher: "Cat", other: "Bob", related: YES }))[8]).toBe("Ann+Bob");
  });
});
