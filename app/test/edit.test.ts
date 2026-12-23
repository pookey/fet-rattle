// Edits that the check against FET (scripts/w3-check.py) doesn't make: the names of days and hours.
import { describe, expect, it } from "vitest";
import { applyEdit, preview } from "../src/edit/index.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List><Teachers_List><Teacher><Name>T</Name></Teacher></Teachers_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime><ConstraintTeacherNotAvailableTimes><Weight_Percentage>100</Weight_Percentage><Teacher>T</Teacher><Number_of_Not_Available_Times>1</Number_of_Not_Available_Times><Not_Available_Time><Day>Tue</Day><Hour>2</Hour></Not_Available_Time><Active>true</Active><Comments></Comments></ConstraintTeacherNotAvailableTimes></Time_Constraints_List></fet>`;

describe("names of days and hours", () => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  const m = r.model;
  const names = (days: string[], hours: string[]) => ({ op: "timeNames" as const, days: days.map((name) => ({ name, longName: "" })), hours: hours.map((name) => ({ name, longName: "" })), realDays: null, realHours: null });

  it("renames them, and the constraints follow, since they keep days and hours by number", () => {
    const a = applyEdit(m, names(["Monday", "Tuesday"], ["H1", "H2"]));
    expect(a.ok).toBe(true);
    const out = writeFet((a as { model: typeof m }).model);
    expect(out).toContain("<Day>Tuesday</Day>");
    expect(out).toContain("<Hour>H2</Hour>");
  });

  it("refuses empty and duplicate names with DaysForm's messages", () => {
    expect(applyEdit(m, names(["Monday", ""], ["1", "2"]))).toEqual({ ok: false, refusal: "Empty names not allowed (the day number 2 has an empty name)." });
    expect(applyEdit(m, names(["A", "A"], ["1", "2"]))).toEqual({ ok: false, refusal: "Duplicate names not allowed (the day number 2 has the same name as the day number 1)." });
    expect(applyEdit(m, names([], ["1", "2"]))).toEqual({ ok: false, refusal: "The number of days must be at least 1" });
  });

  it("repairs a constraint that names a day taken away, as repairWrongDayOrHour does, and says so first", () => {
    const edit = names(["Mon"], ["1", "2"]);
    expect(preview(m, edit)).toEqual({ activities: 0, timeConstraints: 0, spaceConstraints: 0, modified: 1 });
    const a = applyEdit(m, edit);
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.timeConstraints[1].values.Slots).toEqual([]);
    expect(writeFet(a.model)).toContain("<Number_of_Not_Available_Times>0</Number_of_Not_Available_Times>");
    // More hours: nothing is wrong, so nothing changes but the hours.
    expect(preview(m, names(["Mon", "Tue"], ["1", "2", "3"]))).toBeNull();
  });
});

