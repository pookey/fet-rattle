// Writes src/edit/removal.json from the port's rattle/web_remove/src/table.rt, which rattle/web_remove/tools/table.py reads from the
// original's Rules::updateConstraintsAfterRemoval (rules.cpp 13402). Checks that each field it names has a kind that names something.
//   npx tsx scripts/removal-table.ts
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readFileSync, writeFileSync } from "node:fs";
import schema from "../../tools/schema/schema.json" with { type: "json" };

const here = new URL(".", import.meta.url);
const text = readFileSync(new URL("../../rattle/web_remove/src/table.rt", here), "utf8");
const kinds = new Map(schema.constraints.map((c) => [c.name, c.fields.map((f) => f.kind)]));
const NAMES = new Set(["Teacher", "Students", "Subject", "ActivityTag", "Room", "Building", "ActivityId"]);
const LISTS = new Set(["ActivityTags", "Rooms", "RealRooms", "ActivityIds", "ActivityIdSet"]);
const out: Record<string, { must: [number, boolean][]; lists: [number, number][]; allLists: boolean }> = {};
for (const m of text.matchAll(/name: b"(\w+)", must: &\[([^\]]*)\], lists: &\[([^\]]*)\], all_lists: (\w+)/g)) {
  const must = [...m[2].matchAll(/\((\d+), (\w+)\)/g)].map((x) => [Number(x[1]), x[2] === "true"] as [number, boolean]);
  const lists = [...m[3].matchAll(/\((\d+), (\d+)\)/g)].map((x) => [Number(x[1]), Number(x[2])] as [number, number]);
  const k = kinds.get(m[1]);
  if (!k) throw new Error(`${m[1]} is not in schema.json`);
  for (const [f] of must) if (!NAMES.has(k[f])) throw new Error(`${m[1]} field ${f} is ${k[f]}`);
  for (const [f] of lists) if (!LISTS.has(k[f])) throw new Error(`${m[1]} list ${f} is ${k[f]}`);
  out[m[1]] = { must, lists, allLists: m[4] === "true" };
}
writeFileSync(new URL("../src/edit/removal.json", here), JSON.stringify(out, null, 0).replace(/\},"/g, '},\n"') + "\n");
console.log(`${Object.keys(out).length} types of constraint`);
