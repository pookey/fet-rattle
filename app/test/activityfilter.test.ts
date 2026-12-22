// FET's advanced filter for locking and unlocking (src/edit/activityfilter.ts and lock.ts's "filter"). The three texts it searches
// are checked against FET itself by scripts/activityfilter-check.ts; these tests check the filter and what it locks.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { type ActivityFilter, describeActivity, describer, filtered, filterOk, relatedTo } from "../src/edit/activityfilter.js";
import { applyEdit, type Edit, preview } from "../src/edit/index.js";
import { pickSafely, TOO_SLOW } from "../src/edit/filter-safely.js";
import type { Constraint, FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const act = (id: number, teacher: string, subject: string, students: string, opts: { d?: number; total?: number; group?: number; active?: boolean; tag?: string; comments?: string } = {}) =>
  `<Activity>${teacher ? `<Teacher>${teacher}</Teacher>` : ""}<Subject>${subject}</Subject>${opts.tag ? `<Activity_Tag>${opts.tag}</Activity_Tag>` : ""}<Students>${students}</Students><Duration>${opts.d ?? 1}</Duration><Total_Duration>${opts.total ?? opts.d ?? 1}</Total_Duration><Id>${id}</Id><Activity_Group_Id>${opts.group ?? 0}</Activity_Group_Id><Active>${opts.active ?? true}</Active><Comments>${opts.comments ?? ""}</Comments></Activity>`;
const ACTS = [
  act(1, "Ann", "Maths", "7a"),
  act(2, "Bob", "English", "7b", { tag: "Lab" }),
  act(3, "Ann", "Maths", "7b", { d: 2, total: 3, group: 3 }),
  act(4, "Ann", "Maths", "7b", { d: 1, total: 3, group: 3 }),
  act(5, "Bob", "Art", "7a", { active: false, comments: "Spring only" }),
].join("");
const tna = `<ConstraintTeacherNotAvailableTimes><Weight_Percentage>100</Weight_Percentage><Teacher>Bob</Teacher><Number_of_Not_Available_Times>0</Number_of_Not_Available_Times><Active>true</Active><Comments></Comments></ConstraintTeacherNotAvailableTimes>`;
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>3</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour><Hour><Name>3</Name></Hour></Hours_List><Subjects_List><Subject><Name>Maths</Name></Subject><Subject><Name>English</Name></Subject><Subject><Name>Art</Name></Subject></Subjects_List><Activity_Tags_List><Activity_Tag><Name>Lab</Name><Printable>true</Printable></Activity_Tag></Activity_Tags_List><Teachers_List><Teacher><Name>Ann</Name></Teacher><Teacher><Name>Bob</Name></Teacher></Teachers_List><Students_List><Year><Name>7a</Name><Number_of_Students>20</Number_of_Students></Year><Year><Name>7b</Name><Number_of_Students>25</Number_of_Students></Year></Students_List><Activities_List>${ACTS}</Activities_List><Rooms_List><Room><Name>R</Name><Building></Building><Capacity>30</Capacity><Virtual>false</Virtual></Room></Rooms_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime>${tna}</Time_Constraints_List><Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const base = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const L = (id: number, day: number, hour: number, room = "R") => ({ id, day, hour, room, realRooms: [] as string[] });
const LESSONS = [L(1, 0, 0), L(2, 0, 1), L(3, 1, 0), L(4, 1, 2), L(5, 0, 2)];
const F = (rows: ActivityFilter["rows"], all = true, caseSensitive = false): ActivityFilter => ({ all, caseSensitive, rows });
const row = (text: string, how: ActivityFilter["rows"][number]["how"] = "contains", on: ActivityFilter["rows"][number]["on"] = "description") => ({ on, how, text });
const ok = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const refusal = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  return a.ok ? null : a.refusal;
};
const times = (m: FetModel) => m.timeConstraints.filter((c) => c.type === "ActivityPreferredStartingTime").map((c) => c.values.ActivityId);
const rooms = (m: FetModel) => m.spaceConstraints.filter((c) => c.type === "ActivityPreferredRoom").map((c) => c.values.ActivityId);

describe("an activity's description, as FET writes it", () => {
  it("marks split parts, inactive activities, tags, a given number of students and comments", () => {
    const d = base.activities.map(describeActivity);
    expect(d[0]).toBe("1 - 1 - Ann - Maths - 7a");
    expect(d[1]).toBe("2 - 1 - Bob - English - Lab - 7b");
    expect(d[2]).toBe("3 -     2/3 - Ann - Maths - 7b");
    expect(d[3]).toBe("    4 - 1/3 - Ann - Maths - 7b");
    expect(d[4]).toBe("5 - ✗ - 1 - Bob - Art - 7a - Spring only");
  });
  it("in detail, counts the students of the sets, and lists the constraints about the activity", () => {
    const t = describer(base);
    expect(t.detailed(base.activities[2])).toContain("Component number=1 (in a larger split activity)\n");
    expect(t.detailed(base.activities[3])).toContain("Component number=2 (in a larger split activity)\n");
    expect(t.detailed(base.activities[0])).toContain("Total number of students=20 (computed)\n");
    expect(t.withConstraints(base.activities[1])).toContain("A teacher is not available\nWeight (percentage)=100%\nTeacher=Bob\n");
    expect(t.withConstraints(base.activities[0])).not.toContain("A teacher is not available");
  });
});