describe("split activities", () => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  const m = { ...r.model, subjects: [{ name: "Maths", longName: "", code: "", comments: "" }] } as typeof r.model;
  const data = { teachers: ["T"], subject: "Maths", tags: [], students: [], duration: 1, active: true, comments: "" };
  const parts = [{ duration: 1, active: true }, { duration: 1, active: true }];

  it("adds the parts as one group with FET's constraint min days between them", () => {
    const a = applyEdit(m, { op: "addActivity", activity: data, split: { parts, minDays: 1, weight: 95, consecutive: true } });
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.activities.map((x) => [x.id, x.groupId, x.totalDuration])).toEqual([[1, 1, 2], [2, 1, 2]]);
    expect(a.model.timeConstraints[2]).toMatchObject({ type: "MinDaysBetweenActivities", weight: 95, values: { ActivityIds: [1, 2], MinDays: 1, ConsecutiveIfSameDay: true } });
  });

  it("adds FET's second constraint, min days minus one, when asked (SecondMinDaysDialog), and min half days in mornings-afternoons", () => {
    const week = { ...m, days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => ({ name, longName: "" })) };
    const a = applyEdit(week, { op: "addActivity", activity: data, split: { parts, minDays: 3, weight: 90, consecutive: false, second: 97.5 } });
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.timeConstraints.slice(2)).toEqual([
      { type: "MinDaysBetweenActivities", weight: 90, active: true, comments: "", values: { ConsecutiveIfSameDay: false, ActivityIds: [1, 2], MinDays: 3 } },
      { type: "MinDaysBetweenActivities", weight: 97.5, active: true, comments: "", values: { ConsecutiveIfSameDay: false, ActivityIds: [1, 2], MinDays: 2 } },
    ]);
    // FET asks only for min days above 1 and a weight under 100%.
    for (const [minDays, weight] of [[1, 90], [3, 100]]) expect(applyEdit(week, { op: "addActivity", activity: data, split: { parts, minDays, weight, consecutive: false, second: 95 } }).ok).toBe(false);
    expect(applyEdit(week, { op: "addActivity", activity: data, split: { parts, minDays: 2, weight: 95, consecutive: true, half: true } })).toEqual({ ok: false, refusal: "Min half days are only for the mornings and afternoons mode" });
    const ma = { ...week, mode: "Mornings_Afternoons" as const };
    // Six days are three real days: min days up to 2, min half days up to 5 (halfCheckBoxToggled).
    expect(applyEdit(ma, { op: "addActivity", activity: data, split: { parts, minDays: 3, weight: 95, consecutive: true } }).ok).toBe(false);
    const h = applyEdit(ma, { op: "addActivity", activity: data, split: { parts, minDays: 5, weight: 95, consecutive: true, half: true, second: 100 } });
    if (!h.ok) throw new Error(h.refusal);
    expect(h.model.timeConstraints.slice(2).map((c) => [c.type, c.weight, c.values.MinDays])).toEqual([["MinHalfDaysBetweenActivities", 95, 5], ["MinHalfDaysBetweenActivities", 100, 4]]);
  });

  it("refuses more min days than the week allows, and a new number of parts, as FET's dialogs can't make them", () => {
    expect(applyEdit(m, { op: "addActivity", activity: data, split: { parts, minDays: 2, weight: 95, consecutive: true } })).toEqual({ ok: false, refusal: "The min days between the parts can be at most 1" });
    const a = applyEdit(m, { op: "addActivity", activity: data, split: { parts, minDays: 0, weight: 95, consecutive: true } });
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.timeConstraints).toHaveLength(2);
    const b = applyEdit(a.model, { op: "changeActivity", id: 2, activity: data, parts: [...parts, ...parts] });
    expect(b.ok).toBe(false);
  });
});

describe("virtual rooms", () => {
  const FET2 = FET.replace("<Teachers_List>", `<Rooms_List>${["R1", "R2", "R3"].map((r) => `<Room><Name>${r}</Name><Building></Building><Capacity>30000</Capacity><Virtual>false</Virtual><Comments></Comments></Room>`).join("")}</Rooms_List><Teachers_List>`);
  const r = readFet(FET2);
  if (!r.ok) throw new Error(r.error);
  const m = r.model;

  it("makes a room virtual and real again, with RoomMakeEditVirtualForm's and RoomsForm's refusals", () => {
    expect(applyEdit(m, { op: "roomVirtual", name: "R1", sets: [["R2"]] })).toEqual({ ok: false, refusal: "You must input at least two sets of real rooms, otherwise you wouldn't need this virtual room." });
    expect(applyEdit(m, { op: "roomVirtual", name: "R1", sets: [["R2"], []] })).toEqual({ ok: false, refusal: "The set of real rooms number 2 has no real rooms - incorrect, because each set must be nonvoid." });
    expect(applyEdit(m, { op: "roomVirtual", name: "R1", sets: [["R2"], ["R1"]] })).toEqual({ ok: false, refusal: "Invalid selected real room." });
    const a = applyEdit(m, { op: "roomVirtual", name: "R1", sets: [["R2", "R3"], ["R3"]] });
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.rooms[0]).toMatchObject({ virtual: true, sets: [["R2", "R3"], ["R3"]] });
    expect(applyEdit(a.model, { op: "roomVirtual", name: "R2", sets: [["R3"], ["R3"]] })).toEqual({ ok: false, refusal: "This real room is contained in 1 other virtual rooms, so it cannot be made virtual (because a virtual room can only contain real rooms)." });
    expect(applyEdit(m, { op: "roomReal", name: "R1" })).toEqual({ ok: false, refusal: "The selected room is already real." });
    const b = applyEdit(a.model, { op: "roomReal", name: "R1" });
    if (!b.ok) throw new Error(b.refusal);
    expect(b.model.rooms[0]).toMatchObject({ virtual: false, sets: [] });
  });
});

