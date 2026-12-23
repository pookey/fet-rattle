// A teacher's unavailable times marked "must" or "would like", with reasons (src/edit/unavailable.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit } from "../src/edit/index.js";
import { readTeacherTimes, WISH_MARK } from "../src/edit/unavailable.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Mon</Name></Day><Day><Name>Tue</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List><Teachers_List><Teacher><Name>T</Name></Teacher><Teacher><Name>U</Name></Teacher></Teachers_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime><ConstraintTeacherNotAvailableTimes><Weight_Percentage>100</Weight_Percentage><Teacher>T</Teacher><Number_of_Not_Available_Times>1</Number_of_Not_Available_Times><Not_Available_Time><Day>Tue</Day><Hour>2</Hour></Not_Available_Time><Active>true</Active><Comments>Set by the head</Comments></ConstraintTeacherNotAvailableTimes></Time_Constraints_List></fet>`;
const r = readFet(FET);
if (!r.ok) throw new Error(r.error);
const m = r.model;
type E = Parameters<typeof applyEdit>[1];
const times = (teacher: string, must: [number, number, string][], wish: [number, number, string][], wishWeight = 95, wishActive = true): E => ({
  op: "teacherTimes",
  teacher,
  must: must.map(([day, hour, reason]) => ({ day, hour, reason })),
  wish: wish.map(([day, hour, reason]) => ({ day, hour, reason })),
  wishWeight,
  wishActive,
});
const ok = (e: E, model = m) => {
  const a = applyEdit(model, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};

describe("a teacher's unavailable times", () => {
  it("read FET's not available times as musts, with no reasons", () => {
    expect(readTeacherTimes(m, "T")).toEqual({ must: [{ day: 1, hour: 1, reason: "" }], wish: [], wishWeight: 95, wishActive: true });
    expect(readTeacherTimes(m, "U").must).toEqual([]);
  });
  it("write the musts as FET's not available times, by day then hour, with the reasons in the comments and other comments kept", () => {
    const a = ok(times("T", [[1, 1, "Teaches elsewhere"], [0, 0, ""]], []));
    expect(a.timeConstraints[1]).toEqual({
      type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: "Set by the head\nTue 2: Teaches elsewhere",
      values: { Teacher: "T", Slots: [{ day: 0, hour: 0 }, { day: 1, hour: 1 }] },
    });
    expect(a.timeConstraints).toHaveLength(2);
    expect(readTeacherTimes(a, "T").must).toEqual([{ day: 0, hour: 0, reason: "" }, { day: 1, hour: 1, reason: "Teaches elsewhere" }]);
  });
  it("write the wishes as soft preferred time slots for the teacher: every time but the wishes", () => {
    const a = ok(times("U", [[0, 0, "Childcare"]], [[1, 0, "Prefers late starts"], [1, 1, ""]], 80));
    expect(a.timeConstraints.slice(2)).toEqual([
      { type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: "Mon 1: Childcare", values: { Teacher: "U", Slots: [{ day: 0, hour: 0 }] } },
      {
        type: "ActivitiesPreferredTimeSlots", weight: 80, active: true, comments: `${WISH_MARK}\nTue 1: Prefers late starts`,
        values: { Teacher: "U", Students: "", Subject: "", ActivityTag: "", Duration: -1, Slots: [{ day: 0, hour: 0 }, { day: 0, hour: 1 }] },
      },
    ]);
    expect(readTeacherTimes(a, "U")).toEqual({ must: [{ day: 0, hour: 0, reason: "Childcare" }], wish: [{ day: 1, hour: 0, reason: "Prefers late starts" }, { day: 1, hour: 1, reason: "" }], wishWeight: 80, wishActive: true });
  });
  it("read back the same through FET's file", () => {
    const a = ok(times("U", [[0, 0, "Childcare: mornings"]], [[1, 0, "Late starts"]], 90, false));
    const back = readFet(writeFet(a));
    if (!back.ok) throw new Error(back.error);
    expect(readTeacherTimes(back.model, "U")).toEqual({ must: [{ day: 0, hour: 0, reason: "Childcare: mornings" }], wish: [{ day: 1, hour: 0, reason: "Late starts" }], wishWeight: 90, wishActive: false });
    expect(writeFet(a)).toContain("<ConstraintActivitiesPreferredTimeSlots>");
  });
  it("change the same two constraints in their places, and remove them when nothing is marked", () => {
    const a = ok(times("U", [[0, 0, ""]], [[1, 0, ""]]));
    const b = ok(times("U", [[0, 1, "x"]], [[1, 1, "y"]], 70), a);
    expect(b.timeConstraints).toHaveLength(4);
    expect(b.timeConstraints[2].values.Slots).toEqual([{ day: 0, hour: 1 }]);
    expect(b.timeConstraints[3]).toMatchObject({ weight: 70, values: { Slots: [{ day: 0, hour: 0 }, { day: 0, hour: 1 }, { day: 1, hour: 0 }] } });
    const c = ok(times("U", [], []), b);
    expect(c.timeConstraints).toHaveLength(2);
  });
  it("leave other preferred time slots of the teacher alone", () => {
    const other = { type: "ActivitiesPreferredTimeSlots", weight: 100, active: true, comments: "mine", values: { Teacher: "U", Students: "", Subject: "", ActivityTag: "", Duration: -1, Slots: [{ day: 0, hour: 0 }] } };
    const a = ok({ op: "addConstraint", space: false, constraint: other });
    const b = ok(times("U", [], [[1, 1, ""]]), a);
    expect(b.timeConstraints[2]).toEqual(other);
    expect(b.timeConstraints).toHaveLength(4);
    expect(ok(times("U", [], []), b).timeConstraints[2]).toEqual(other);
  });
  it("refuse a time marked twice, outside the week, a wish at 100%, every time a wish, and a reason on two lines", () => {
    expect(applyEdit(m, times("T", [[0, 0, ""]], [[0, 0, ""]]))).toEqual({ ok: false, refusal: "Mon 1 is marked twice" });
    expect(applyEdit(m, times("T", [[2, 0, ""]], []))).toEqual({ ok: false, refusal: "A time is outside the week" });
    expect(applyEdit(m, times("T", [], [[0, 0, ""]], 100)).ok).toBe(false);
    expect(applyEdit(m, times("T", [], [[0, 0, ""], [0, 1, ""], [1, 0, ""], [1, 1, ""]])).ok).toBe(false);
    expect(applyEdit(m, times("T", [[0, 0, "a\nb"]], [])).ok).toBe(false);
    expect(applyEdit(m, times("Nobody", [], [])).ok).toBe(false);
  });
  it("turn every wish off and on at once", () => {
    const a = ok(times("T", [], [[0, 0, ""]]));
    const b = ok(times("U", [], [[0, 1, ""]]), a);
    const off = ok({ op: "allWishes", active: false }, b);
    expect(off.timeConstraints.filter((c) => c.type === "ActivitiesPreferredTimeSlots").map((c) => c.active)).toEqual([false, false]);
    expect(applyEdit(off, { op: "allWishes", active: false }).ok).toBe(false);
    expect(ok({ op: "allWishes", active: true }, off).timeConstraints.map((c) => [c.type, c.active])).toEqual([["BasicCompulsoryTime", true], ["ActivitiesPreferredTimeSlots", true], ["ActivitiesPreferredTimeSlots", true]]);
  });
});
