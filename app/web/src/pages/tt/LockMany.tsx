// Locking or unlocking many lessons at once: all, those on some days, or those with an activity tag. FET's Timetable > Advanced
// lock/unlock menu (src/edit/lock.ts lockMany and unlockMany), with the lessons that end each students' day and FET's advanced
// filter (src/edit/activityfilter.ts), which shows the lessons it picks as you type.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { ActivityFilter, FilterRow } from "../../../../src/edit/activityfilter";
import { api, type FetModel, type Placement } from "../../api";
import { Alert, Spinner } from "../../components/ui";
import { type Edit, EditDialog } from "../../edit";
import { useTimetableIds } from "../../useTimetable";

type Which = "all" | "days" | "tag" | "endOfDay" | "filter";

/** FET's names for what a row searches and how (AdvancedFilterForm). */
const ON: [FilterRow["on"], string][] = [
  ["description", "Description"],
  ["detailed", "Detailed description"],
  ["withConstraints", "Detailed description with constraints"],
];
const HOW: [FilterRow["how"], string][] = [
  ["contains", "Contains"],
  ["notContains", "Does not contain"],
  ["regexp", "Matches regular expression"],
  ["notRegexp", "Does not match regular expression"],
];
const newRow = (): FilterRow => ({ on: "description", how: "contains", text: "" });
interface Picked {
  refused?: string;
  number?: [number, number];
  duration?: [number, number];
  list?: { id: number; text: string; active: boolean }[];
}

