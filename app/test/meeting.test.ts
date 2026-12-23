// Finding a time for some teachers to meet (src/edit/meeting.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { bestTimes, meetingTimes, rulesFor, teachersOf, timeName, withoutTime } from "../src/edit/meeting.js";
import { setTeacherTimes } from "../src/edit/unavailable.js";
import { emptyModel, type Activity, type FetModel, type Slot } from "../src/translator/model.js";
import type { Placement } from "../src/translator/results.js";

const act = (id: number, teachers: string[], duration = 1, more: Partial<Activity> = {}): Activity => ({
  id, groupId: 0, teachers, subject: "Maths", tags: [], students: ["7a"], duration, totalDuration: duration, number: null, active: true, comments: "", ...more,
});
const at = (activityId: number, day: number | null, hour: number | null): Placement => ({ activityId, day, hour, room: "", realRooms: [] });
function model(acts: Activity[], mode: FetModel["mode"] = "Official"): FetModel {
  const m = emptyModel(mode);
  m.days = ["Mon", "Tue"].map((name) => ({ name, longName: "" }));
  m.hours = ["1", "2", "3", "4"].map((name) => ({ name, longName: "" }));
  m.teachers = ["Ann", "Bob", "Cy"].map((name) => ({ ...emptyModel().teachers[0], name, longName: "", code: "", comments: "" })) as FetModel["teachers"];
  const set = (level: 0 | 1 | 2, name: string, below: string[]) => ({ name, longName: "", code: "", comments: "", level, number: 0, below, categories: [], permanent: false, separator: " " });
  m.studentsSets = [set(0, "Y7", ["7a", "7b"]), set(1, "7a", []), set(1, "7b", [])];
  m.activities = acts;
  return m;
}
const away = (m: FetModel, teacher: string, slots: Slot[], active = true) =>
  m.timeConstraints.push({ type: "TeacherNotAvailableTimes", weight: 100, active, comments: "", values: { Teacher: teacher, Slots: slots } });
const allFree = (m: FetModel, p: Placement[], who: string[], n = 1, rules?: FetModel) =>
  meetingTimes(m, p, who, n, rules).filter((t) => t.free === who.length).map((t) => timeName(m, t, n));