describe("sets of times in a constraint", () => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  const add = (SlotSets: unknown) => applyEdit(r.model, { op: "addConstraint", space: false, constraint: { type: "TeacherOccupiesMaxSetsOfTimeSlotsFromSelection", weight: 100, active: true, comments: "", values: { Teacher: "T", MaxOccupiedSets: 1, SlotSets } } });
  it("takes two sets or more, none empty, each time in one set, as FET's table of numbers gives them", () => {
    expect(add([[{ day: 0, hour: 0 }]])).toEqual({ ok: false, refusal: "Please select at least two sets of time slots." });
    expect(add([[{ day: 0, hour: 0 }], []])).toMatchObject({ ok: false, refusal: expect.stringMatching(/^Set number 2 of selected time slots is empty/) });
    expect(add([[{ day: 0, hour: 0 }], [{ day: 0, hour: 0 }]])).toEqual({ ok: false, refusal: "A time slot can be in one set only" });
    expect(add([[{ day: 0, hour: 0 }, { day: 0, hour: 1 }], [{ day: 1, hour: 1 }]]).ok).toBe(true);
  });
});

describe("one constraint for each of several teachers or students sets", () => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  const t = (name: string) => ({ name, longName: "", code: "", comments: "", behavior: "", target: 0, qualified: [] });
  const m = { ...r.model, teachers: [t("T"), t("U"), t("V")] } as typeof r.model;
  const max = (n: number) => ({ type: "TeacherMaxHoursDaily", weight: 100, active: true, comments: "many", values: { Teacher: "T", MaxHoursDaily: n } });
  it("adds the same constraint for each, in the order given, as if one by one", () => {
    const a = applyEdit(m, { op: "addConstraintForEach", space: false, constraint: max(2), field: "Teacher", names: ["V", "T"] });
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.timeConstraints.slice(2)).toEqual([
      { type: "TeacherMaxHoursDaily", weight: 100, active: true, comments: "many", values: { Teacher: "V", MaxHoursDaily: 2 } },
      { type: "TeacherMaxHoursDaily", weight: 100, active: true, comments: "many", values: { Teacher: "T", MaxHoursDaily: 2 } },
    ]);
    expect(writeFet(a.model).match(/<ConstraintTeacherMaxHoursDaily>/g)).toHaveLength(2);
  });
  it("adds none if one is refused, saying for whom, as FET refuses a duplicate", () => {
    const na = { type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: "", values: { Teacher: "T", Slots: [{ day: 0, hour: 0 }] } };
    // T already has its not available times.
    expect(applyEdit(m, { op: "addConstraintForEach", space: false, constraint: na, field: "Teacher", names: ["U", "T"] })).toEqual({ ok: false, refusal: "T: Constraint NOT added - duplicate" });
    const ok = applyEdit(m, { op: "addConstraintForEach", space: false, constraint: na, field: "Teacher", names: ["U", "V"] });
    expect(ok.ok && ok.model.timeConstraints.length).toBe(4);
  });
  it("refuses an unknown or repeated name, and a field that isn't a teacher's or students set's", () => {
    expect(applyEdit(m, { op: "addConstraintForEach", space: false, constraint: max(2), field: "Teacher", names: ["T", "Nobody"] })).toEqual({ ok: false, refusal: "Invalid teacher Nobody" });
    expect(applyEdit(m, { op: "addConstraintForEach", space: false, constraint: max(2), field: "Teacher", names: ["T", "T"] })).toEqual({ ok: false, refusal: "A name is given twice" });
    expect(applyEdit(m, { op: "addConstraintForEach", space: false, constraint: max(2), field: "MaxHoursDaily", names: ["T"] })).toEqual({ ok: false, refusal: "Invalid field for several teachers or students sets" });
    expect(applyEdit(m, { op: "addConstraintForEach", space: false, constraint: { ...max(2), type: "StudentsSetMaxHoursDaily", values: { Students: "x", MaxHoursDaily: 2 } }, field: "Students", names: ["T"] })).toEqual({ ok: false, refusal: "Invalid students set T" });
  });
});
