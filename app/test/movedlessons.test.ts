// Comparing two generated timetables (src/edit/movedlessons.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { changedBy, lessonsOf, movedLessons, relatedSets } from "../src/edit/movedlessons.js";
import { emptyModel, type Activity, type FetModel } from "../src/translator/model.js";
import type { Placement } from "../src/translator/results.js";

const act = (id: number, teachers: string[], students: string[], active = true): Activity => ({
  id, groupId: 0, teachers, subject: "Maths", tags: [], students, duration: 1, totalDuration: 1, number: null, active, comments: "",
});
function model(acts: Activity[]): FetModel {
  const m = emptyModel();
  m.days = ["Mon", "Tue"].map((name) => ({ name, longName: "" }));
  m.hours = ["1", "2", "3"].map((name) => ({ name, longName: "" }));
  const set = (level: 0 | 1 | 2, name: string, below: string[]) => ({ name, longName: "", code: "", comments: "", level, number: 0, below, categories: [], permanent: false, separator: " " });
  m.studentsSets = [set(0, "Y7", ["7a", "7b"]), set(1, "7a", ["7a-fr"]), set(1, "7b", []), set(2, "7a-fr", []), set(0, "Y8", [])];
  m.years = ["Y7", "Y8"];
  m.activities = acts;
  return m;
}
const at = (activityId: number, day: number | null, hour: number | null, room = ""): Placement => ({ activityId, day, hour, room, realRooms: [] });

describe("moved lessons", () => {
  const acts = [act(1, ["Ann"], ["7a"]), act(2, ["Bob"], ["7b"]), act(3, ["Ann", "Bob"], ["Y7"]), act(4, ["Cy"], ["7a-fr"]), act(5, ["Cy"], ["Y8"]), act(6, ["Dee"], ["Y8"], false)];
  const a = { model: model(acts), placements: [at(1, 0, 0, "R1"), at(2, 0, 1, "R1"), at(3, 1, 0), at(4, null, null), at(5, 1, 2), at(6, 0, 0)] };
  const b = { model: model(acts), placements: [at(1, 0, 0, "R1"), at(2, 0, 1, "R2"), at(3, 1, 1), at(4, 0, 2), at(5, null, null), at(6, 1, 1)] };
  const lessons = movedLessons(a, b);
  it("lists each lesson whose time or room differs, in the later one's order, and leaves out the same and the inactive", () => {
    expect(lessons.map((l) => [l.activityId, l.change])).toEqual([
      [2, "room"],
      [3, "moved"],
      [4, "placed"],
      [5, "unplaced"],
    ]);
    expect(lessons[1].before).toEqual({ day: "Tue", hour: "1", room: "" });
    expect(lessons[1].after).toEqual({ day: "Tue", hour: "2", room: "" });
    expect(lessons[0].before?.room).toBe("R1");
    expect(lessons[0].after?.room).toBe("R2");
  });
  it("names lessons only in one of them, by FET's activity id", () => {
    const later = { model: model([...acts.filter((x) => x.id !== 2), act(7, ["Ann"], ["7b"])]), placements: [...b.placements, at(7, 1, 0)] };
    const l = movedLessons(a, later);
    expect(l.filter((x) => x.change === "added").map((x) => x.activityId)).toEqual([7]);
    expect(l.filter((x) => x.change === "removed").map((x) => [x.activityId, x.before?.hour])).toEqual([[2, "2"]]);
  });
  it("reads days and hours by each timetable's own names", () => {
    const renamed = model(acts);
    renamed.days[1].name = "Tuesday";
    const l = movedLessons(a, { model: renamed, placements: a.placements.map((p) => (p.activityId === 3 ? at(3, 1, 0) : p)) });
    expect(l).toEqual([]);
    const l2 = movedLessons(a, { model: renamed, placements: a.placements.map((p) => (p.activityId === 3 ? at(3, 1, 1) : p)) });
    expect(l2[0].after?.day).toBe("Tuesday");
  });
  it("are found for a teacher, or for a students set with the sets above and below it", () => {
    const m = b.model;
    expect(lessonsOf(lessons, m, { teacher: "Ann" }).map((l) => l.activityId)).toEqual([3]);
    expect([...relatedSets(m, "7a")].sort()).toEqual(["7a", "7a-fr", "Y7"]);
    expect([...relatedSets(m, "7a-fr")].sort()).toEqual(["7a", "7a-fr", "Y7"]);
    expect([...relatedSets(m, "Y7")].sort()).toEqual(["7a", "7a-fr", "7b", "Y7"]);
    expect(lessonsOf(lessons, m, { students: "7a" }).map((l) => l.activityId)).toEqual([3, 4]);
    expect(lessonsOf(lessons, m, { students: "7b" }).map((l) => l.activityId)).toEqual([2, 3]);
    expect(lessonsOf(lessons, m, null)).toHaveLength(4);
  });
  it("count the changed lessons of each teacher and set, most first", () => {
    expect(changedBy(lessons, "teachers")).toEqual([
      { name: "Bob", count: 2 },
      { name: "Cy", count: 2 },
      { name: "Ann", count: 1 },
    ]);
    expect(changedBy(lessons, "students").map((x) => x.name)).toEqual(["7a-fr", "7b", "Y7", "Y8"]);
  });
});
