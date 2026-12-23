// A teacher's unavailable times, each marked "can't" (a must) or "would rather not" (a wish), with a reason
// (src/edit/unavailable.ts): the musts are FET's not available times, the wishes a soft preferred time slots constraint.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_WISH_WEIGHT, MAX_REASON, readTeacherTimes, type MarkedSlot } from "../../../../src/edit/unavailable";
import type { FetModel } from "../../api";
import { EditDialog } from "../../edit";

type Mark = "must" | "wish" | "free";
const MARKS: { mark: Mark; label: string; cell: string; swatch: string }[] = [
  { mark: "must", label: "Can't teach", cell: "bg-rose-600 text-white", swatch: "bg-rose-600" },
  { mark: "wish", label: "Would rather not", cell: "bg-amber-300 text-amber-950", swatch: "bg-amber-300" },
  { mark: "free", label: "Free", cell: "bg-white dark:bg-slate-900", swatch: "border border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900" },
];
const key = (d: number, h: number) => `${d},${h}`;

export function TeacherTimesDialog({ model, teacher, onClose }: { model: FetModel; teacher: string; onClose: () => void }) {
  const start = useMemo(() => readTeacherTimes(model, teacher), [model, teacher]);
  const [marks, setMarks] = useState<Map<string, { mark: Mark; reason: string }>>(new Map());
  const [brush, setBrush] = useState<Mark>("must");
  const [weight, setWeight] = useState(DEFAULT_WISH_WEIGHT);
  const [active, setActive] = useState(true);
  useEffect(() => {
    const m = new Map<string, { mark: Mark; reason: string }>();
    for (const s of start.must) m.set(key(s.day, s.hour), { mark: "must", reason: s.reason });
    for (const s of start.wish) m.set(key(s.day, s.hour), { mark: "wish", reason: s.reason });
    setMarks(m);
    setWeight(start.wishWeight);
    setActive(start.wishActive);
  }, [start]);
  const paint = (d: number, h: number, mark: Mark) =>
    setMarks((old) => {
      const next = new Map(old);
      const was = old.get(key(d, h));
      if (mark === "free") next.delete(key(d, h));
      else next.set(key(d, h), { mark, reason: was?.reason ?? "" });
      return next;
    });
  const setReason = (k: string, reason: string) => setMarks((old) => new Map(old).set(k, { ...old.get(k)!, reason }));
  const marked = [...marks].map(([k, v]) => ({ k, day: Number(k.split(",")[0]), hour: Number(k.split(",")[1]), ...v })).sort((a, b) => a.day - b.day || a.hour - b.hour);
  const list = (mark: Mark): MarkedSlot[] => marked.filter((x) => x.mark === mark).map(({ day, hour, reason }) => ({ day, hour, reason }));
  const wishes = list("wish").length;
  const ma = model.mode === "Mornings_Afternoons";

  return (
    <EditDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`When ${teacher} can't teach`}
      description="Mark the times they can't teach, which FET must keep free, and the times they would rather not, which FET tries to keep free. A reason helps later, when a timetable won't fit and some wishes have to give."
      edit={() => ({ op: "teacherTimes", teacher, must: list("must"), wish: list("wish"), wishWeight: weight, wishActive: active })}
      wide
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="What clicking a time marks" className="flex flex-wrap gap-2">
          {MARKS.map((b) => (
            <label key={b.mark} className={clsx("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm has-focus-visible:ring-2 has-focus-visible:ring-accent-500", brush === b.mark ? "border-accent-500 bg-accent-50 dark:bg-accent-500/15" : "border-slate-200 dark:border-slate-700")}>
              <input type="radio" className="sr-only" name="brush" checked={brush === b.mark} onChange={() => setBrush(b.mark)} />
              <span className={clsx("size-3.5 rounded", b.swatch)} aria-hidden /> {b.label}
            </label>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-0.5 text-xs select-none">
            <caption className="sr-only">
              {teacher}'s week: choose what to mark above, then click the times
            </caption>
            <thead>
              <tr>
                <th />
                {model.days.map((d, i) => (
                  <th key={i} scope="col" className="px-1 pb-1 font-medium">
                    {d.name}
                    {ma && <span className="muted block font-normal">{i % 2 ? "afternoon" : "morning"}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.hours.map((hr, h) => (
                <tr key={h}>
                  <th scope="row" className="pr-2 text-right font-medium">
                    {hr.name}
                  </th>
                  {model.days.map((d, di) => {
                    const m = marks.get(key(di, h));
                    const look = MARKS.find((x) => x.mark === (m?.mark ?? "free"))!;
                    return (
                      <td key={di} className="p-0">
                        <button
                          type="button"
                          className={clsx("h-8 w-14 rounded border border-slate-200 text-[11px] dark:border-slate-700", look.cell)}
                          aria-label={`${d.name} ${hr.name}: ${look.label.toLowerCase()}`}
                          title={m?.reason || undefined}
                          onClick={() => paint(di, h, m?.mark === brush ? "free" : brush)}
                        >
                          {m?.mark === "must" ? "can't" : m?.mark === "wish" ? "rather not" : ""}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {marked.length > 0 && (
          <fieldset>
            <legend className="label">Reasons</legend>
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {marked.map((x) => (
                <li key={x.k} className="grid items-center gap-2 sm:grid-cols-[9rem_8rem_1fr]">
                  <span className="text-sm font-medium">
                    {model.days[x.day].name} {model.hours[x.hour].name}
                  </span>
                  <span className={clsx("badge w-fit", x.mark === "must" ? "bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-100" : "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100")}>{x.mark === "must" ? "Can't teach" : "Would rather not"}</span>
                  <input
                    className="input py-1"
                    maxLength={MAX_REASON}
                    placeholder="Reason, such as teaches at another school"
                    aria-label={`Reason for ${model.days[x.day].name} ${model.hours[x.hour].name}`}
                    value={x.reason}
                    onChange={(e) => setReason(x.k, e.target.value.replace(/\n/g, " "))}
                  />
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        {wishes > 0 && (
          <div className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2 dark:border-slate-800">
            <div>
              <label className="label" htmlFor="wish-weight">
                How strongly FET keeps the wishes (%)
              </label>
              <input id="wish-weight" className="input" type="number" min={1} max={99.9} step="any" value={weight} onChange={(e) => setWeight(Number(e.target.value))} />
              <p className="muted mt-1 text-xs">Under 100%: FET tries to keep these times free and may give some up when it can't fit everything.</p>
            </div>
            <label className="mt-6 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={active} onChange={(e) => setActive(e.target.checked)} />
              <span>
                Wishes in force
                <span className="muted block text-xs">Turn them off to see if the timetable fits without them. They stay marked.</span>
              </span>
            </label>
          </div>
        )}
        <p className="muted text-xs">
          {list("must").length} can't, {wishes} would rather not. In FET's file these are the teacher's not available times and, for the wishes, a preferred time slots constraint at {weight}%, with the reasons in their comments.
        </p>
      </div>
    </EditDialog>
  );
}
