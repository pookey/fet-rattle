// Edits that the check against FET (scripts/w3-check.py) doesn't make: the names of days and hours.
import { describe, expect, it } from "vitest";
import { applyEdit, preview } from "../src/edit/index.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.0"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List><Teachers_List><Teacher><Name>T</Name></Teacher></Teachers_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime><ConstraintTeacherNotAvailableTimes><Weight_Percentage>100</Weight_Percentage><Teacher>T</Teacher><Number_of_Not_Available_Times>1</Number_of_Not_Available_Times><Not_Available_Time><Day>Tue</Day><Hour>2</Hour></Not_Available_Time><Active>true</Active><Comments></Comments></ConstraintTeacherNotAvailableTimes></Time_Constraints_List></fet>`;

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

  it("refuses more min days than the week allows, and a new number of parts, as FET's dialogs can't make them", () => {
    expect(applyEdit(m, { op: "addActivity", activity: data, split: { parts, minDays: 2, weight: 95, consecutive: true } })).toEqual({ ok: false, refusal: "The min days between the parts can be at most 1" });
    const a = applyEdit(m, { op: "addActivity", activity: data, split: { parts, minDays: 0, weight: 95, consecutive: true } });
    if (!a.ok) throw new Error(a.refusal);
    expect(a.model.timeConstraints).toHaveLength(2);
    const b = applyEdit(a.model, { op: "changeActivity", id: 2, activity: data, parts: [...parts, ...parts] });
    expect(b.ok).toBe(false);
  });
});