export function LockManyDialog({ open, onOpenChange, model, placements, anyLocked }: { open: boolean; onOpenChange: (o: boolean) => void; model: FetModel; placements: Placement[]; anyLocked: boolean }) {
  const [unlock, setUnlock] = useState(false);
  const [which, setWhich] = useState<Which>("all");
  const [days, setDays] = useState<number[]>([]);
  const [tag, setTag] = useState("");
  const [time, setTime] = useState(true);
  const [space, setSpace] = useState(true);
  const [filter, setFilter] = useState<ActivityFilter>({ all: true, caseSensitive: false, rows: [newRow()] });
  useEffect(() => {
    if (open) {
      setUnlock(false);
      setWhich("all");
      setDays([]);
      setTag(model.activityTags[0]?.name ?? "");
      setTime(true);
      setSpace(true);
      setFilter({ all: true, caseSensitive: false, rows: [newRow()] });
    }
  }, [open]);
  const lessons = placements.filter((p) => p.day !== null && p.hour !== null).map((p) => ({ id: p.activityId, day: p.day!, hour: p.hour!, room: p.room, realRooms: p.realRooms }));
  const filterEdit: Edit = unlock ? { op: "unlockMany", which: { kind: "filter", filter }, time, space } : { op: "lockMany", lessons, which: { kind: "filter", filter }, time, space };
  const choice = (v: Which, label: string, hint: string) => (
    <label className={clsx("flex cursor-pointer gap-2 rounded-lg border px-3 py-2 text-sm", which === v ? "border-accent-500 bg-accent-50 dark:bg-accent-500/10" : "border-slate-200 dark:border-slate-700")}>
      <input type="radio" name="which" checked={which === v} onChange={() => setWhich(v)} className="mt-1" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-slate-600 dark:text-slate-300">{hint}</span>
      </span>
    </label>
  );
  const verb = unlock ? "Unlock" : "Lock";
  return (
    <EditDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Lock or unlock lessons"
      wide={which === "filter"}
      description="Locked lessons stay where they are when you generate again, and the rest is fitted around them. Permanently locked lessons are never unlocked here. You can undo this from the history."
      submit={`${verb} lessons`}
      edit={() => {
        if (!time && !space) return "Choose times, rooms or both";
        if (which === "days" && !days.length) return "Please select at least one day!";
        if (which === "tag" && !tag) return "This timetable has no activity tags";
        if (which === "filter") return filterEdit;
        const w = which === "all" ? { kind: "all" as const } : which === "days" ? { kind: "days" as const, days } : which === "tag" ? { kind: "tag" as const, tag } : { kind: "endOfDay" as const };
        if (unlock) return which === "all" ? { op: "unlockAll", time, space } : which === "endOfDay" ? { op: "unlockMany", which: w, time, space, lessons } : { op: "unlockMany", which: w, time, space };
        return { op: "lockMany", lessons, which: w, time, space };
      }}
    >
      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" role="radiogroup" aria-label="Lock or unlock">
        {[false, true].map((u) => (
          <button key={String(u)} type="button" role="radio" aria-checked={unlock === u} disabled={u && !anyLocked} title={u && !anyLocked ? "No lessons are locked" : undefined} onClick={() => setUnlock(u)} className={clsx("rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50", unlock === u ? "bg-accent-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>
            {u ? "Unlock" : "Lock"}
          </button>
        ))}
      </div>
      <fieldset className="space-y-2">
        <legend className="label">Which lessons</legend>
        {choice("all", "Every lesson", unlock ? "Every locked lesson, whether or not this timetable placed it." : "Every lesson where this timetable placed it.")}
        {choice("days", "Lessons on some days", unlock ? "Lessons locked on the days you choose." : "Lessons this timetable placed on the days you choose.")}
        {which === "days" && (
          <div className="flex flex-wrap gap-2 pl-8">
            {model.days.map((d, i) => (
              <label key={i} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={days.includes(i)} onChange={(e) => setDays(e.target.checked ? [...days, i].sort((a, b) => a - b) : days.filter((x) => x !== i))} />
                {d.name}
              </label>
            ))}
          </div>
        )}
        {choice("endOfDay", "Last lessons of the students' days", unlock ? "For each class and day, the last lesson this timetable placed, if it is locked." : "For each class and day, the last lesson this timetable placed.")}
        {model.activityTags.length > 0 && choice("tag", "Lessons with an activity tag", unlock ? "Locked lessons whose activity has the tag." : "Lessons this timetable placed whose activity has the tag.")}
        {which === "tag" && (
          <div className="pl-8">
            <select className="input w-auto" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Activity tag">
              {model.activityTags.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          </div>
        )}
        {choice("filter", "Lessons an advanced filter picks", unlock ? "Locked lessons whose activity's description matches the filter, as in FET." : "Lessons this timetable placed whose activity's description matches the filter, as in FET.")}
        {which === "filter" && <FilterEditor filter={filter} onChange={setFilter} edit={filterEdit} open={open} />}
      </fieldset>
      <fieldset>
        <legend className="label">{verb} their</legend>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={time} onChange={(e) => setTime(e.target.checked)} /> Times
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={space} onChange={(e) => setSpace(e.target.checked)} /> Rooms
          </label>
        </div>
      </fieldset>
    </EditDialog>
  );
}

/** FET's advanced filter: rows of what to search, how, and for what, with the lessons it picks below. */
function FilterEditor({ filter, onChange, edit, open }: { filter: ActivityFilter; onChange: (f: ActivityFilter) => void; edit: Edit; open: boolean }) {
  const { org, tt } = useTimetableIds();
  const key = JSON.stringify(edit);
  // Ask the server once typing stops.
  const [asked, setAsked] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setAsked(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  const preview = useQuery({
    queryKey: ["preview", org, tt, asked],
    queryFn: () => api.post<{ takes: { timeConstraints: number; spaceConstraints: number; picked?: Picked } | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit: JSON.parse(asked) }),
    enabled: open,
    gcTime: 0,
    placeholderData: (p) => p,
  });
  const t = preview.data?.takes;
  const p = t?.picked;
  const setRow = (i: number, r: Partial<FilterRow>) => onChange({ ...filter, rows: filter.rows.map((x, j) => (j === i ? { ...x, ...r } : x)) });
  const unlock = (edit as { op: string }).op === "unlockMany";
  return (
    <div className="space-y-3 pl-8">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <fieldset className="flex gap-3">
          <legend className="sr-only">Rows that must hold</legend>
          {[true, false].map((all) => (
            <label key={String(all)} className="flex items-center gap-1.5">
              <input type="radio" name="filter-all" checked={filter.all === all} onChange={() => onChange({ ...filter, all })} /> {all ? "All rows hold" : "Any row holds"}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={filter.caseSensitive} onChange={(e) => onChange({ ...filter, caseSensitive: e.target.checked })} /> Case sensitive
        </label>
      </div>
      {filter.rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select className="input w-auto" value={r.on} onChange={(e) => setRow(i, { on: e.target.value as FilterRow["on"] })} aria-label={`Row ${i + 1}: what it searches`}>
            {ON.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <select className="input w-auto" value={r.how} onChange={(e) => setRow(i, { how: e.target.value as FilterRow["how"] })} aria-label={`Row ${i + 1}: how`}>
            {HOW.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <input className="input min-w-40 flex-1" value={r.text} onChange={(e) => setRow(i, { text: e.target.value })} aria-label={`Row ${i + 1}: text`} placeholder={r.how.endsWith("egexp") ? "Maths|English" : "Maths"} />
          <button type="button" className="btn-ghost p-2" disabled={filter.rows.length === 1} onClick={() => onChange({ ...filter, rows: filter.rows.filter((_, j) => j !== i) })} aria-label={`Remove row ${i + 1}`} title={`Remove row ${i + 1}`}>
            <Trash2 className="size-4" />
          </button>
        </div>
      ))}
      <button type="button" className="btn-secondary" disabled={filter.rows.length >= 50} onClick={() => onChange({ ...filter, rows: [...filter.rows, newRow()] })}>
        <Plus className="size-4" /> Add a row
      </button>
      <p className="muted text-xs">
        A description reads like “12 - 2 - Ms Smith - Maths - 7a”. The detailed one has a line for each part, such as “Teacher=Ms Smith”, and the one with constraints adds every constraint about the lesson.
      </p>
      {!p ? (
        <Spinner />
      ) : p.refused ? (
        <Alert tone="warning" title="The filter can't be used">
          {p.refused}
        </Alert>
      ) : (
        <div aria-live="polite">
          <p className="text-sm">
            <span className="font-medium">{p.number![1].toLocaleString()}</span> {p.number![1] === 1 ? "activity" : "activities"} picked ({p.number![0].toLocaleString()} active, {p.duration![0].toLocaleString()} of {p.duration![1].toLocaleString()} hours active).{" "}
            {unlock ? `This takes out ${t!.timeConstraints} time and ${t!.spaceConstraints} space locks.` : `This adds ${t!.timeConstraints} time and ${t!.spaceConstraints} space locks.`}
          </p>
          {p.list!.length > 0 && (
            <ul className="mt-2 max-h-48 overflow-auto rounded-lg border border-slate-200 p-2 font-mono text-xs whitespace-pre dark:border-slate-700" aria-label="Activities picked">
              {p.list!.map((a) => (
                <li key={a.id} className={a.active ? "" : "muted"}>
                  {a.text}
                </li>
              ))}
              {p.number![1] > p.list!.length && <li className="muted">and {(p.number![1] - p.list!.length).toLocaleString()} more</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
