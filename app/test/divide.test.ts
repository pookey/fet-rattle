// Dividing a year by categories, as FET's "Divide year" dialog (src/edit/divide.ts). npm run check:divide checks it against the
// years FET divided in its examples; these cover what they don't, such as "first category is permanent".
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, preview, type Edit } from "../src/edit/index.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";

const act = (id: number, students: string) =>
  `<Activity><Teacher>T</Teacher><Subject>S</Subject><Students>${students}</Students><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>${id}</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments></Comments></Activity>`;
const group = (name: string, n: number, subs: string[] = []) =>
  `<Group><Name>${name}</Name><Long_Name>Long ${name}</Long_Name><Number_of_Students>${n}</Number_of_Students><Comments></Comments>${subs.map((s) => `<Subgroup><Name>${s}</Name><Number_of_Students>3</Number_of_Students><Comments></Comments></Subgroup>`).join("")}</Group>`;
const year = (name: string, groups: string) =>
  `<Year><Name>${name}</Name><Long_Name>The ${name}</Long_Name><Number_of_Students>40</Number_of_Students><Comments>kept</Comments><Number_of_Categories>0</Number_of_Categories><Separator> </Separator>${groups}</Year>`;
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.0"><Mode>Official</Mode><Days_List><Number_of_Days>1</Number_of_Days><Day><Name>Mon</Name></Day></Days_List><Hours_List><Number_of_Hours>2</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour></Hours_List><Subjects_List><Subject><Name>S</Name></Subject></Subjects_List><Teachers_List><Teacher><Name>T</Name></Teacher></Teachers_List><Students_List>${year("Y", group("Y a", 12, ["Y a x"]) + group("Y old", 5) + group("Shared", 7))}${year("Z", group("Shared", 7) + group("Z q", 1))}</Students_List><Activities_List>${act(1, "Y a")}${act(2, "Y old")}${act(3, "Y a x")}${act(4, "Shared")}</Activities_List><Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime><ConstraintStudentsSetMaxHoursDaily><Weight_Percentage>100</Weight_Percentage><Maximum_Hours_Daily>2</Maximum_Hours_Daily><Students>Y old</Students><Active>true</Active><Comments></Comments></ConstraintStudentsSetMaxHoursDaily></Time_Constraints_List><Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List></fet>`;

const base = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const divide = (categories: string[][], o: { separator?: string; permanent?: boolean; year?: string } = {}): Edit => ({ op: "divideYear", year: o.year ?? "Y", categories, separator: o.separator ?? " ", permanent: o.permanent ?? false });
const ok = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const refusal = (e: Edit, m = base) => {
  const a = applyEdit(m, e);
  return a.ok ? null : a.refusal;
};
const set = (m: FetModel, n: string) => m.studentsSets.find((s) => s.name === n)!;
const shape = (m: FetModel, y = "Y") => set(m, y).below.map((g) => [g, ...set(m, g).below]);

