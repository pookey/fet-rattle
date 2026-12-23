// Teachers and shifts: teachers of whom only one may work in each shift (a couple with small children), and teachers who work in
// one shift a day at most. Each needs a constraint for every shift or day, which src/edit/shifts.ts writes in one go.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { useState } from "react";
import type { FetModel } from "../../api";
import { middle } from "../../../../src/needs/catalog";
import { keepApartProblem, oneShiftProblem, shiftsOf } from "../../../../src/edit/shifts";
import { EditDialog, MultiPick } from "../../edit";

export function ShiftsDialog({ tool, model, onClose, onDone }: { tool: "keepApart" | "oneShift"; model: FetModel; onClose: () => void; onDone?: () => void }) {
  const apart = tool === "keepApart";
  const ma = model.mode === "Mornings_Afternoons";
  const [teachers, setTeachers] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const [starts, setStarts] = useState<number[]>(ma || model.hours.length < 2 ? [] : [middle(model)]);
  const shifts = { starts: whole ? [] : starts, wholeDay: ma && whole };
  const perDay = shiftsOf(model, shifts);
  const each = perDay[0] ?? [];
  const problem = () => {
    if (apart && !whole && !ma && !starts.length) return "Choose the hour at which the second shift starts, or choose the whole day";
    return apart ? keepApartProblem(model, teachers, shifts) : oneShiftProblem(model, teachers, shifts);
  };
  const count = apart ? perDay.flat().length : teachers.length * perDay.reduce((n, d) => n + (d.length * (d.length - 1)) / 2, 0);
  return (
    <EditDialog
      open
      onOpenChange={(o) => !o && onClose()}
      onDone={onDone}
      title={apart ? "Teachers who must not work the same shift" : "One shift a day at most"}
      description={apart ? "Only one of these teachers will have lessons in each shift. FET chooses which." : "These teachers will have lessons in only one of the day's shifts. FET chooses which, day by day."}
      edit={() => problem() ?? { op: tool, teachers, ...shifts }}
      submit="Add"
      wide
    >
      <MultiPick id="shift-teachers" label="Teachers" options={model.teachers.map((t) => t.name)} value={teachers} onChange={setTeachers} />
      {apart && (
        <div role="radiogroup" aria-label="What they must not share" className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="shift-whole" checked={!whole} onChange={() => setWhole(false)} /> Not the same {ma ? "half day" : "shift"}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="shift-whole" checked={whole} onChange={() => setWhole(true)} /> Not the same day at all
          </label>
        </div>
      )}
      {!ma && !whole && (
        <fieldset>
          <legend className="label">A new shift starts at</legend>
          <div className="flex flex-wrap gap-1.5">
            {model.hours.map((h, i) =>
              i === 0 ? null : (
                <button
                  key={i}
                  type="button"
                  aria-pressed={starts.includes(i)}
                  onClick={() => setStarts(starts.includes(i) ? starts.filter((x) => x !== i) : [...starts, i].sort((a, b) => a - b))}
                  className={clsx("rounded-lg border px-2.5 py-1 text-sm", starts.includes(i) ? "border-accent-600 bg-accent-600 text-white" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800")}
                >
                  {h.name}
                </button>
              ),
            )}
          </div>
          <p className="muted mt-2 text-sm">
            {each.length === 1 ? "The whole day is one shift." : `Each day has ${each.length} shifts: ${each.map((x) => (x.length === 1 ? model.hours[x[0].hour].name : `${model.hours[x[0].hour].name} to ${model.hours[x[x.length - 1].hour].name}`)).join("; ")}.`}
          </p>
        </fieldset>
      )}
      <p className="muted text-sm">
        {apart
          ? `This adds ${count} constraints, one for each ${whole ? "day" : "shift"}, and an activity tag to each teacher's activities. If you add lessons for them later, set this up again: it replaces what it added before for the same teachers.`
          : `This adds ${count} ${count === 1 ? "constraint" : "constraints"}. Setting it up again for a teacher replaces theirs.`}
      </p>
    </EditDialog>
  );
}
