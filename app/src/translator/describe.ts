// The descriptions of constraints, as FET's getDescription and getDetailedDescription give them, from the templates in
// schema.json (tools/schema/README.md, "Descriptions"; tools/schema/model.py, Rules.short, long, run and place).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { fetWeight } from "./numbers.js";
import { TYPES } from "./schema.js";
import type { Activity, Constraint, FieldValue, NamePair, Slot } from "./model.js";

export interface DescribeContext {
  days: NamePair[];
  hours: NamePair[];
  activity(id: number): Activity | undefined;
}

export function contextOf(m: { days: NamePair[]; hours: NamePair[]; activities: Activity[] }): DescribeContext {
  const byId = new Map(m.activities.map((a) => [a.id, a]));
  return { days: m.days, hours: m.hours, activity: (id) => byId.get(id) };
}

const isSlot = (v: unknown): v is Slot => typeof v === "object" && v !== null && !Array.isArray(v) && "day" in v;

export function shortDescription(ctx: DescribeContext, c: Constraint): string {
  const s = (c.active ? "" : "✗ - ") + run(ctx, c, TYPES[c.type].short_description, undefined, 0);
  return s + (c.comments ? ", C: " + c.comments : "");
}

export function longDescription(ctx: DescribeContext, c: Constraint): string {
  const t = TYPES[c.type];
  let s = run(ctx, c, t.long_description, undefined, 0);
  if (!c.active) s += `Active ${t.space ? "space" : "time"} constraint=no\n`;
  return s + (c.comments ? "Comments=" + c.comments + "\n" : "");
}

function dayName(ctx: DescribeContext, i: number): string {
  return i >= 0 && i < ctx.days.length ? ctx.days[i].name : "";
}

function hourName(ctx: DescribeContext, i: number): string {
  return i >= 0 && i < ctx.hours.length ? ctx.hours[i].name : "";
}

/** Activity::getDescription (short) and getDetailedDescription's first line (long). */
export function activityDescription(ctx: DescribeContext, id: number, long: boolean): string {
  const a = ctx.activity(id);
  if (!long) return !a ? "?" : a.active ? String(id) : `✗-${id}`;
  if (!a) return "Invalid (nonexistent) id for activity";
  const split = a.duration !== a.totalDuration;
  const first = a.groupId === id;
  let s = split && !first ? "    " : "";
  s += a.active ? "" : "✗ - ";
  s += String(a.duration) + (split ? `/${a.totalDuration}` : "") + " - " + (split && first ? "    " : "");
  s += (a.teachers.length ? a.teachers.join(",") : "no teachers") + " - " + a.subject + " - ";
  const tags = a.tags.join(",");
  s += tags ? tags + " - " : "";
  s += a.students.length ? a.students.join(",") : "no students";
  s += a.number !== null ? ` - ${a.number}` : "";
  return s + (a.comments ? " - " + a.comments : "");
}

function run(ctx: DescribeContext, c: Constraint, template: string, item: unknown, position: number): string {
  let out = "";
  let i = 0;
  while (i < template.length) {
    if (template[i] !== "{") {
      let j = template.indexOf("{", i);
      if (j < 0) j = template.length;
      out += template.slice(i, j);
      i = j;
      continue;
    }
    let depth = 1;
    let j = i + 1;
    while (depth) {
      if (template[j] === "{") depth++;
      else if (template[j] === "}") depth--;
      j++;
    }
    out += place(ctx, c, template.slice(i + 1, j - 1), item, position);
    i = j;
  }
  return out;
}

function place(ctx: DescribeContext, c: Constraint, p: string, item: unknown, position: number): string {
  const m = /^(.)(\d*)\|?/s.exec(p)!;
  const letter = m[1];
  const rest = p.slice(m[0].length);
  const n = ctx.hours.length;
  if (letter === "w") return fetWeight(c.weight);
  const f = m[2] ? TYPES[c.type].fields[Number(m[2])] : undefined;
  const v: any = f ? (c.values[f.name] as FieldValue) : item;
  if (letter === "*" || letter === "," || letter === ";") {
    const sep = { "*": "", ",": ", ", ";": "; " }[letter];
    return (v as unknown[]).map((x, k) => run(ctx, c, rest, x, k + 1)).join(sep);
  }
  if (letter === "?" || letter === "S" || letter === "E") {
    const parts: string[] = [];
    let depth = 0;
    let last = 0;
    for (let k = 0; k < rest.length; k++) {
      const ch = rest[k];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      if (ch === "|" && !depth) {
        parts.push(rest.slice(last, k));
        last = k + 1;
      }
    }
    parts.push(rest.slice(last), "", "");
    if (letter === "?") {
      let yes: boolean;
      if (f && f.kind === "IntervalEnd") yes = v < n;
      else if (typeof v === "number") yes = v >= 1;
      else if (Array.isArray(v)) yes = v.length > 0;
      else yes = Boolean(v);
      return run(ctx, c, parts[yes ? 0 : 1], undefined, 0);
    }
    return run(ctx, c, parts[v < n ? 0 : letter === "S" || v < 2 * n ? 1 : 2], undefined, 0);
  }
  if (letter === "b") return v ? "yes" : "no";
  if (letter === "n") return String((v as unknown[]).length);
  if (letter === "a" || letter === "A") return activityDescription(ctx, v as number, letter === "A");
  if (letter === "d") return dayName(ctx, isSlot(v) ? v.day : (v as number));
  if (letter === "h") {
    const h = isSlot(v) ? v.hour : (v as number) >= n ? (v as number) - n : (v as number);
    return hourName(ctx, h);
  }
  if (letter === "g") return (v as Slot).day >= 0 ? dayName(ctx, (v as Slot).day) + " " : "";
  if (Array.isArray(v)) return String(position);
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}