describe("dividing a year into groups and subgroups", () => {
  it("makes a group per division and a subgroup per combination, the last category changing fastest", () => {
    const m = ok(base, divide([["a", "b"], ["x", "y", "z"]]));
    expect(shape(m)).toEqual([
      ["Y a", "Y a x", "Y a y", "Y a z"],
      ["Y b", "Y b x", "Y b y", "Y b z"],
      ["Y x", "Y a x", "Y b x"],
      ["Y y", "Y a y", "Y b y"],
      ["Y z", "Y a z", "Y b z"],
    ]);
    const y = set(m, "Y");
    expect([y.longName, y.comments, y.number, y.categories, y.separator, y.permanent]).toEqual(["The Y", "kept", 40, [["a", "b"], ["x", "y", "z"]], " ", false]);
    // New sets keep only the number of students of the old set with their name.
    expect([set(m, "Y a").number, set(m, "Y a").longName, set(m, "Y a x").number, set(m, "Y b").number]).toEqual([12, "", 3, 0]);
  });

  it("one category makes groups only; the separator can be anything", () => {
    expect(shape(ok(base, divide([["1", "2"]], { separator: "-" })))).toEqual([["Y-1"], ["Y-2"]]);
    expect(shape(ok(base, divide([["1"], ["x"]], { separator: "" })))).toEqual([["Y1", "Y1x"], ["Yx", "Y1x"]]);
  });

  it("with the first category permanent and three or more categories, adds the first category's crossed groups", () => {
    const m = ok(base, divide([["a", "b"], ["x"], ["p", "q"]], { permanent: true }));
    expect(shape(m)).toEqual([
      ["Y a", "Y a x p", "Y a x q"],
      ["Y a x", "Y a x p", "Y a x q"],
      ["Y a p", "Y a x p"],
      ["Y a q", "Y a x q"],
      ["Y b", "Y b x p", "Y b x q"],
      ["Y b x", "Y b x p", "Y b x q"],
      ["Y b p", "Y b x p"],
      ["Y b q", "Y b x q"],
      ["Y x", "Y a x p", "Y a x q", "Y b x p", "Y b x q"],
      ["Y p", "Y a x p", "Y b x p"],
      ["Y q", "Y a x q", "Y b x q"],
    ]);
    expect(set(m, "Y").permanent).toBe(true);
    // With two categories it changes nothing but what is kept for the dialog.
    expect(shape(ok(base, divide([["a"], ["x"]], { permanent: true })))).toEqual(shape(ok(base, divide([["a"], ["x"]]))));
  });

  it("takes out what the year no longer has, with its activities and constraints, but not a group another year shares", () => {
    const m = ok(base, divide([["a"], ["x"]]));
    expect(m.activities.map((a) => a.id)).toEqual([1, 3, 4]);
    expect(m.timeConstraints.map((c) => c.type)).toEqual(["BasicCompulsoryTime"]);
    expect(shape(m, "Z")).toEqual([["Shared"], ["Z q"]]);
    expect(set(m, "Shared").longName).toBe("Long Shared");
    expect(m.studentsSets.some((s) => s.name === "Y old")).toBe(false);
    const p = preview(base, divide([["a"], ["x"]])) as { activities: number; timeConstraints: number; divide: { gone: unknown } };
    expect([p.activities, p.timeConstraints, p.divide.gone]).toEqual([1, 1, { groups: ["Y old"], subgroups: [] }]);
  });

  it("no categories leaves the year without groups", () => {
    const m = ok(base, divide([]));
    expect(set(m, "Y").below).toEqual([]);
    expect(m.activities.map((a) => a.id)).toEqual([4]);
    // FET keeps a space as the separator then, whatever was typed.
    expect(set(ok(base, divide([], { separator: "-" })), "Y").separator).toBe(" ");
  });

  it("refuses as FET does", () => {
    expect(refusal(divide([["a"], []]))).toBe("Each category must contain at least one division");
    expect(refusal(divide([["a", "b"], ["c", "a"]]))).toBe("Duplicate names not allowed (a appears a second time in category number 2, division number 2).");
    expect(refusal(divide([["a", ""]]))).toBe("Empty names not allowed (the entry in category number 1, division number 2 has an empty name).");
    const big = Array.from({ length: 200 }, (_, i) => `d${i}`);
    expect(refusal(divide([big, big.map((d) => d + "x")]))).toBe("The current number of subgroups for this year is too large (the maximum allowed value is 30000, but computing up to category 2 gives 40000 subgroups)");
    expect(refusal(divide([["q"]], { year: "Z" }))).toBe(null);
    expect(refusal(divide([["q"], ["x"]], { separator: " " }), ok(base, { op: "addGroup", year: "Z", name: "Y x" }))).toBe("Cannot add group Y x, because a set with the same name exists. Please choose another name or remove the old set");
    expect(refusal(divide([["a", "a b"], ["b"]]))).toBe("Cannot add the subgroup Y a b, because it would have the same name as another set in this same year. Please review your divisions' names and consider that each final group and subgroup must have different names.");
    // A year's name is taken too.
    expect(refusal(divide([["a2"]]), ok(base, { op: "add", what: "students", name: "Y a2" } as Edit))).toBe("Cannot add group Y a2, because a set with the same name exists. Please choose another name or remove the old set");
  });

  it("warns before more than four categories", () => {
    const p = preview(base, divide([["a"], ["b"], ["c"], ["d"], ["e"]])) as { divide: { warnings: string[] } };
    expect(p.divide.warnings[0]).toMatch(/^You want to divide the year into 5 categories/);
  });
});
