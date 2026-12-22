// FET's "Spread the activities evenly over the week" and "Remove redundant constraints" (src/edit/spread.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, preview, type Edit } from "../src/edit/index.js";
import type { Constraint, FetModel, FieldValue } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Days_List><Number_of_Days>5</Number_of_Days>${["Mo", "Tu", "We", "Th", "Fr"].map((d) => `<Day><Name>${d}</Name></Day>`).join("")}</Days_List><Hours_List><Number_of_Hours>6</Number_of_Hours>${[1, 2, 3, 4, 5, 6].map((h) => `<Hour><Name>${h}</Name></Hour>`).join("")}</Hours_List><Subjects_List><Subject><Name>S</Name></Subject></Subjects_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List></fet>`;

/** Split activities as [group id, ids]: group 0 is an unsplit activity. */
function model(groups: [number, number[]][], constraints: Constraint[]): FetModel {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  const m = r.model;
  for (const [g, ids] of groups)
    for (const id of ids) m.activities.push({ id, groupId: g, teachers: [], subject: "S", tags: [], students: [], duration: 1, totalDuration: ids.length, number: null, active: true, comments: "" });
  m.timeConstraints.push(...constraints);
  return m;
}
const c = (type: string, values: Record<string, FieldValue>, weight = 100, active = true): Constraint => ({ type, weight, active, comments: "", values });
const md = (ids: number[], min: number, weight: number, consecutive: boolean, active = true) => c("MinDaysBetweenActivities", { ConsecutiveIfSameDay: consecutive, ActivityIds: ids, MinDays: min }, weight, active);
const mh = (ids: number[], min: number, weight: number, consecutive: boolean) => c("MinHalfDaysBetweenActivities", { ConsecutiveIfSameDay: consecutive, ActivityIds: ids, MinDays: min }, weight);
const ok = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const mins = (m: FetModel) => m.timeConstraints.filter((x) => x.type === "MinDaysBetweenActivities").map((x) => [x.values.ActivityIds, x.values.MinDays, x.weight, x.values.ConsecutiveIfSameDay]);
const options = { consecutive: true, weight: 95, two: true, weight2: 90, three: true, weight3: 80, isolated: 2 as const };

describe("spreading split activities over the week", () => {
  const m = model(
    [[1, [3, 1, 2]], [4, [4, 5]], [0, [6]], [7, [7, 8, 9, 10, 11, 12]], [0, [13]]],
    [md([1, 2, 3], 1, 100, false), md([4, 6], 1, 100, false), md([5, 4], 2, 50, true, false), md([6, 13], 1, 100, false)],
  );

  it("replaces the min days constraints within one split activity, in FET's order, the parts sorted by id", () => {
    const s = ok(m, { op: "spread", ...options });
    expect(mins(s)).toEqual([
      [[4, 6], 1, 100, false],
      [[6, 13], 1, 100, false],
      [[1, 2, 3], 1, 95, true],
      [[2, 1], 2, 80, true],
      [[2, 3], 2, 80, true],
      [[4, 5], 1, 95, true],
      [[4, 5], 2, 90, true],
      [[7, 8, 9, 10, 11, 12], 1, 95, true],
    ]);
    expect(s.timeConstraints[0].type).toBe("BasicCompulsoryTime");
  });

  it("only the 1-day constraint without the 2 and 3 options; another isolated part", () => {
    expect(mins(ok(m, { op: "spread", ...options, two: false, three: false, consecutive: false })).slice(2)).toEqual([
      [[1, 2, 3], 1, 95, false],
      [[4, 5], 1, 95, false],
      [[7, 8, 9, 10, 11, 12], 1, 95, false],
    ]);
    expect(mins(ok(m, { op: "spread", ...options, isolated: 3 })).slice(3, 5)).toEqual([
      [[3, 1], 2, 80, true],
      [[3, 2], 2, 80, true],
    ]);
  });

  it("warns about split activities with more parts than days, and refuses bad weights", () => {
    const p = preview(m, { op: "spread", ...options }) as { spread: { tooMany: number[][]; removed: number[] } };
    expect(p.spread.tooMany).toEqual([[7, 8, 9, 10, 11, 12]]);
    expect(p.spread.removed).toEqual([1, 3]);
    expect(applyEdit(m, { op: "spread", ...options, weight: 101 })).toEqual({ ok: false, refusal: "Invalid weight (percentage) for all split activities - must be real number >=0.0 and <=100.0" });
    expect(applyEdit(m, { op: "spread", ...options, weight2: -1 }).ok).toBe(false);
    expect(applyEdit(m, { op: "spread", ...options, two: false, weight2: -1 }).ok).toBe(true);
    expect(applyEdit(m, { op: "spread", ...options, weight3: 200 }).ok).toBe(false);
  });

  it("doesn't add one that is there already; refuses when nothing changes", () => {
    const once = ok(m, { op: "spread", ...options });
    const twice = ok(once, { op: "spread", ...options });
    expect(mins(twice)).toEqual(mins(once));
    // FET keys an unsplit activity by its id and a split one by its group id, so a group id equal to another activity's id joins
    // them; their old constraint then isn't within one group, stays, and the same new one isn't added ("probable bug" in FET).
    const odd = model([[0, [20]], [20, [21, 22]]], [md([20, 21, 22], 1, 95, true)]);
    const p = preview(odd, { op: "spread", ...options, two: false, three: false }) as { spread: { added: unknown[]; skipped: unknown[]; removed: number[] } };
    expect([p.spread.added.length, p.spread.skipped.length, p.spread.removed]).toEqual([0, 1, []]);
    const single = model([[0, [1]], [0, [2]]], []);
    expect(applyEdit(single, { op: "spread", ...options })).toEqual({ ok: false, refusal: "There are no split activities to spread" });
  });

  it("in the mornings-afternoons mode, warns when parts are more than the real days", () => {
    const ma = model([[1, [1, 2, 3]]], []);
    ma.mode = "Mornings_Afternoons";
    expect((preview(ma, { op: "spread", ...options }) as { spread: { tooMany: number[][] } }).spread.tooMany).toEqual([[1, 2, 3]]);
  });
});

describe("removing redundant min days constraints", () => {
  const same = c("ActivitiesSameStartingTime", { ActivityIds: [1, 3] });
  const cs = [md([1, 2], 1, 95, true), md([3, 2], 1, 95, true), md([1, 2], 1, 90, false), md([1, 2], 1, 0, true), md([1, 2], 1, 50, false, false), md([1, 4], 1, 90, true)];
  const weights = (m: FetModel) => m.timeConstraints.filter((x) => x.type === "MinDaysBetweenActivities").map((x) => x.weight);

  it("makes 0% the ones another equal or stricter one covers, with activities linked by same starting time", () => {
    const m = model([[0, [1]], [0, [2]], [0, [3]], [0, [4]]], [same, ...cs]);
    expect(weights(ok(m, { op: "removeRedundant" }))).toEqual([95, 0, 0, 0, 50, 90]);
    expect((preview(m, { op: "removeRedundant" }) as { redundant: number[] }).redundant).toEqual([3, 4]);
  });

  it("without the link (it must be 100% and active), the other activities' constraint stays", () => {
    const m = model([[0, [1]], [0, [2]], [0, [3]], [0, [4]]], [{ ...same, weight: 99 }, ...cs]);
    expect(weights(ok(m, { op: "removeRedundant" }))).toEqual([95, 95, 0, 0, 50, 90]);
  });

  it("keeps one when a later equal one has 100%, and a stricter-about-consecutive one", () => {
    const m = model([[0, [1]], [0, [2]]], [md([1, 2], 1, 90, false), md([1, 2], 1, 100, false), md([1, 2], 1, 95, true)]);
    expect(applyEdit(model([[0, [1]], [0, [2]]], [md([1, 2], 1, 90, true), md([1, 2], 1, 95, false)]), { op: "removeRedundant" }).ok).toBe(false);
    expect(applyEdit(m, { op: "removeRedundant" })).toEqual({ ok: false, refusal: "There are no redundant constraints of type min days or min half days between activities" });
  });

  it("max 0 days between activities links them for min days, not for min half days", () => {
    const link = c("MaxDaysBetweenActivities", { ActivityIds: [1, 3], MaxDays: 0 });
    const m = model([[0, [1]], [0, [2]], [0, [3]]], [link, md([1, 2], 1, 90, false), md([3, 2], 1, 90, false), mh([1, 2], 1, 90, false), mh([3, 2], 1, 90, false)]);
    expect(m.timeConstraints.length).toBe(6);
    const r = ok(m, { op: "removeRedundant" });
    expect(r.timeConstraints.slice(2).map((x) => x.weight)).toEqual([90, 0, 90, 90]);
    const half = c("MaxHalfDaysBetweenActivities", { ActivityIds: [1, 3], MaxDays: 0 });
    const h = ok(model([[0, [1]], [0, [2]], [0, [3]]], [half, mh([1, 2], 1, 90, false), mh([3, 2], 1, 90, false)]), { op: "removeRedundant" });
    expect(h.timeConstraints.slice(2).map((x) => x.weight)).toEqual([90, 0]);
  });
});

describe("adding a min days constraint", () => {
  it("is refused only when the same one is there, \"consecutive\" included (operator==)", () => {
    const m = model([[0, [1]], [0, [2]]], [md([1, 2], 1, 95, true)]);
    const add = (consecutive: boolean): Edit => ({ op: "addConstraint", space: false, constraint: md([1, 2], 1, 95, consecutive) as never });
    expect(applyEdit(m, add(false)).ok).toBe(true);
    expect(applyEdit(m, add(true)).ok).toBe(false);
  });
});
