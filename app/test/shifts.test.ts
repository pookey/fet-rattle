// Keeping teachers apart and one shift a day (src/edit/shifts.ts). What FET makes of the constraints: scripts/needs-check.ts.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit } from "../src/edit/index.js";
import { APART_MARK, apartTag, ONE_SHIFT_MARK } from "../src/edit/shifts.js";
import { emptyModel, type FetModel, type Mode } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

function ok(m: FetModel, ...edits: Edit[]): FetModel {
  for (const e of edits) {
    const r = applyEdit(m, e);
    if (!r.ok) throw new Error(r.refusal);
    m = r.model;
  }
  return m;
}
const refusal = (m: FetModel, e: Edit) => {
  const r = applyEdit(m, e);
  return r.ok ? null : r.refusal;
};
const lesson = (...teachers: string[]): Edit => ({ op: "addActivity", activity: { teachers, subject: "Maths", tags: [], students: [], duration: 1, active: true, comments: "" } });

function school(mode: Mode = "Official"): FetModel {
  const names = (n: number, x: string) => Array.from({ length: n }, (_, i) => ({ name: x + (i + 1), longName: "" }));
  const m = { ...emptyModel(mode), days: names(2, "D"), hours: names(4, "H") };
  if (mode === "Mornings_Afternoons") Object.assign(m, { realDays: names(1, "D"), realHours: names(8, "H") });
  m.timeConstraints = [{ type: "BasicCompulsoryTime", weight: 100, active: true, comments: "", values: {} }];
  return ok(m, { op: "add", what: "subject", name: "Maths" }, ...["Ada", "Ben", "Cleo"].map((name): Edit => ({ op: "add", what: "teacher", name, ...(mode === "Mornings_Afternoons" ? { behavior: "Unrestricted" as const } : {}) })), lesson("Ada"), lesson("Ben"), lesson("Ada", "Cleo"));
}
const apart = (teachers: string[], starts: number[] = [], wholeDay = false): Edit => ({ op: "keepApart", teachers, starts, wholeDay });
const one = (teachers: string[], starts: number[] = [], wholeDay = false): Edit => ({ op: "oneShift", teachers, starts, wholeDay });
const slots = (day: number, ...hours: number[]) => hours.map((hour) => ({ day, hour }));
const rules = (m: FetModel) => m.timeConstraints.slice(1);

