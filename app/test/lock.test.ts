// Locking lessons as FET's timetable views do, and moving one (src/edit/lock.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit } from "../src/edit/index.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const act = (id: number, d: number) =>
  `<Activity><Teacher>T</Teacher><Subject>S</Subject><Duration>${d}</Duration><Total_Duration>${d}</Total_Duration><Id>${id}</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments></Comments></Activity>`;
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>3</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour><Hour><Name>3</Name></Hour></Hours_List><Subjects_List><Subject><Name>S</Name></Subject></Subjects_List><Teachers_List><Teacher><Name>T</Name></Teacher></Teachers_List><Activities_List>${act(1, 1)}${act(2, 2)}</Activities_List><Rooms_List><Room><Name>R</Name><Building></Building><Capacity>30</Capacity><Virtual>false</Virtual></Room><Room><Name>V</Name><Building></Building><Capacity>30</Capacity><Virtual>true</Virtual><Number_of_Sets_of_Real_Rooms>1</Number_of_Sets_of_Real_Rooms><Set_of_Real_Rooms><Number_of_Real_Rooms>1</Number_of_Real_Rooms><Real_Room>R</Real_Room></Set_of_Real_Rooms></Room></Rooms_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List><Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const base = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const ok = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const times = (m: FetModel) => m.timeConstraints.filter((c) => c.type === "ActivityPreferredStartingTime").map((c) => [c.values.ActivityId, c.values.Day, c.values.Hour, c.values.PermanentlyLocked]);
const rooms = (m: FetModel) => m.spaceConstraints.filter((c) => c.type === "ActivityPreferredRoom").map((c) => [c.values.ActivityId, c.values.Room, c.values.RealRooms]);
const lesson = { id: 1, day: 1, hour: 2, room: "R", realRooms: [] as string[] };

describe("locking a lesson where the timetable put it", () => {
  it("adds a 100% starting time and room, not permanently locked, which FET writes", () => {
    const m = ok(base, { op: "lock", lesson, time: true, space: true });
    expect(times(m)).toEqual([[1, 1, 2, false]]);
    expect(rooms(m)).toEqual([[1, "R", []]]);
    const out = writeFet(m);
    expect(out.replace(/\s+/g, "")).toContain("<ConstraintActivityPreferredStartingTime><Weight_Percentage>100</Weight_Percentage><Activity_Id>1</Activity_Id><Day>Tue</Day><Hour>3</Hour><Permanently_Locked>false</Permanently_Locked>");
  });

  it("is a toggle: locking again takes out every lock of that kind but the permanent ones", () => {
    let m = ok(base, { op: "lock", lesson, time: true, space: true });
    m = ok(m, { op: "move", id: 1, to: { day: 0, hour: 0 } }); // a lock at another time
    m.timeConstraints.push({ type: "ActivityPreferredStartingTime", weight: 100, active: true, comments: "", values: { ActivityId: 1, Day: 1, Hour: 2, PermanentlyLocked: false } });
    m.timeConstraints.push({ type: "ActivityPreferredStartingTime", weight: 100, active: true, comments: "", values: { ActivityId: 1, Day: 0, Hour: 1, PermanentlyLocked: true } });
    m.timeConstraints.push({ type: "ActivityPreferredStartingTime", weight: 90, active: true, comments: "", values: { ActivityId: 1, Day: 0, Hour: 2, PermanentlyLocked: false } });
    const u = ok(m, { op: "lock", lesson, time: true, space: false });
    expect(times(u)).toEqual([[1, 0, 1, true], [1, 0, 2, false]]);
    expect(rooms(u)).toEqual([[1, "R", []]]);
    const v = ok(u, { op: "lock", lesson, time: false, space: true });
    expect(rooms(v)).toEqual([]);
  });

  it("adds a second lock when the one there is at another time, as FET does", () => {
    const m = ok(ok(base, { op: "move", id: 1, to: { day: 1, hour: 0 } }), { op: "lock", lesson, time: true, space: false });
    expect(times(m)).toEqual([[1, 1, 0, false], [1, 1, 2, false]]);
  });

  it("keeps the real rooms of a virtual room, compared as a set; and of a virtual room takes out only locks naming real rooms", () => {
    const v = { ...lesson, room: "V", realRooms: ["R"] };
    let m = ok(base, { op: "lock", lesson: v, time: false, space: true });
    expect(rooms(m)).toEqual([[1, "V", ["R"]]]);
    // A real room has no real rooms of its own, whatever the timetable says.
    expect(rooms(ok(base, { op: "lock", lesson: { ...lesson, realRooms: ["R"] }, time: false, space: true }))).toEqual([[1, "R", []]]);
    m.spaceConstraints.push({ type: "ActivityPreferredRoom", weight: 100, active: true, comments: "", values: { ActivityId: 1, Room: "V", RealRooms: [], PermanentlyLocked: false } });
    m = ok(m, { op: "lock", lesson: v, time: false, space: true });
    expect(rooms(m)).toEqual([[1, "V", []]]);
  });

  it("refuses when nothing changes: no room, or only a permanent lock", () => {
    expect(applyEdit(base, { op: "lock", lesson: { ...lesson, room: "" }, time: false, space: true })).toEqual({ ok: false, refusal: "Nothing to lock: this lesson has no room" });
    const m = structuredClone(base);
    m.timeConstraints.push({ type: "ActivityPreferredStartingTime", weight: 100, active: true, comments: "", values: { ActivityId: 1, Day: 1, Hour: 2, PermanentlyLocked: true } });
    const r = applyEdit(m, { op: "lock", lesson, time: true, space: false });
    expect(r.ok).toBe(false);
    expect((r as { refusal: string }).refusal).toMatch(/will not be removed, because it is permanently locked/);
    expect(applyEdit(base, { op: "lock", lesson: { ...lesson, id: 9 }, time: true, space: false })).toEqual({ ok: false, refusal: "Invalid selected activity" });
  });
});

