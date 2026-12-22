// A constraint in a sentence, for the list of rules that clash (src/engine/possible.ts). The types that turn up there most have a
// sentence of their own; the others use FET's own description, on one line.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { longDescription, type DescribeContext } from "./describe.js";
import type { Constraint, Slot } from "./model.js";

const FEW = 8;

function list(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function at(ctx: DescribeContext, s: Slot): string {
  return `${ctx.days[s.day]?.name ?? "?"} ${ctx.hours[s.hour]?.name ?? "?"}`;
}

/** The few times someone is there, or the few they are away; otherwise how many. */
function availability(ctx: DescribeContext, who: string, away: Slot[]): string {
  const all = ctx.days.length * ctx.hours.length;
  const shut = new Set(away.map((s) => `${s.day},${s.hour}`));
  if (shut.size >= all) return `${who} is never available.`;
  if (shut.size <= FEW) return `${who} is not available at ${list(away.map((s) => at(ctx, s)))}.`;
  const open: Slot[] = [];
  for (let day = 0; day < ctx.days.length; day++) for (let hour = 0; hour < ctx.hours.length; hour++) if (!shut.has(`${day},${hour}`)) open.push({ day, hour });
  if (open.length <= FEW) return `${who} is only available at ${list(open.map((s) => at(ctx, s)))}.`;
  const days = [...new Set(open.map((s) => s.day))];
  const on = days.length < ctx.days.length ? `, on ${days.length} ${days.length === 1 ? "day" : "days"}` : "";
  return `${who} is only available at ${open.length} of the week's ${all} times${on}.`;
}

function lesson(ctx: DescribeContext, id: number): string {
  const a = ctx.activity(id);
  if (!a) return `Activity ${id}`;
  const who = a.students.length ? a.students.join(", ") : a.teachers.join(", ");
  return `${a.subject}${who ? ` (${who})` : ""}, activity ${id},`;
}

export function plainly(ctx: DescribeContext, c: Constraint): string {
  const v = c.values as any;
  const must = c.weight === 100;
  switch (c.type) {
    case "TeacherNotAvailableTimes":
      return availability(ctx, v.Teacher, v.Slots);
    case "StudentsSetNotAvailableTimes":
      return availability(ctx, v.Students, v.Slots);
    case "BreakTimes":
      return v.Slots.length <= FEW ? `There is a break at ${list(v.Slots.map((s: Slot) => at(ctx, s)))}.` : `There are breaks at ${v.Slots.length} times in the week.`;
    case "MinDaysBetweenActivities": {
      const what = `Activities ${list(v.ActivityIds.map(String))}`;
      // Under 100% FET still never puts a third one on the same day (since FET 6.4.0, whatever the weight).
      if (!must) return `${what} are to be spread over the week. FET allows at most two of them on the same day${v.ConsecutiveIfSameDay ? ", and only back to back" : ""}, whatever the weight.`;
      return v.MinDays === 1 ? `${what} must all be on different days.` : `${what} must be at least ${v.MinDays} days apart.`;
    }
    case "ActivityPreferredStartingTime":
      if (!must) break;
      return `${lesson(ctx, v.ActivityId)} must start ${v.Day >= 0 && v.Day < ctx.days.length ? `on ${ctx.days[v.Day].name}` : "on any day"}${v.Hour >= 0 && v.Hour < ctx.hours.length ? ` at ${ctx.hours[v.Hour].name}` : ""}${v.PermanentlyLocked ? " (locked)" : ""}.`;
    case "ActivitiesSameStartingTime":
      if (!must) break;
      return `Activities ${list(v.ActivityIds.map(String))} must start at the same time.`;
    case "TeacherMaxDaysPerWeek":
      return `${v.Teacher} works at most ${v.MaxDaysPerWeek} ${v.MaxDaysPerWeek === 1 ? "day" : "days"} a week.`;
  }
  const lines = longDescription(ctx, c)
    .split("\n")
    .filter((l) => l && l !== "Time constraint" && l !== "Space constraint" && l !== "Weight (percentage)=100%");
  const text = lines.join(" · ");
  return text.length > 500 ? text.slice(0, 500) + "…" : text;
}
