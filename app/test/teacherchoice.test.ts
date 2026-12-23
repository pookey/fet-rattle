// Lessons with several possible teachers (src/edit/teacherchoice.ts), and choosing them while generating (src/engine/choosing.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyEdit, preview, type Edit } from "../src/edit/index.js";
import { movedLessons } from "../src/edit/movedlessons.js";
import { CHOICE_MARK, choices, give, plainComments, problems, readOptions, shareOut, withOptions, type Shared } from "../src/edit/teacherchoice.js";
import { goesOf, shareMs } from "../src/engine/choosing-times.js";
import { chooses, generateChoosing, type Go } from "../src/engine/choosing.js";
import type { GenerateResult, Outcome } from "../src/engine/fetcl.js";
import { emptyModel, type Constraint, type FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const entity = (name: string) => ({ name, longName: "", code: "", comments: "" });
const time = (type: string, values: Constraint["values"], weight = 100): Constraint => ({ type, weight, active: true, comments: "", values });

/** 5 days of 4 hours; `classes` classes, each with one Art activity of `hours` single lessons; teachers Ann, Bob and Cat. */
function school(classes: number, hours = 1, options: string[] | null = ["Ann", "Bob"]): FetModel {
  const m = emptyModel();
  m.hours = m.hours.slice(0, 4);
  m.subjects = [entity("Art"), entity("Maths")];
  m.teachers = ["Ann", "Bob", "Cat"].map((n) => ({ ...entity(n), behavior: "", target: 0, qualified: [] }));
  let id = 1;
  for (let c = 1; c <= classes; c++) {
    const name = `C${c}`;
    m.years.push(name);
    m.studentsSets.push({ ...entity(name), level: 0, number: 0, below: [], categories: [], permanent: false, separator: " " });
    const first = id;
    for (let h = 0; h < hours; h++) m.activities.push({ id: id++, groupId: hours > 1 ? first : 0, teachers: [], subject: "Art", tags: [], students: [name], duration: 1, totalDuration: hours, number: null, active: true, comments: withOptions("", options) });
  }
  m.timeConstraints = [time("BasicCompulsoryTime", {})];
  m.spaceConstraints = [time("BasicCompulsorySpace", {})];
  return m;
}
/** Maths lessons that a teacher has already, `hours` in all, with no students. */
const busy = (m: FetModel, teacher: string, hours: number) => {
  for (let i = 0; i < hours; i++) m.activities.push({ ...m.activities[0], id: 500 + m.activities.length, groupId: 0, teachers: [teacher], subject: "Maths", students: [], comments: "" });
};
const slots = (days: number[], nh = 4) => days.flatMap((day) => Array.from({ length: nh }, (_, hour) => ({ day, hour })));
const edit = (m: FetModel, e: Edit) => {
  const r = applyEdit(m, e);
  if (!r.ok) throw new Error(r.refusal);
  return r.model;
};
const refusal = (m: FetModel, e: Edit) => {
  const r = applyEdit(m, e);
  return r.ok ? null : r.refusal;
};
const hoursOf = (s: Shared) => Object.fromEntries(s.loads.map((l) => [l.teacher, l.after]));
const share = (m: FetModel, again = true, seed = 1) => shareOut(m, { again, seed });

describe("the list in an activity's comments", () => {
  it("is kept beside other comments, and through a .fet file", () => {
    const c = withOptions("Needs the kiln", ['An "A" | <b>', "Bob"]);
    expect(readOptions(c)).toEqual(['An "A" | <b>', "Bob"]);
    expect(plainComments(c)).toBe("Needs the kiln");
    expect(withOptions(c, null)).toBe("Needs the kiln");
    const m = school(1);
    m.activities[0].comments = withOptions("Needs the kiln", ["Ann", "Bob"]);
    const back = readFet(writeFet(m));
    expect(back.ok && choices(back.model)[0].options).toEqual(["Ann", "Bob"]);
  });
  it("is an ordinary comment when it can't be read", () => {
    expect(readOptions(CHOICE_MARK + "Ann or Bob")).toBeNull();
    expect(plainComments(CHOICE_MARK + "Ann or Bob")).toBe(CHOICE_MARK + "Ann or Bob");
  });
});

describe("listing possible teachers", () => {
  it("goes to every lesson of a split activity, and drops a teacher not on the list", () => {
    let m = school(2, 2, null);
    m.activities.forEach((a) => (a.teachers = [a.students[0] === "C1" ? "Cat" : "Bob"]));
    m = edit(m, { op: "teacherOptions", ids: [1, 3], options: ["Ann", "Bob"] });
    expect(m.activities.map((a) => a.teachers)).toEqual([[], [], ["Bob"], ["Bob"]]);
    expect(m.activities.every((a) => readOptions(a.comments)?.length === 2)).toBe(true);
    m = edit(m, { op: "teacherOptions", ids: [3], options: [] });
    expect(choices(m).map((c) => c.id)).toEqual([1]);
    expect(m.activities[2].teachers).toEqual(["Bob"]);
  });
  it("refuses one teacher, a repeated one, an unknown one, an unknown lesson", () => {
    const m = school(1);
    expect(refusal(m, { op: "teacherOptions", ids: [1], options: ["Ann"] })).toMatch(/at least two/);
    expect(refusal(m, { op: "teacherOptions", ids: [1], options: ["Ann", "Ann"] })).toMatch(/twice/);
    expect(refusal(m, { op: "teacherOptions", ids: [1], options: ["Ann", "Zed"] })).toMatch(/Zed/);
    expect(refusal(m, { op: "teacherOptions", ids: [9], options: ["Ann", "Bob"] })).toMatch(/Invalid selected/);
  });
  it("in the activity's own form", () => {
    const base = { subject: "Art", tags: [], students: ["C1"], duration: 1, active: true, comments: "x" };
    let m = edit(school(1, 2), { op: "changeActivity", id: 1, activity: { ...base, teachers: ["Bob"], options: ["Bob", "Cat"] } });
    expect(choices(m)[0]).toMatchObject({ options: ["Bob", "Cat"], teacher: "Bob" });
    expect(m.activities.every((a) => readOptions(a.comments))).toBe(true);
    expect(plainComments(m.activities[0].comments)).toBe("x");
    m = edit(m, { op: "changeActivity", id: 1, activity: { ...base, teachers: ["Ann"], options: [] } });
    expect(choices(m)).toEqual([]);
    expect(m.activities[1].teachers).toEqual(["Ann"]);
  });
  it("follows a teacher's new name, and a teacher's removal keeps the lesson for the others", () => {
    let m = give(school(1), [{ id: 1, teacher: "Ann" }]);
    m = edit(m, { op: "rename", what: "teacher", name: "Ann", newName: "Anna" });
    expect(choices(m)[0]).toMatchObject({ options: ["Anna", "Bob"], teacher: "Anna" });
    m = edit(m, { op: "remove", what: "teacher", name: "Anna" });
    expect(choices(m)[0]).toMatchObject({ options: ["Bob"], teacher: null });
    // As FET does, once nobody on the list is left.
    m = edit(give(m, [{ id: 1, teacher: "Bob" }]), { op: "remove", what: "teacher", name: "Bob" });
    expect(m.activities).toEqual([]);
  });
});

describe("sharing out", () => {
  it("art for 12 classes between two teachers: half each, every lesson of a class with one teacher", () => {
    const m = school(12, 2);
    m.hours = emptyModel().hours.slice(0, 6);
    const s = share(m);
    expect(hoursOf(s)).toEqual({ Ann: 12, Bob: 12 });
    expect(s.problems).toEqual([]);
    const after = give(m, s.given);
    for (let i = 0; i < 24; i += 2) expect(after.activities[i].teachers).toEqual(after.activities[i + 1].teachers);
  });
  it("keeps to the targets", () => {
    const m = school(12);
    m.teachers[0].target = 3;
    m.teachers[1].target = 9;
    expect(hoursOf(share(m))).toEqual({ Ann: 3, Bob: 9 });
  });
  it("counts the lessons a teacher has besides, and says when the targets are too small", () => {
    const m = school(6);
    m.activities.push({ ...m.activities[0], id: 100, teachers: ["Ann"], subject: "Maths", comments: "", duration: 4, totalDuration: 4 });
    expect(hoursOf(share(m))).toEqual({ Ann: 5, Bob: 5 });
    m.teachers[0].target = m.teachers[1].target = 4;
    expect(share(m).problems.join()).toMatch(/over their target of 4/);
  });
  it("gives a part-time teacher no more than fits, whatever the target", () => {
    const m = school(12);
    m.teachers[0].target = 10;
    m.teachers[1].target = 10;
    m.timeConstraints.push(time("TeacherNotAvailableTimes", { Teacher: "Ann", Slots: [...slots([1, 2, 3, 4]), { day: 0, hour: 0 }] }));
    const s = share(m);
    expect(hoursOf(s)).toEqual({ Ann: 3, Bob: 9 });
    expect(s.problems).toEqual([]);
    // Off when the constraint isn't in force.
    m.timeConstraints[1].active = false;
    expect(hoursOf(share(m))).toEqual({ Ann: 6, Bob: 6 });
  });
  it("counts the most hours a day and days a week", () => {
    const m = school(12);
    m.teachers[0].target = m.teachers[1].target = 8;
    m.timeConstraints.push(time("TeacherMaxDaysPerWeek", { Teacher: "Ann", MaxDaysPerWeek: 2 }), time("TeachersMaxHoursDaily", { MaxHoursDaily: 2 }));
    expect(hoursOf(share(m))).toEqual({ Ann: 4, Bob: 8 });
  });
  it("goes over nobody's target when it can help it, even if that is less even", () => {
    const m = school(3);
    m.activities.forEach((a) => Object.assign(a, { duration: 3, totalDuration: 3 }));
    m.teachers[0].target = 2;
    m.teachers[1].target = 9;
    expect(hoursOf(share(m))).toEqual({ Ann: 0, Bob: 9 });
  });
  it("leaves room for the lessons a teacher has already, and for breaks", () => {
    const m = school(12);
    m.teachers[0].target = m.teachers[1].target = 20;
    busy(m, "Ann", 2);
    m.timeConstraints.push(time("TeacherNotAvailableTimes", { Teacher: "Ann", Slots: slots([1, 2, 3, 4]) }));
    expect(hoursOf(share(m)).Ann).toBe(4);
    m.timeConstraints.push(time("BreakTimes", { Slots: [{ day: 0, hour: 1 }] }));
    expect(hoursOf(share(m)).Ann).toBe(3);
  });
  it("gives a class to a teacher who is free when the class is", () => {
    const m = school(4);
    // Ann only on Monday, Bob not then; classes 1 and 2 only on Monday, the others not then.
    m.timeConstraints.push(
      time("TeacherNotAvailableTimes", { Teacher: "Ann", Slots: slots([1, 2, 3, 4]) }),
      time("TeacherNotAvailableTimes", { Teacher: "Bob", Slots: slots([0]) }),
      ...["C1", "C2"].map((Students) => time("StudentsSetNotAvailableTimes", { Students, Slots: slots([1, 2, 3, 4]) })),
      ...["C3", "C4"].map((Students) => time("StudentsSetNotAvailableTimes", { Students, Slots: slots([0]) })),
    );
    const s = share(m);
    expect(s.given.map((g) => g.teacher)).toEqual(["Ann", "Ann", "Bob", "Bob"]);
  });
  it("sees that a class's lessons with two part-time teachers can't be at once", () => {
    const m = school(1, 1, ["Ann", "Bob"]);
    // Ann and Cat are only there in one and the same hour, when class 1 has Cat already.
    const only = (Teacher: string) => time("TeacherNotAvailableTimes", { Teacher, Slots: slots([0, 1, 2, 3, 4]).slice(1) });
    m.activities.push({ ...m.activities[0], id: 2, subject: "Maths", teachers: ["Cat"], comments: "" });
    m.timeConstraints.push(only("Ann"), only("Cat"));
    busy(m, "Bob", 12); // or he would get it for being freer
    for (let seed = 1; seed < 6; seed++) expect(share(m, true, seed).given[0].teacher).toBe("Bob");
  });
  it("gives lessons that must start together to different teachers", () => {
    const m = school(4);
    m.timeConstraints.push(time("ActivitiesSameStartingTime", { ActivityIds: [1, 2] }), time("ActivitiesSameStartingTime", { ActivityIds: [3, 4] }));
    for (let seed = 1; seed < 10; seed++) {
      const t = share(m, true, seed).given.map((g) => g.teacher);
      expect(t[0]).not.toBe(t[1]);
      expect(t[2]).not.toBe(t[3]);
    }
    const n = school(1);
    busy(n, "Ann", 1);
    busy(n, "Bob", 6);
    n.timeConstraints.push(time("ActivitiesSameStartingTime", { ActivityIds: [1, n.activities[1].id] }));
    expect(share(n).given[0].teacher).toBe("Bob");
    expect(problems(give(m, [1, 2, 3, 4].map((id) => ({ id, teacher: "Ann" })))).join()).toMatch(/start at the same time/);
  });
  it("prefers a teacher who is there on enough days for the lessons to be on different ones", () => {
    const m = school(1, 3);
    m.timeConstraints.push(time("MinDaysBetweenActivities", { ConsecutiveIfSameDay: true, ActivityIds: [1, 2, 3], MinDays: 1 }, 95), time("TeacherNotAvailableTimes", { Teacher: "Ann", Slots: slots([2, 3, 4]) }));
    busy(m, "Bob", 6); // or he would get it for being freer
    for (let seed = 1; seed < 6; seed++) expect(share(m, true, seed).given[0].teacher).toBe("Bob");
  });
  it("leaves a lesson without a teacher when nobody has room, and says so", () => {
    const m = school(3);
    m.timeConstraints.push(...["Ann", "Bob"].map((Teacher) => time("TeacherNotAvailableTimes", { Teacher, Slots: slots([0, 1, 2, 3, 4]).slice(1) })));
    const s = share(m);
    expect(s.given.filter((g) => g.teacher === null)).toHaveLength(1);
    expect(s.problems).toEqual(["1 lesson has no teacher yet"]);
  });
  it("leaves alone the lessons that have a teacher, unless asked, and those settled by hand", () => {
    const m = give(school(4), [{ id: 1, teacher: "Ann" }, { id: 2, teacher: "Ann" }]);
    m.activities[2] = { ...m.activities[2], teachers: ["Cat"] };
    expect(share(m, false).given).toEqual([{ id: 4, teacher: "Bob", was: null }]);
    expect(share(m, true).given.map((g) => g.id)).toEqual([1, 2, 4]);
  });
  it("keeps apart the lessons and teachers to avoid", () => {
    const m = school(6);
    const avoid = [1, 2, 3].map((id) => ({ id, teacher: "Ann" }));
    for (let seed = 1; seed < 6; seed++) expect(shareOut(m, { again: true, seed, avoid }).given.slice(0, 3).map((g) => g.teacher)).toEqual(["Bob", "Bob", "Bob"]);
  });
  it("is the same for the same seed, and leaves the data as it was", () => {
    const m = school(12);
    const before = JSON.stringify(m);
    expect(share(m, true, 7)).toEqual(share(m, true, 7));
    expect(new Set([1, 2, 3, 4, 5].map((s) => JSON.stringify(share(m, true, s).given))).size).toBeGreaterThan(1);
    expect(JSON.stringify(m)).toBe(before);
  });
  it("finds nothing wrong only when the fit is real: `problems` finds a fault put into a sharing out", () => {
    const m = school(12);
    m.timeConstraints.push(time("TeacherNotAvailableTimes", { Teacher: "Ann", Slots: slots([1, 2, 3, 4]) }));
    const s = share(m);
    expect(s.problems).toEqual([]);
    expect(problems(give(m, s.given.map((g) => ({ ...g, teacher: "Ann" }))))).toEqual(["Ann can't fit 8 hours of their lessons into the times they are free"]);
  });
});

describe("saving a sharing out", () => {
  it("previews without changing anything, and saves what was given", () => {
    const m = school(4);
    const p = preview(m, { op: "shareTeachers", plan: { again: false, seed: 1 } })!.shared as Shared;
    expect(p.given).toHaveLength(4);
    const mine = p.given.map(({ id }) => ({ id, teacher: "Ann" }));
    expect(hoursOf(preview(m, { op: "shareTeachers", given: mine })!.shared as Shared)).toEqual({ Ann: 4, Bob: 0 });
    expect(edit(m, { op: "shareTeachers", given: mine }).activities.every((a) => a.teachers[0] === "Ann")).toBe(true);
  });
  it("refuses a teacher not on the list, a lesson without one, and an empty one", () => {
    const m = school(2);
    expect(refusal(m, { op: "shareTeachers", given: [{ id: 1, teacher: "Cat" }] })).toMatch(/isn't one of the possible/);
    expect(refusal(m, { op: "shareTeachers", given: [{ id: 9, teacher: "Ann" }] })).toMatch(/no list/);
    expect(refusal(m, { op: "shareTeachers", given: [{ id: 1, teacher: "Ann" }, { id: 1, teacher: "Bob" }] })).toMatch(/twice/);
    expect(refusal(m, { op: "shareTeachers" })).toMatch(/nothing to share/);
  });
});

describe("choosing while generating", () => {
  const made: string[] = [];
  afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
  /** A stand-in for FET: each go ends as told, with this many lessons placed, and names the lesson it got stuck on. */
  const play = async (m: FetModel, goes: { outcome: Outcome; placed: number; stuck?: number }[], limit = 60, more = () => true) => {
    const workDir = mkdtempSync(path.join(os.tmpdir(), "choose-"));
    made.push(workDir);
    const seen: Go[] = [];
    const r = await generateChoosing({
      model: m, limit, seed: 1, workDir, more,
      run: async (go) => {
        seen.push(go);
        const g = goes[go.number - 1];
        const outDir = path.join(go.workDir, "out");
        mkdirSync(path.join(outDir, "logs"), { recursive: true });
        if (g.stuck) writeFileSync(path.join(outDir, "logs", "difficult_activities.txt"), `Please check:\n\nNo: 1, Id: ${g.stuck} (x)\n`);
        const res: GenerateResult = { outcome: g.outcome, exitCode: 0, stdout: "", files: [], outDir, timetableFolder: g.outcome === "rejected" ? null : "timetables/x" };
        return { res, placed: g.placed };
      },
    });
    return { r, seen, workDir };
  };
  it("shares the time limit out", () => {
    expect(goesOf(19)).toEqual([19]);
    for (const l of [20, 30, 121, 3600]) expect(goesOf(l).reduce((a, b) => a + b)).toBe(l);
  });
  it("never shares out for long, since the worker says nothing meanwhile", () => {
    expect([5, 30, 100, 3600].map(shareMs)).toEqual([1000, 3000, 10000, 10000]);
  });
  it("chooses the missing teachers, and stops when FET has a timetable", async () => {
    const m = give(school(4), [{ id: 1, teacher: "Ann" }]);
    expect(chooses(m)).toBe(true);
    const { r, seen } = await play(m, [{ outcome: "solved", placed: 4 }]);
    expect(seen).toHaveLength(1);
    expect(r.teachers).toHaveLength(4);
    expect(r.teachers[0]).toEqual({ id: 1, teacher: "Ann" });
    expect(r.model.activities.every((a) => a.teachers.length === 1)).toBe(true);
    expect(m.activities[1].teachers).toEqual([]);
  });
  it("tries again without the teacher of the lesson FET got stuck on, and keeps the go that worked", async () => {
    const { r, seen, workDir } = await play(school(4), [{ outcome: "timed out", placed: 3, stuck: 2 }, { outcome: "solved", placed: 4 }]);
    expect(seen).toHaveLength(2);
    expect(seen[1].model.activities[1].teachers).not.toEqual(seen[0].model.activities[1].teachers);
    expect(r).toMatchObject({ goes: 2, kept: 2 });
    expect(r.model).toBe(seen[1].model);
    expect(readdirSync(workDir)).toEqual(["go2"]); // one go's files at a time
  });
  it("keeps the most lessons placed when none works, with that go's teachers and files", async () => {
    const { r, seen } = await play(school(4), [{ outcome: "timed out", placed: 1 }, { outcome: "timed out", placed: 3 }, { outcome: "timed out", placed: 2 }]);
    expect(r).toMatchObject({ goes: 3, kept: 2, res: { outcome: "timed out" } });
    expect(r.model).toBe(seen[1].model);
    expect(existsSync(r.res.outDir)).toBe(true);
  });
  it("tries again after a refusal, and stops at a stop, or without room", async () => {
    expect((await play(school(4), [{ outcome: "rejected", placed: 0 }, { outcome: "solved", placed: 4 }])).r.kept).toBe(2);
    const stopped = (await play(school(4), [{ outcome: "timed out", placed: 3 }, { outcome: "interrupted", placed: 1 }])).r;
    expect(stopped).toMatchObject({ kept: 1, goes: 2, res: { outcome: "interrupted" } });
    expect((await play(school(4), [{ outcome: "timed out", placed: 3 }], 60, () => false)).seen).toHaveLength(1);
    expect((await play(school(4), [{ outcome: "timed out", placed: 3 }], 10)).seen).toHaveLength(1);
  });
  it("shows in the comparison of two timetables", () => {
    const m = school(2);
    const place = [1, 2].map((activityId) => ({ activityId, day: 0, hour: activityId, room: "", realRooms: [] }));
    const a = { model: give(m, [{ id: 1, teacher: "Ann" }, { id: 2, teacher: "Bob" }]), placements: place };
    const b = { model: give(m, [{ id: 1, teacher: "Bob" }, { id: 2, teacher: "Bob" }]), placements: place };
    expect(movedLessons(a, b).map((x) => [x.activityId, x.change])).toEqual([[1, "teacher"]]);
  });
});