describe("moving a lesson", () => {
  it("locks it at the new time in place of its other time locks, and putting it back only unlocks", () => {
    let m = ok(base, { op: "lock", lesson, time: true, space: true });
    m = ok(m, { op: "move", id: 1, to: { day: 0, hour: 1 } });
    expect(times(m)).toEqual([[1, 0, 1, false]]);
    expect(rooms(m)).toEqual([[1, "R", []]]);
    m = ok(m, { op: "move", id: 1, to: null });
    expect(times(m)).toEqual([]);
    expect(applyEdit(m, { op: "move", id: 1, to: null })).toEqual({ ok: false, refusal: "This lesson isn't locked" });
  });

  it("refuses a time where the lesson doesn't fit, and a permanently locked lesson", () => {
    expect(applyEdit(base, { op: "move", id: 2, to: { day: 0, hour: 2 } })).toEqual({ ok: false, refusal: "This lesson lasts 2 hours, so it can't start there" });
    expect(applyEdit(base, { op: "move", id: 2, to: { day: 2, hour: 0 } }).ok).toBe(false);
    expect(ok(base, { op: "move", id: 2, to: { day: 1, hour: 1 } }).timeConstraints.length).toBe(2);
    const m = structuredClone(base);
    m.timeConstraints.push({ type: "ActivityPreferredStartingTime", weight: 100, active: true, comments: "", values: { ActivityId: 1, Day: 1, Hour: 2, PermanentlyLocked: true } });
    expect(applyEdit(m, { op: "move", id: 1, to: { day: 0, hour: 0 } }).ok).toBe(false);
  });
});

describe("unlocking every lesson", () => {
  it("takes out 100% times with a day and hour, and rooms (of a virtual room only those naming real rooms), active or not, but not permanent ones", () => {
    const m = structuredClone(base);
    const t = (id: number, w: number, day: number, perm: boolean, active = true) => ({ type: "ActivityPreferredStartingTime", weight: w, active, comments: "", values: { ActivityId: id, Day: day, Hour: 0, PermanentlyLocked: perm } });
    const r = (id: number, room: string, real: string[], perm: boolean) => ({ type: "ActivityPreferredRoom", weight: 100, active: true, comments: "", values: { ActivityId: id, Room: room, RealRooms: real, PermanentlyLocked: perm } });
    m.timeConstraints.push(t(1, 100, 0, false), t(2, 100, 1, true), t(1, 95, 0, false), t(2, 100, 0, false, false));
    m.spaceConstraints.push(r(1, "R", [], false), r(2, "R", [], true), r(1, "V", [], false), r(2, "V", ["R"], false));
    const u = ok(m, { op: "unlockAll", time: true, space: true });
    expect(times(u)).toEqual([[2, 1, 0, true], [1, 0, 0, false]]);
    expect(rooms(u)).toEqual([[2, "R", []], [1, "V", []]]);
    expect(rooms(ok(m, { op: "unlockAll", time: true, space: false })).length).toBe(4);
    expect(times(ok(m, { op: "unlockAll", time: false, space: true })).length).toBe(4);
    expect(applyEdit(u, { op: "unlockAll", time: true, space: true })).toEqual({ ok: false, refusal: "No lessons are locked" });
  });
});
