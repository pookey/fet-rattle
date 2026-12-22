// Why a lesson can't start at a time, for the commonest reasons: a break, or a teacher or students not available. From
// computeNotAllowedTimesPercentages (generate_pre.cpp 16316), where each of these constraints, active and of weight 100% (FET
// refuses to generate with any other weight), forbids every start whose lesson would cover one of its slots.
// Leaves out the rest of what that function and FET's other checks forbid, such as preferred starting times and time slots:
// FET still refuses those when generating, naming the activity.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel } from "../../api";

/** The subgroups of a students set: the sets at the bottom of it, or the set itself when nothing is below it, as FET counts them. */
function subgroups(model: FetModel, name: string, out = new Set<string>()): Set<string> {
  const s = model.studentsSets.find((x) => x.name === name);
  if (!s || !s.below.length) out.add(name);
  else for (const b of s.below) subgroups(model, b, out);
  return out;
}

type Slot = { day: number; hour: number };

export function blockedAt(model: FetModel, id: number, day: number, hour: number): string | null {
  const a = model.activities.find((x) => x.id === id);
  if (!a) return null;
  const covers = (slots: Slot[]) => slots.some((s) => s.day === day && s.hour >= hour && s.hour < hour + a.duration);
  let mine: Set<string> | null = null;
  for (const c of model.timeConstraints) {
    if (!c.active) continue;
    const slots = (c.values.Slots as Slot[] | undefined) ?? [];
    if (c.type === "BreakTimes" && covers(slots)) return "That's a break";
    if (c.type === "TeacherNotAvailableTimes" && a.teachers.includes(c.values.Teacher as string) && covers(slots)) {
      return `${c.values.Teacher as string} isn't available then`;
    }
    if (c.type === "StudentsSetNotAvailableTimes" && covers(slots)) {
      mine ??= new Set(a.students.flatMap((s) => [...subgroups(model, s)]));
      for (const g of subgroups(model, c.values.Students as string)) if (mine.has(g)) return `${c.values.Students as string} isn't available then`;
    }
  }
  return null;
}
