// Dividing a year into groups and subgroups by categories, as FET's "Divide year" dialog (src/edit/divide.ts). Each category is
// typed as one division per line; an empty line is left out, as FET's "Add division" ignores empty text. What the division would
// make, and what it would take away, comes from the server before anything changes, as FET asks first.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type FetModel } from "../../api";
import { Alert, Spinner } from "../../components/ui";
import { EditDialog } from "../../edit";
import { useTimetableIds } from "../../useTimetable";
import type { Edit } from "../../edit";

type Plan =
  | { ok: false; refusal: string }
  | { ok: true; groups: string[]; subgroups: { name: string }[]; subgroupCount: number; gone: { groups: string[]; subgroups: string[] }; warnings: string[] };

const lines = (t: string) => t.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l !== "");
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function DivideYearDialog({ year, model, onClose }: { year: string; model: FetModel; onClose: () => void }) {
  const { org, tt } = useTimetableIds();
  const y = model.studentsSets.find((s) => s.name === year);
  const [cats, setCats] = useState<string[]>(() => (y?.categories.length ? y.categories.map((c) => c.join("\n")) : ["", ""]));
  const [separator, setSeparator] = useState(y?.separator ?? " ");
  const [permanent, setPermanent] = useState(y?.permanent ?? false);
  const [sure, setSure] = useState(false);
  const edit: Edit = { op: "divideYear", year, categories: cats.map(lines), separator, permanent };
  const key = JSON.stringify(edit);
  // Ask the server once typing stops.
  const [asked, setAsked] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setAsked(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  useEffect(() => setSure(false), [asked]);
  const preview = useQuery({
    queryKey: ["preview", org, tt, asked],
    queryFn: () => api.post<{ takes: { activities: number; timeConstraints: number; spaceConstraints: number; divide: Plan } | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit: JSON.parse(asked) }),
    gcTime: 0,
  });
  const t = preview.data?.takes;
  const p = t?.divide;
  const goes = p?.ok ? p.gone.groups.length + p.gone.subgroups.length : 0;
  const asks = p?.ok ? goes > 0 || p.warnings.length > 0 : false;
  const setCat = (i: number, v: string) => setCats(cats.map((c, j) => (j === i ? v : c)));
  const withData = t ? [t.activities && plural(t.activities, "activity", "activities"), t.timeConstraints && plural(t.timeConstraints, "time constraint", "time constraints"), t.spaceConstraints && plural(t.spaceConstraints, "space constraint", "space constraints")].filter(Boolean) : [];
  return (
    <EditDialog
      open
      onOpenChange={(o) => !o && onClose()}
      wide
      title={`Divide ${year} into groups`}
      description="Give each category its divisions, such as the classes in one and the languages in another. Each division becomes a group, and each mix of one division from every category becomes a subgroup in all of its groups, as in FET."
      submit="Divide the year"
      danger={goes > 0}
      edit={() => {
        if (asked !== key || preview.isFetching) return "Wait a moment: the result is being worked out";
        if (p && !p.ok) return p.refusal;
        if (asks && !sure) return "Tick the box above to confirm";
        return edit;
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {cats.map((c, i) => (
          <div key={i}>
            <div className="mb-1 flex items-center justify-between">
              <label className="label mb-0" htmlFor={`cat-${i}`}>
                Category {i + 1}
              </label>
              <button type="button" className="btn-ghost p-1" onClick={() => setCats(cats.filter((_, j) => j !== i))} aria-label={`Remove category ${i + 1}`} title={`Remove category ${i + 1}`}>
                <Trash2 className="size-4" />
              </button>
            </div>
            <textarea id={`cat-${i}`} className="input min-h-28 font-mono text-sm" value={c} onChange={(e) => setCat(i, e.target.value)} placeholder={i === 0 ? "a\nb\nc" : "French\nGerman"} aria-describedby="cat-hint" />
          </div>
        ))}
      </div>
      <p id="cat-hint" className="muted text-xs">
        One division per line.
      </p>
      <div className="flex flex-wrap items-end gap-4">
        {cats.length < 14 && (
          <button type="button" className="btn-secondary" onClick={() => setCats([...cats, ""])}>
            <Plus className="size-4" /> Add a category
          </button>
        )}
        <div>
          <label className="label" htmlFor="separator">
            Between the names
          </label>
          <input id="separator" className="input w-28 font-mono" value={separator} onChange={(e) => setSeparator(e.target.value)} disabled={!cats.length} aria-describedby="separator-hint" />
        </div>
        <p id="separator-hint" className="muted max-w-xs text-xs">
          A space by default, so a group is named <span className="font-mono whitespace-pre">“{year + separator + (lines(cats[0] ?? "")[0] ?? "A")}”</span>.
        </p>
        {cats.length >= 3 && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={permanent} onChange={(e) => setPermanent(e.target.checked)} /> Also make groups of the first category with each other one
          </label>
        )}
      </div>

      <div aria-live="polite">
        {!p ? (
          <Spinner />
        ) : !p.ok ? (
          <Alert tone="error" title="FET doesn't allow this">
            {p.refusal}
          </Alert>
        ) : (
          <div className="space-y-3">
            <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
              <p className="font-medium">
                Makes {plural(p.groups.length, "group", "groups")} and {plural(p.subgroupCount, "subgroup", "subgroups")}.
              </p>
              {p.groups.length > 0 && (
                <p className="mt-1 text-slate-600 dark:text-slate-300">
                  Groups: {p.groups.slice(0, 12).join(", ")}
                  {p.groups.length > 12 ? ` and ${p.groups.length - 12} more` : ""}.
                  {p.subgroupCount > 0 && ` Subgroups such as ${p.subgroups.slice(0, 3).map((s) => s.name).join(", ")}.`}
                </p>
              )}
              <p className="mt-1 text-slate-600 dark:text-slate-300">New groups and subgroups keep the number of students of an old one with the same name, but not its long name, code or comments.</p>
            </div>
            {p.warnings.map((w) => (
              <Alert key={w} tone="warning">
                {w}
              </Alert>
            ))}
            {goes > 0 && (
              <Alert tone="warning" title="These are removed">
                {[p.gone.groups.length && `Groups: ${p.gone.groups.join(", ")}.`, p.gone.subgroups.length && `Subgroups: ${p.gone.subgroups.join(", ")}.`].filter(Boolean).join(" ")}
                {withData.length > 0 && ` With them go ${withData.join(", ")}, which no longer make sense without them, as in FET.`} To keep a group, keep its division's name and the same text between the names.
              </Alert>
            )}
            {asks && (
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> {goes > 0 ? `Yes, divide ${year} again and remove these` : "Yes, divide the year this way"}
              </label>
            )}
          </div>
        )}
      </div>
    </EditDialog>
  );
}