describe("the filter", () => {
  const d = describer(base);
  const pick = (f: ActivityFilter) => base.activities.filter((a) => filterOk(f, d, a)).map((a) => a.id);
  it("contains or doesn't, ignoring case unless asked", () => {
    expect(pick(F([row("ann")]))).toEqual([1, 3, 4]);
    expect(pick(F([row("ann")], true, true))).toEqual([]);
    expect(pick(F([row("Ann", "notContains")]))).toEqual([2, 5]);
  });
  it("matches regular expressions, and one that can't be read matches nothing", () => {
    expect(pick(F([row("^ *[34] ", "regexp")]))).toEqual([3, 4]);
    expect(pick(F([row("english|art", "regexp")]))).toEqual([2, 5]);
    expect(pick(F([row("english|art", "notRegexp")]))).toEqual([1, 3, 4]);
    expect(pick(F([row("english|art", "regexp")], true, true))).toEqual([]);
    expect(pick(F([row("(", "regexp")]))).toEqual([]);
    expect(pick(F([row("(", "notRegexp")]))).toEqual([1, 2, 3, 4, 5]);
  });
  it("needs every row with All, one with Any", () => {
    expect(pick(F([row("Ann"), row("7b")]))).toEqual([3, 4]);
    expect(pick(F([row("Art"), row("English")], false))).toEqual([2, 5]);
  });
  it("searches the detailed texts too", () => {
    expect(pick(F([row("Activity tag=Lab", "contains", "detailed")]))).toEqual([2]);
    expect(pick(F([row("A teacher is not available", "contains", "withConstraints")]))).toEqual([2, 5]);
  });
  it("is refused with no rows, or a regular expression it can't read", () => {
    expect(refusal(base, { op: "unlockMany", which: { kind: "filter", filter: F([]) }, time: true, space: true })).toBe("Give the filter at least one row");
    expect(refusal(base, { op: "lockMany", lessons: LESSONS, which: { kind: "filter", filter: F([row("(", "regexp")]) }, time: true, space: true })).toMatch(/isn't a regular expression/);
  });
});

describe("constraints related to an activity", () => {
  const rel = relatedTo(base);
  const c = (type: string, values: Record<string, unknown>): Constraint => ({ type, weight: 100, active: true, comments: "", values: values as Constraint["values"] });
  it("follow FET's isRelatedToActivity for filters of preferred times", () => {
    const [a1, a2, a3, a4] = base.activities;
    expect(rel(c("ActivitiesPreferredTimeSlots", { Teacher: "Ann", Students: "", Subject: "", ActivityTag: "", Duration: -1, PreferredTimeSlots: [] }), a1)).toBe(true);
    expect(rel(c("ActivitiesPreferredTimeSlots", { Teacher: "Ann", Students: "", Subject: "", ActivityTag: "", Duration: 2, PreferredTimeSlots: [] }), a1)).toBe(false);
    expect(rel(c("ActivitiesPreferredTimeSlots", { Teacher: "Bob", Students: "", Subject: "", ActivityTag: "", Duration: -1, PreferredTimeSlots: [] }), a1)).toBe(false);
    expect(rel(c("ActivitiesEndStudentsDay", { Teacher: "", Students: "7a", Subject: "Art", ActivityTag: "", ActivityTagName: "" }), a1)).toBe(false);
    expect(rel(c("ActivitiesPreferredTimeSlots", { Teacher: "", Students: "7b", Subject: "", ActivityTag: "Lab", Duration: -1, PreferredTimeSlots: [] }), a2)).toBe(true);
    expect(rel(c("SubactivitiesPreferredTimeSlots", { ComponentNumber: 2, Teacher: "", Students: "", Subject: "Maths", ActivityTag: "", Duration: -1, PreferredTimeSlots: [] }), a3)).toBe(false);
    expect(rel(c("SubactivitiesPreferredTimeSlots", { ComponentNumber: 2, Teacher: "", Students: "", Subject: "Maths", ActivityTag: "", Duration: -1, PreferredTimeSlots: [] }), a4)).toBe(true);
    expect(rel(c("ActivityPreferredStartingTime", { ActivityId: 4, Day: 0, Hour: 0, PermanentlyLocked: false }), a4)).toBe(true);
    expect(rel(c("MinDaysBetweenActivities", { ActivityIds: [3, 4], MinDays: 1, ConsecutiveIfSameDay: true }), a1)).toBe(false);
  });
});

describe("locking and unlocking with the filter", () => {
  const ann = F([row("Ann")]);
  it("locks the active, placed activities it picks, in the activities' order", () => {
    const m = ok(base, { op: "lockMany", lessons: LESSONS.filter((l) => l.id !== 4), which: { kind: "filter", filter: ann }, time: true, space: true });
    expect(times(m)).toEqual([1, 3]);
    expect(rooms(m)).toEqual([1, 3]);
  });
  it("never picks an inactive activity for locking", () => {
    expect(refusal(base, { op: "lockMany", lessons: LESSONS, which: { kind: "filter", filter: F([row("Art")]) }, time: true, space: true })).toMatch(/There were added 0 locking time constraints/);
  });
  it("unlocks what it picks, inactive activities too, but not permanent locks, with FET's message when nothing goes", () => {
    const locked = ok(base, { op: "lockMany", lessons: LESSONS, which: { kind: "all" }, time: true, space: true });
    const m = ok(locked, { op: "unlockMany", which: { kind: "filter", filter: ann }, time: true, space: false });
    expect(times(m)).toEqual([2]);
    expect(rooms(m)).toEqual([1, 2, 3, 4]);
    const perm = structuredClone(locked);
    for (const c of perm.timeConstraints) if (c.type === "ActivityPreferredStartingTime") c.values.PermanentlyLocked = true;
    expect(refusal(perm, { op: "unlockMany", which: { kind: "filter", filter: ann }, time: true, space: false })).toBe(
      "There were removed 0 locking time constraints and 0 locking space constraints. There were not removed 3 locking time constraints and 0 locking space constraints, because these activities were permanently locked",
    );
    // An inactive activity's lock, as one made in FET before the activity was turned off.
    const off = structuredClone(base);
    off.timeConstraints.push({ type: "ActivityPreferredStartingTime", weight: 100, active: true, comments: "", values: { ActivityId: 5, Day: 0, Hour: 2, PermanentlyLocked: false } });
    expect(times(ok(off, { op: "unlockMany", which: { kind: "filter", filter: F([row("Art")]) }, time: true, space: true }))).toEqual([]);
  });
  it("unlocks rooms alone, keeps permanent locks among others, and a virtual room's lock without real rooms", () => {
    const locked = ok(base, { op: "lockMany", lessons: LESSONS, which: { kind: "all" }, time: true, space: true });
    expect(rooms(ok(locked, { op: "unlockMany", which: { kind: "filter", filter: ann }, time: false, space: true }))).toEqual([2]);
    const some = structuredClone(locked);
    some.timeConstraints.find((c) => c.values.ActivityId === 1)!.values.PermanentlyLocked = true;
    expect(times(ok(some, { op: "unlockMany", which: { kind: "filter", filter: ann }, time: true, space: false }))).toEqual([1, 2]);
    const v = structuredClone(locked);
    v.rooms.push({ ...structuredClone(v.rooms[0]), name: "V", virtual: true });
    v.spaceConstraints.find((c) => c.type === "ActivityPreferredRoom" && c.values.ActivityId === 1)!.values.Room = "V";
    expect(rooms(ok(v, { op: "unlockMany", which: { kind: "filter", filter: ann }, time: true, space: true }))).toEqual([1, 2]);
  });
  it("shows what it picks, with FET's counts", () => {
    const p = preview(base, { op: "unlockMany", which: { kind: "filter", filter: F([row("Ann|Bob", "regexp")]) }, time: true, space: true });
    expect(p?.picked).toMatchObject({ number: [4, 5], duration: [5, 6] });
    const l = preview(base, { op: "lockMany", lessons: LESSONS, which: { kind: "filter", filter: ann }, time: true, space: true });
    expect(l).toMatchObject({ timeConstraints: 3, spaceConstraints: 3, picked: { number: [3, 3] } });
    expect(filtered(base, ann)).toEqual([1, 3, 4]);
  });
});

describe("running a filter's regular expressions on the server", () => {
  it("picks as the filter does, and a regular expression that backtracks badly is stopped without holding the thread", async () => {
    expect(await pickSafely(base, F([row("english|art", "regexp")]))).toEqual([2, 5]);
    expect(await pickSafely(base, F([row("Ann")]))).toEqual([1, 3, 4]);
    const slow = structuredClone(base);
    slow.activities[0].comments = `${"a".repeat(40)}!`;
    let ticks = 0;
    const timer = setInterval(() => ticks++, 50);
    const started = Date.now();
    const r = await pickSafely(slow, F([row("(\\w+)+$", "regexp")]), 500);
    clearInterval(timer);
    expect(r).toBe(TOO_SLOW);
    expect(Date.now() - started).toBeLessThan(3000);
    // The thread went on answering while the worker ran.
    expect(ticks).toBeGreaterThan(3);
  });
  it("uses the ids the server worked out, when it has them", () => {
    const sent = { ...F([row("Ann")]), picked: [2] };
    expect(filtered(base, sent)).toEqual([2]);
  });
});
