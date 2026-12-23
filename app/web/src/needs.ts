// Fills in a constraint's form for a need (src/needs/catalog.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel } from "./api";
import { typeIn, type Need, type Rule } from "../../src/needs/catalog";
import type { Preset } from "./edit";

export function presetOf(r: Rule, n: Need, m: FetModel): Preset {
  return { type: typeIn(r, m.mode)!, values: r.start?.(m) ?? {}, weight: r.weight, need: n.need, how: n.how, care: n.care };
}