describe("a time to meet", () => {
  // Ann: Mon 1-2 (one double lesson) and Tue 4. Bob: Mon 4.
  const m = model([act(1, ["Ann"], 2), act(2, ["Bob"]), act(3, ["Ann"])]);
  const p = [at(1, 0, 0), at(2, 0, 3), at(3, 1, 3)];

  it("is when none of them teaches, counting every period of a long lesson", () => {
    expect(allFree(m, p, ["Ann"])).toEqual(["Mon 3", "Mon 4", "Tue 1", "Tue 2", "Tue 3"]);
    expect(allFree(m, p, ["Ann", "Bob"])).toEqual(["Mon 3", "Tue 1", "Tue 2", "Tue 3"]);
  });
  it("is free for the whole meeting, within one day", () => {
    expect(allFree(m, p, ["Ann", "Bob"], 2)).toEqual(["Tue 1, 2", "Tue 2, 3"]);
    expect(allFree(m, p, ["Ann", "Bob"], 3)).toEqual(["Tue 1, 2, 3"]);
    expect(allFree(m, p, ["Cy"], 4)).toEqual(["Mon 1, 2, 3, 4", "Tue 1, 2, 3, 4"]);
  });
  it("leaves out times marked not available, unless that constraint is off, and says which it is", () => {
    const x = model(m.activities);
    away(x, "Bob", [{ day: 1, hour: 0 }]);
    away(x, "Ann", [{ day: 1, hour: 1 }], false);
    expect(allFree(x, p, ["Ann", "Bob"])).toEqual(["Mon 3", "Tue 2", "Tue 3"]);
    away(x, "Cy", [{ day: 0, hour: 1 }]);
    expect(allFree(x, p, ["Cy"], 2).slice(0, 2)).toEqual(["Mon 3, 4", "Tue 1, 2"]);
    const times = meetingTimes(x, p, ["Ann", "Bob"], 1);
    expect(times.find((t) => t.day === 1 && t.hour === 0)!.people.map((q) => q.busy?.why)).toEqual([undefined, "not available"]);
    expect(times[0].people[0].busy).toMatchObject({ why: "teaching", activity: { id: 1 } });
  });
  it("counts a break as free, and marks it", () => {
    const x = model(m.activities);
    x.timeConstraints.push({ type: "BreakTimes", weight: 100, active: true, comments: "", values: { Slots: [{ day: 0, hour: 2 }] } });
    expect(meetingTimes(x, p, ["Ann"], 1).filter((t) => t.inBreak).map((t) => [timeName(x, t, 1), t.free])).toEqual([["Mon 3", 1]]);
    expect(meetingTimes(x, p, ["Ann"], 2).filter((t) => t.inBreak).map((t) => t.hour)).toEqual([1, 2]);
  });
  it("says where it falls in each one's day", () => {
    const around = (who: string, day: number) => meetingTimes(m, p, [who], 1).filter((t) => t.day === day && t.free).map((t) => t.people[0].around);
    expect(around("Ann", 1)).toEqual(Array(3).fill("before their first lesson"));
    expect(around("Ann", 0)).toEqual(Array(2).fill("after their last lesson"));
    expect(around("Bob", 1)).toEqual(Array(4).fill("day off"));
    const gap = meetingTimes(model([act(1, ["Ann"]), act(2, ["Ann"])]), [at(1, 0, 0), at(2, 0, 3)], ["Ann"], 2);
    expect(gap.find((t) => t.day === 0 && t.hour === 1)!.people[0].around).toBe("between lessons");
  });
  it("takes a morning and its afternoon as one day in the mornings-afternoons mode", () => {
    const x = model([act(1, ["Ann"])], "Mornings_Afternoons");
    const times = meetingTimes(x, [at(1, 0, 1)], ["Ann"], 1);
    expect(times.filter((t) => t.day === 1).map((t) => t.people[0].around)).toEqual(Array(4).fill("after their last lesson"));
  });
  it("is suggested first where nobody comes in on a day off, then where nobody would rather not, then the earliest", () => {
    // Bob has no lessons on Tuesday.
    expect(bestTimes(meetingTimes(m, p, ["Ann", "Bob"], 1)).map((t) => timeName(m, t, 1))).toEqual(["Mon 3", "Tue 1", "Tue 2", "Tue 3"]);
    // Cy only teaches on Tuesday, so Monday comes last though it is earlier in the week.
    const cy = model([act(1, ["Cy"])]);
    expect(bestTimes(meetingTimes(cy, [at(1, 1, 0)], ["Cy"], 1)).map((t) => timeName(cy, t, 1))).toEqual(["Tue 2", "Tue 3", "Tue 4", "Mon 1", "Mon 2", "Mon 3", "Mon 4"]);
    const x = model([...m.activities, act(4, ["Bob"])]);
    setTeacherTimes(x, "Bob", { must: [], wish: [{ day: 0, hour: 2, reason: "" }], wishWeight: 95, wishActive: true });
    const q = [...p, at(4, 1, 0)];
    const best = bestTimes(meetingTimes(x, q, ["Ann", "Bob"], 1));
    expect(best.map((t) => timeName(x, t, 1))).toEqual(["Tue 2", "Tue 3", "Mon 3"]);
    expect(best[2].people.map((y) => y.ratherNot)).toEqual([false, true]);
  });
  it("is the one the fewest would miss, when none suits everyone, and none when nobody is free", () => {
    const x = model(m.activities);
    away(x, "Bob", [0, 1, 2, 3].flatMap((hour) => [{ day: 0, hour }, { day: 1, hour }]));
    const best = bestTimes(meetingTimes(x, p, ["Ann", "Bob", "Cy"], 1));
    expect(best.every((t) => t.free === 2)).toBe(true);
    expect(best).toHaveLength(5);
    expect(bestTimes(meetingTimes(x, p, ["Bob"], 1))).toEqual([]);
  });
  it("uses the latest unavailable times, while the week is still the same", () => {
    const later = model(m.activities);
    away(later, "Ann", [{ day: 1, hour: 0 }]);
    expect(allFree(m, p, ["Ann", "Bob"], 1, rulesFor(m, later))).toEqual(["Mon 3", "Tue 2", "Tue 3"]);
    later.days[1].name = "Wed";
    expect(rulesFor(m, later)).toBe(m);
    later.days.pop();
    expect(rulesFor(m, later)).toBe(m);
  });
  it("may be needed by a lesson without a time", () => {
    const x = model([act(1, ["Ann"]), act(2, ["Bob"]), act(3, ["Ann"], 1, { active: false })]);
    expect(withoutTime(x, [at(1, null, null), at(2, 0, 0)], ["Ann"]).map((a) => a.id)).toEqual([1]);
    expect(withoutTime(x, [at(1, null, null), at(2, 0, 0)], ["Bob"])).toEqual([]);
  });
  it("can be for all who teach a subject, or a class with its year", () => {
    const x = model([act(1, ["Cy"], 1, { subject: "Art", students: ["Y7"] }), act(2, ["Ann"], 1, { students: ["7a"] }), act(3, ["Bob"], 1, { students: ["7b"] }), act(4, ["Bob"], 1, { subject: "Art", active: false })]);
    expect(teachersOf(x, { subject: "Art" })).toEqual(["Cy"]);
    expect(teachersOf(x, { students: "7a" })).toEqual(["Ann", "Cy"]);
    expect(teachersOf(x, { students: "Y7" })).toEqual(["Ann", "Bob", "Cy"]);
  });
});