describe("keeping teachers apart", () => {
  it("tags each teacher's lessons and allows one tag in each shift of each day", () => {
    const m = ok(school(), apart(["Ada", "Ben"], [2]));
    expect(m.activities.map((a) => a.tags)).toEqual([[apartTag("Ada")], [apartTag("Ben")], [apartTag("Ada")]]);
    expect(m.activityTags.map((t) => t.printable)).toEqual([false, false]);
    expect(rules(m).map((c) => c.values.Slots)).toEqual([slots(0, 0, 1), slots(0, 2, 3), slots(1, 0, 1), slots(1, 2, 3)]);
    for (const c of rules(m))
      expect(c).toMatchObject({ type: "ActivitiesMaxActivityTagsFromSetInSelectedTimeSlots", weight: 100, active: true, comments: `${APART_MARK} Ada, Ben`, values: { ActivityIds: [1, 2, 3], ActivityTags: [apartTag("Ada"), apartTag("Ben")], MaxTags: 1 } });
  });
  it("takes the whole day as one shift when no other starts", () => {
    expect(rules(ok(school(), apart(["Ada", "Ben"]))).map((c) => c.values.Slots)).toEqual([slots(0, 0, 1, 2, 3), slots(1, 0, 1, 2, 3)]);
  });
  it("replaces what it wrote before for the same teachers, in any order, and takes in new lessons", () => {
    let m = ok(school(), apart(["Ada", "Ben"], [2]), apart(["Ada", "Ben"], [1]), lesson("Ben"));
    expect(rules(m)).toHaveLength(4);
    m = ok(m, apart(["Ben", "Ada"]));
    expect(rules(m)).toHaveLength(2);
    expect(rules(m)[0].values.ActivityIds).toEqual([1, 2, 3, 4]);
    expect(m.activityTags).toHaveLength(2);
    expect(m.activities[0].tags).toEqual([apartTag("Ada")]);
  });
  it("leaves other people's constraints alone", () => {
    const m = ok(school(), apart(["Ada", "Ben"]), apart(["Ben", "Cleo"]));
    expect(rules(m).map((c) => c.comments)).toEqual([`${APART_MARK} Ada, Ben`, `${APART_MARK} Ada, Ben`, `${APART_MARK} Ben, Cleo`, `${APART_MARK} Ben, Cleo`]);
  });
  it("takes each half day as a shift in the mornings-afternoons mode, or both together", () => {
    const m = school("Mornings_Afternoons");
    expect(rules(ok(m, apart(["Ada", "Ben"]))).map((c) => c.values.Slots)).toEqual([slots(0, 0, 1, 2, 3), slots(1, 0, 1, 2, 3)]);
    expect(rules(ok(m, apart(["Ada", "Ben"], [], true))).map((c) => c.values.Slots)).toEqual([[...slots(0, 0, 1, 2, 3), ...slots(1, 0, 1, 2, 3)]]);
  });
  it("comes back the same from a .fet file", () => {
    const m = ok(school(), apart(["Ada", "Ben"], [2]), one(["Ada"], [2]));
    const r = readFet(writeFet(m));
    if (!r.ok) throw new Error(r.error);
    expect(r.model.timeConstraints).toEqual(m.timeConstraints);
    expect(r.model.activities.map((a) => a.tags)).toEqual(m.activities.map((a) => a.tags));
  });
  it("refuses what can't work, and says why", () => {
    const m = school();
    expect(refusal(m, apart(["Ada"]))).toBe("Choose at least two teachers");
    expect(refusal(m, apart(["Ada", "Ada"]))).toBe("A name is given twice");
    expect(refusal(m, apart(["Ada", "Zed"]))).toBe("Invalid teacher Zed");
    expect(refusal(m, apart(["Ada", "Cleo"]))).toBe("Ada and Cleo teach activity 3 (Maths) together, so they can't be kept apart");
    expect(refusal(ok(m, { op: "add", what: "teacher", name: "New" }), apart(["Ada", "New"]))).toBe("New has no activities yet. Add their lessons first");
    for (const starts of [[0], [4], [2, 2], [3, 1]]) expect(refusal(m, apart(["Ada", "Ben"], starts))).toMatch(/^A shift must start later/);
    expect(refusal(m, apart(["Ada", "Ben"], [], true))).toMatch(/^Only the mornings-afternoons mode/);
    expect(refusal(school("Mornings_Afternoons"), apart(["Ada", "Ben"], [2]))).toMatch(/^In the mornings-afternoons mode each half day/);
  });
  it("refuses beside a constraint on tag changes, which the tags would switch off", () => {
    const m = school();
    m.timeConstraints.push({ type: "TeachersMaxActivityTagChangesPerDay", weight: 100, active: true, comments: "", values: { MaxChanges: 0 } });
    expect(refusal(m, apart(["Ada", "Ben"]))).toMatch(/activity tag changes/);
    m.timeConstraints[1].active = false;
    expect(refusal(m, apart(["Ada", "Ben"]))).toBeNull();
  });
});

describe("one shift a day", () => {
  it("adds, for each teacher and day, a constraint for each two shifts", () => {
    const m = ok(school(), one(["Ada", "Ben"], [1, 3]));
    expect(rules(m)).toHaveLength(12);
    expect(rules(m).slice(0, 3)).toEqual([[slots(0, 0), slots(0, 1, 2)], [slots(0, 0), slots(0, 3)], [slots(0, 1, 2), slots(0, 3)]].map(([FirstSlots, SecondSlots]) => ({ type: "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots", weight: 100, active: true, comments: ONE_SHIFT_MARK, values: { Teacher: "Ada", FirstSlots, SecondSlots } })));
  });
  it("replaces its own for these teachers only", () => {
    const m = ok(school(), one(["Ada", "Ben"], [2]), one(["Ada"], [1]));
    expect(rules(m).map((c) => [c.values.Teacher, (c.values.FirstSlots as unknown[]).length])).toEqual([["Ben", 2], ["Ben", 2], ["Ada", 1], ["Ada", 1]]);
  });
  it("needs two shifts", () => {
    expect(refusal(school(), one(["Ada"]))).toBe("Choose the hour at which the second shift starts");
    expect(refusal(school("Mornings_Afternoons"), one(["Ada"], [], true))).toBe("Choose the hour at which the second shift starts");
    expect(rules(ok(school("Mornings_Afternoons"), one(["Ada"])))).toHaveLength(1);
    expect(refusal(school(), one([], [2]))).toBe("Choose at least one teacher");
  });
});
