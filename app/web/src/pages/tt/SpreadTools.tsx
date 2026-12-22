// FET's two tools for the minimum days between split lessons (src/edit/spread.ts), with FET's last confirmation shown as a preview:
// what goes, what is added, and FET's warning about split activities with more parts than days.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../../api";
import { Alert, Spinner } from "../../components/ui";
import { EditDialog, type Edit } from "../../edit";
import { useTimetableIds } from "../../useTimetable";

type SpreadPlan =
  | { ok: false; refusal: string }
  | { ok: true; removed: number[]; addedText: string[]; skipped: unknown[]; tooMany: number[][] };

function usePreview<T>(edit: Edit) {
  const { org, tt } = useTimetableIds();
  const key = JSON.stringify(edit);
  const [asked, setAsked] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setAsked(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  const q = useQuery({
    queryKey: ["preview", org, tt, asked],
    queryFn: () => api.post<{ takes: T | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit: JSON.parse(asked) }),
    gcTime: 0,
  });
  return { takes: q.data?.takes ?? null, ready: asked === key && !q.isFetching };
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="label">
        {title} ({items.length})
      </p>
      {items.length ? (
        <ul tabIndex={0} aria-label={title} className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700">
          {items.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      ) : (
        <p className="muted text-sm">None.</p>
      )}
    </div>
  );
}

const Weight = ({ id, label, value, onChange, disabled }: { id: string; label: string; value: number; onChange: (v: number) => void; disabled?: boolean }) => (
  <div>
    <label className="label" htmlFor={id}>
      {label}
    </label>
    <div className="flex items-center gap-1">
      <input id={id} className="input w-24 tabular-nums" type="number" min={0} max={100} step="any" value={Number.isNaN(value) ? "" : value} disabled={disabled} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} />
      <span className="text-sm">%</span>
    </div>
  </div>
);

export function SpreadDialog({ onClose, descriptions }: { onClose: () => void; descriptions: string[] }) {
  const [consecutive, setConsecutive] = useState(true);
  const [weight, setWeight] = useState(95);
  const [two, setTwo] = useState(false);
  const [weight2, setWeight2] = useState(95);
  const [three, setThree] = useState(false);
  const [weight3, setWeight3] = useState(95);
  const [isolated, setIsolated] = useState<1 | 2 | 3>(1);
  const [sure, setSure] = useState(false);
  const edit: Edit = { op: "spread", consecutive, weight, two, weight2, three, weight3, isolated };
  const { takes, ready } = usePreview<{ spread: SpreadPlan }>(edit);
  const p = takes?.spread;
  return (
    <EditDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="Spread split lessons over the week"
      description="As FET's tool: for every lesson split into parts, its minimum days constraints are replaced by new ones, so the parts go on different days. FET suggests weights between 95% and 100%; 100% when they must always be apart."
      submit="Spread the lessons"
      edit={() => {
        if (Number.isNaN(weight)) return "Invalid weight (percentage) for all split activities - must be real number >=0.0 and <=100.0";
        if (two && Number.isNaN(weight2)) return "Invalid weight (percentage) for activities split into 2 components - must be real number >=0.0 and <=100.0";
        if (three && Number.isNaN(weight3)) return "Invalid weight (percentage) for activities split into 3 components - must be real number >=0.0 and <=100.0";
        if (!ready) return "Wait a moment: the result is being worked out";
        if (p && !p.ok) return p.refusal;
        if (p?.ok && p.tooMany.length && !sure) return "Tick the box above to go on";
        return edit;
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Weight id="w-all" label="All parts on different days" value={weight} onChange={setWeight} />
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={two} onChange={(e) => setTwo(e.target.checked)} /> Split in 2: at least 2 days apart
          </label>
          <Weight id="w-two" label="Weight for 2 parts" value={weight2} onChange={setWeight2} disabled={!two} />
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={three} onChange={(e) => setThree(e.target.checked)} /> Split in 3: not on 3 days in a row
          </label>
          <Weight id="w-three" label="Weight for 3 parts" value={weight3} onChange={setWeight3} disabled={!three} />
        </div>
      </div>
      {three && (
        <fieldset>
          <legend className="label">The part 2 days away from both others</legend>
          <div className="flex gap-4 text-sm">
            {([1, 2, 3] as const).map((k) => (
              <label key={k} className="flex items-center gap-1.5">
                <input type="radio" name="isolated" checked={isolated === k} onChange={() => setIsolated(k)} /> Part {k}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={consecutive} onChange={(e) => setConsecutive(e.target.checked)} /> If 2 parts are on the same day, make them consecutive
      </label>
      <div aria-live="polite" className="space-y-3">
        {!p ? (
          <Spinner />
        ) : !p.ok ? (
          <Alert tone="error" title="FET doesn't allow this">
            {p.refusal}
          </Alert>
        ) : (
          <>
            {p.tooMany.length > 0 && (
              <>
                <Alert tone="warning" title="Some lessons have more parts than days">
                  It is not recommended to add a constraint min 1 days between activities for such activities. Divide them again with fewer parts, and come back here.{" "}
                  {p.tooMany.map((ids) => `Activities ${ids.join(", ")}.`).join(" ")}
                </Alert>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> Go on anyway
                </label>
              </>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <List title="Removed" items={p.removed.map((i) => descriptions[i] ?? `Constraint ${i + 1}`)} />
              <List title="Added" items={p.addedText} />
            </div>
            <p className="muted text-xs">
              If you use constraints of same starting time, same starting day or max 0 days between activities, remove the redundant constraints afterwards, as FET advises.
            </p>
          </>
        )}
      </div>
    </EditDialog>
  );
}

export function RedundantDialog({ onClose, descriptions }: { onClose: () => void; descriptions: string[] }) {
  const { takes } = usePreview<{ redundant: number[] }>({ op: "removeRedundant" });
  const at = takes?.redundant;
  return (
    <EditDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Remove redundant constraints"
      description="As FET's tool: a min days (or min half days) constraint is redundant when another one covers the same lessons, counting lessons that must start at the same time or on the same day as one. FET doesn't delete it: it makes its weight 0%."
      submit="Make them 0%"
      edit={() => (at && !at.length ? "There are no redundant constraints of type min days or min half days between activities" : { op: "removeRedundant" })}
    >
      <div aria-live="polite">{!at ? <Spinner /> : <List title="Made 0%" items={at.map((i) => descriptions[i] ?? `Constraint ${i + 1}`)} />}</div>
    </EditDialog>
  );
}
