// "Find a rule": the catalogue of needs (src/needs/catalog.ts) names constraints that exist and starts their forms with values the
// app and FET accept, in each of FET's modes; and the search (src/needs/search.ts) finds the need behind real questions.
// needs-queries.json holds titles of threads on FET's forum, each with the needs that answer it, labelled by hand. "first" was used
// to tune the search. "second" was collected after that; its first score (29 of 62 at the top, 42 in the first three, 51 in the
// first six) is the fair one, since a few ways of saying things were added to the catalogue after it.
// That the rules do what the needs say is checked by FET itself, in scripts/needs-check.ts.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit } from "../src/edit/index.js";
import { answersIn, isRule, isTool, NEEDS, needsIn, TOPICS, typeIn } from "../src/needs/catalog.js";
import { findNeeds, needIndex } from "../src/needs/search.js";
import { emptyModel, type FetModel, type Mode, MODES } from "../src/translator/model.js";
import { TYPES } from "../src/translator/schema.js";
import QUERIES from "./needs-queries.json" with { type: "json" };

function week(mode: Mode, days: number, hours: number): FetModel {
  let m = emptyModel(mode);
  const names = (n: number, x: string) => Array.from({ length: n }, (_, i) => ({ name: x + (i + 1), longName: "" }));
  m = { ...m, days: names(days, "D"), hours: names(hours, "H") };
  const edits: Edit[] = [{ op: "add", what: "subject", name: "Maths" }];
  for (const e of edits) {
    const r = applyEdit(m, e);
    if (!r.ok) throw new Error(r.refusal);
    m = r.model;
  }
  return m;
}

describe("the catalogue of needs", () => {
  it("has a different id for each need, a known topic, other ways to say it, and an answer", () => {
    expect(new Set(NEEDS.map((n) => n.id)).size).toBe(NEEDS.length);
    expect(new Set(NEEDS.map((n) => n.need)).size).toBe(NEEDS.length);
    for (const n of NEEDS) {
      expect(TOPICS, n.id).toContain(n.topic);
      expect(n.say.length, n.id).toBeGreaterThan(1);
      expect(n.answers.length, n.id).toBeGreaterThan(0);
    }
  });

  for (const mode of MODES)
    it(`names only constraints that FET has in the mode ${mode}`, () => {
      const wrong: string[] = [];
      for (const n of needsIn(mode))
        for (const a of answersIn(n, mode).filter(isRule)) {
          const t = TYPES[typeIn(a, mode)!];
          if (!t || !t.modes.includes(mode)) wrong.push(`${n.id}: ${typeIn(a, mode)}`);
        }
      expect(wrong).toEqual([]);
    });

  // A starting value outside its field's limits, or a time outside the week, would only be refused once the form is sent.
  for (const [mode, days, hours] of [["Official", 5, 6], ["Official", 2, 1], ["Mornings_Afternoons", 10, 4], ["Mornings_Afternoons", 2, 1]] as [Mode, number, number][])
    it(`starts forms with values that fit a week of ${days} days and ${hours} hours, ${mode}`, () => {
      const m = week(mode, days, hours);
      const wrong: string[] = [];
      const slotOk = (s: { day: number; hour: number }) => s.day >= 0 && s.day < days && s.hour >= 0 && s.hour < hours;
      for (const n of needsIn(mode))
        for (const a of answersIn(n, mode).filter(isRule)) {
          const type = typeIn(a, mode)!;
          const fields = new Map(TYPES[type].fields.map((f) => [f.name, f]));
          for (const [k, v] of Object.entries(a.start?.(m) ?? {})) {
            const f = fields.get(k);
            const slots = (Array.isArray(v) ? v.flat() : [v]).filter((x) => x && typeof x === "object") as { day: number; hour: number }[];
            if (!f) wrong.push(`${n.id}: ${type} has no field ${k}`);
            else if (!slots.every(slotOk)) wrong.push(`${n.id}: ${type}.${k} has a time outside the week`);
            else if (typeof v === "number" && (!Number.isInteger(v) || v < -1)) wrong.push(`${n.id}: ${type}.${k} is ${v}`);
          }
        }
      expect(wrong).toEqual([]);
    });

  it("points to answers that the Help page has", () => {
    const text = readFileSync(new URL("../src/help/questions.md", import.meta.url), "utf8");
    for (const n of NEEDS) if (n.help) expect(text, n.id).toContain(`{#${n.help}}`);
  });

  it("offers the couples' form for couples", () => {
    expect(NEEDS.find((n) => n.id === "couple-apart")!.answers.filter(isTool).map((a) => a.tool)).toEqual(["keepApart"]);
  });
});

describe("finding a need in a person's own words", () => {
  const index = needIndex(NEEDS);
  const score = (list: [string, string, string[]][] | unknown) => {
    const places = (list as [string, string, string[]][]).map(([, title, want]) => findNeeds(index, title).findIndex((n) => want.includes(n.id)));
    return { top: places.filter((p) => p === 0).length, three: places.filter((p) => p >= 0 && p < 3).length, six: places.filter((p) => p >= 0).length };
  };

  it("labels the forum's titles with needs that exist", () => {
    const known = new Set(NEEDS.map((n) => n.id));
    for (const [, title, want] of [...QUERIES.first, ...QUERIES.second] as unknown as [string, string, string[]][]) for (const w of want) expect(known, title).toContain(w);
  });
  it("finds as many of the forum's questions as when it was measured", () => {
    const [a, b] = [score(QUERIES.first), score(QUERIES.second)];
    expect(a.top).toBeGreaterThanOrEqual(41);
    expect(a.three).toBeGreaterThanOrEqual(58);
    expect(a.six).toBeGreaterThanOrEqual(62);
    expect(b.top).toBeGreaterThanOrEqual(35);
    expect(b.three).toBeGreaterThanOrEqual(49);
    expect(b.six).toBeGreaterThanOrEqual(57);
  });
  it.each([
    ["husband and wife can't work the same shift", "couple-apart"],
    ["my married profesors must never teach at the same time", "couple-apart"],
    ["lecturer comes on just three days", "teacher-few-days"],
    ["no free periods for pupils", "students-gaps"],
    ["PE should be the last lesson", "last-lesson"],
    ["TEACHER ONLY THREE DAYS!!", "teacher-few-days"],
  ])("finds %s", (words, id) => {
    expect(findNeeds(index, words).slice(0, 3).map((n) => n.id)).toContain(id);
  });
  it.each(["", "   ", "??", "zebra quantum pineapple", "the of and"])("finds nothing for %j", (words) => {
    expect(findNeeds(index, words)).toEqual([]);
  });
  it("finds every need by its own sentence", () => {
    expect(NEEDS.filter((n) => findNeeds(index, n.need)[0]?.id !== n.id).map((n) => n.id)).toEqual([]);
  });
});
