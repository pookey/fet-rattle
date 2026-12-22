// Locking and unlocking the lessons that end each students' day, as FET's advanced lock/unlock (src/edit/lock.ts endOfDay).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit } from "../src/edit/index.js";
import { endOfDay } from "../src/edit/lock.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const act = (id: number, students: string, d = 1, active = true) =>
  `<Activity><Teacher>T</Teacher><Subject>S</Subject><Students>${students}</Students><Duration>${d}</Duration><Total_Duration>${d}</Total_Duration><Id>${id}</Id><Activity_Group_Id>0</Activity_Group_Id><Active>${active}</Active><Comments></Comments></Activity>`;
const sub = (s: string) => `<Subgroup><Name>${s}</Name><Number_of_Students>3</Number_of_Students><Comments></Comments></Subgroup>`;
const group = (name: string, subs: string[] = []) => `<Group><Name>${name}</Name><Number_of_Students>6</Number_of_Students><Comments></Comments>${subs.map(sub).join("")}</Group>`;
const year = (name: string, groups: string) => `<Year><Name>${name}</Name><Number_of_Students>20</Number_of_Students><Comments></Comments>${groups}</Year>`;
const hours = [1, 2, 3, 4].map((h) => `<Hour><Name>${h}</Name></Hour>`).join("");
// Y has G1 (subgroups S1, S2) and G2 (no subgroups, so an automatic one); Z has no groups. The activities list isn't in id order.
const ACTS = [act(8, "Z"), act(9, "Y"), act(2, "S1", 2), act(3, "S2"), act(4, "G2"), act(5, "Z"), act(6, "Y"), act(7, "Z", 1, false), act(1, "G1")].join("");
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>4</Number_of_Hours>${hours}</Hours_List><Subjects_List><Subject><Name>S</Name></Subject></Subjects_List><Teachers_List><Teacher><Name>T</Name></Teacher></Teachers_List><Students_List>${year("Y", group("G1", ["S1", "S2"]) + group("G2"))}${year("Z", "")}</Students_List><Activities_List>${ACTS}</Activities_List><Rooms_List><Room><Name>R</Name><Building></Building><Capacity>30</Capacity><Virtual>false</Virtual></Room></Rooms_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List><Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const base = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const L = (id: number, day: number, hour: number, room = "R") => ({ id, day, hour, room, realRooms: [] as string[] });
// Monday: 9 (Y) at 1, 1 (G1) at 2, then 2 (S1, hours 3-4), 3 (S2) at 3, 4 (G2) at 3; Z: 8 at 1, 7 (inactive) at 2.
// Tuesday: 5 (Z) at 1, 6 (Y) at 2.
const LESSONS = [L(9, 0, 0), L(1, 0, 1), L(2, 0, 2), L(3, 0, 2), L(4, 0, 2), L(8, 0, 0), L(7, 0, 1), L(5, 1, 0), L(6, 1, 1, "")];
const ok = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const refusal = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  return a.ok ? null : a.refusal;
};
const times = (m: FetModel) => m.timeConstraints.filter((c) => c.type === "ActivityPreferredStartingTime").map((c) => [c.values.ActivityId, c.values.Day, c.values.Hour]);
const rooms = (m: FetModel) => m.spaceConstraints.filter((c) => c.type === "ActivityPreferredRoom").map((c) => c.values.ActivityId);
const lockTime = (id: number, day: number, hour: number, permanent = false) => ({
  type: "ActivityPreferredStartingTime",
  weight: 100,
  active: true,
  comments: "",
  values: { ActivityId: id, Day: day, Hour: hour, PermanentlyLocked: permanent },
});

describe("the lessons that end the students' days", () => {
  it("are, for each smallest set (automatic ones too) and day, the lesson in its last busy hour, sorted by id", () => {
    // S1 Mon: 2 (ends hour 4); S2 Mon: 3; G2's automatic subgroup Mon: 4; Z's Mon: 8 (7 is inactive); Z Tue: 5; Y's sets Tue: 6.
    expect(endOfDay(base, LESSONS)).toEqual([2, 3, 4, 5, 6, 8]);
  });
  it("pass over lessons of activities that are gone", () => {
    // 99 isn't an activity. (A lesson's length can't change which ends a day: one set's lessons don't overlap.)
    expect(endOfDay(base, [L(2, 0, 0), L(1, 0, 2), L(99, 0, 3)])).toEqual([1]);
    expect(endOfDay(base, [L(1, 0, 0), L(2, 0, 1), L(99, 0, 3)])).toEqual([1, 2]);
  });
});

describe("locking the ends of the students' days", () => {
  it("adds 100% times and rooms in id order, not twice, none for a lesson without a room", () => {
    const start = { ...base, timeConstraints: [...base.timeConstraints, lockTime(3, 0, 2)] };
    const m = ok(start, { op: "lockMany", lessons: LESSONS, which: { kind: "endOfDay" }, time: true, space: true });
    expect(times(m)).toEqual([[3, 0, 2], [2, 0, 2], [4, 0, 2], [5, 1, 0], [6, 1, 1], [8, 0, 0]]);
    expect(rooms(m)).toEqual([2, 3, 4, 5, 8]);
    const again = refusal(m, { op: "lockMany", lessons: LESSONS, which: { kind: "endOfDay" }, time: true, space: false });
    expect(again).toContain("There were added 0 locking time constraints and 0 locking space constraints. There were not added 6");
  });
});

describe("unlocking the ends of the students' days", () => {
  it("takes out their 100% times and rooms, active or not, but not permanent locks or other lessons' locks", () => {
    const start = ok(base, { op: "lockMany", lessons: LESSONS, which: { kind: "all" }, time: true, space: true });
    start.timeConstraints.push(lockTime(4, 0, 2, true));
    start.timeConstraints.find((c) => c.values.ActivityId === 5)!.active = false;
    const m = ok(start, { op: "unlockMany", which: { kind: "endOfDay" }, lessons: LESSONS, time: true, space: true });
    expect(times(m)).toEqual([[9, 0, 0], [1, 0, 1], [4, 0, 2]]);
    expect(rooms(m)).toEqual([9, 1]);
    const t = ok(start, { op: "unlockMany", which: { kind: "endOfDay" }, lessons: LESSONS, time: true, space: false });
    expect(rooms(t)).toEqual([8, 9, 2, 3, 4, 5, 1]);
  });
  it("says so, as FET, when nothing could be taken out", () => {
    const start = { ...base, timeConstraints: [...base.timeConstraints, lockTime(4, 0, 2, true), lockTime(9, 0, 0)] };
    expect(refusal(start, { op: "unlockMany", which: { kind: "endOfDay" }, lessons: LESSONS, time: true, space: true })).toBe(
      "There were removed 0 locking time constraints and 0 locking space constraints. There were not removed 1 locking time constraints and 0 locking space constraints, because these activities were permanently locked",
    );
  });
});
