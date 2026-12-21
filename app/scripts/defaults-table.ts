// Writes src/edit/defaults.json from the port's rattle/web_pages/src/defaults.rt, which rattle/web_pages/tools/defaults.py reads from
// the original's dialogs to add a constraint (addormodifytimeconstraint.cpp 235, addormodifyspaceconstraint.cpp 221): the value each
// dialog's spin box or check box starts with, in the other modes and in mornings and afternoons. Limits are written as schema.json
// writes them, for evalLimit.
//   npx tsx scripts/defaults-table.ts
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readFileSync, writeFileSync } from "node:fs";
import schema from "../../tools/schema/schema.json" with { type: "json" };

const LIMITS: Record<string, string> = {
  Hours: "hours", Days: "days", Slots: "days*hours", HalfDays: "days/2", TwiceHours: "2*hours", DaysLessOne: "days-1",
  HalfSlots: "days*hours/2", Terms: "terms", TermsLessOne: "terms-1", SlotsPerTerm: "days_per_term*hours", DaysByMode: "days_by_mode",
};
const here = new URL(".", import.meta.url);
const text = readFileSync(new URL("../../rattle/web_pages/src/defaults.rt", here), "utf8");
const types = new Map(schema.constraints.map((c) => [c.name, c]));
const start = (s: string): number | string | boolean | null => {
  if (s === "None") return null;
  let m = s.match(/^Some\(Start::Bool\((true|false)\)\)$/);
  if (m) return m[1] === "true";
  m = s.match(/^Some\(Start::Int\(Limit::Number\((-?\d+)\)\)\)$/);
  if (m) return Number(m[1]);
  m = s.match(/^Some\(Start::Int\(Limit::(\w+)\)\)$/);
  if (m && LIMITS[m[1]]) return LIMITS[m[1]];
  throw new Error("can't read " + s);
};
const out: Record<string, Record<string, { other: number | string | boolean | null; halves: number | string | boolean | null }>> = {};
let n = 0;
for (const m of text.matchAll(/Default \{ name: b"(\w+)", field: (\d+), other: (None|Some\(.*?\)\)\)?), halves: (None|Some\(.*?\)\)\)?) \}/g)) {
  const t = types.get(m[1]);
  if (!t) throw new Error(`${m[1]} is not in schema.json`);
  const f = t.fields[Number(m[2])];
  (out[m[1]] ??= {})[f.name] = { other: start(m[3]), halves: start(m[4]) };
  n++;
}
writeFileSync(new URL("../src/edit/defaults.json", here), JSON.stringify(out).replace(/\},"(?=[A-Z])/g, '},\n"') + "\n");
console.log(`${n} starting values, ${Object.keys(out).length} types`);
