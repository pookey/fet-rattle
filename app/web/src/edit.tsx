// Editing: the hook that sends an edit, and the dialogs that make one. Every edit goes to the API, which makes it as FET would or
// refuses it with FET's message (src/edit/index.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { Minus, Plus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api, type ConstraintTypeInfo, type FetModel, type FieldInfo } from "./api";
import { HelpLink } from "./components/HelpLink";
import { Alert, Modal, Spinner } from "./components/ui";
import { useTimetableIds, useTimetableInfo } from "./useTimetable";
import { plainComments, readOptions } from "../../src/edit/teacherchoice";
import { evalLimit } from "../../src/translator/limit";
import type { Edit } from "../../src/edit/index";
import { needsIn } from "../../src/needs/catalog";
import { findNeeds, needIndex } from "../../src/needs/search";
import { NeedCard } from "./components/NeedCard";
import { presetOf } from "./needs";

export type { Edit };

export function useCanEdit() {
  return useTimetableInfo().data?.role !== "viewer";
}

/** Sends an edit; on success the timetable moves to the new revision, which every page then shows. */
export function useEdit() {
  const { org, tt } = useTimetableIds();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (edit: Edit) => api.post<{ revision: number }>(`/orgs/${org}/timetables/${tt}/edits`, { edit }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
      qc.invalidateQueries({ queryKey: ["timetables", org] });
      qc.invalidateQueries({ queryKey: ["revisions", org, tt] });
    },
  });
}

export function useSchema() {
  return useQuery({ queryKey: ["schema"], queryFn: () => api.get<ConstraintTypeInfo[]>("/schema"), staleTime: Infinity });
}

/** A dialog with a form that makes one edit; it closes when the edit is made, and shows FET's message when it is refused. */
export function EditDialog({ open, onOpenChange, onDone, title, description, edit, children, submit = "Save", wide, danger }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Called when the edit was made, before the dialog closes. */
  onDone?: () => void;
  title: string;
  description?: string;
  /** The edit to send, or a message saying what is missing. */
  edit: () => Edit | string;
  children: ReactNode;
  submit?: string;
  wide?: boolean;
  danger?: boolean;
}) {
  const send = useEdit();
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      send.reset();
      setProblem(null);
    }
  }, [open]);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const x = edit();
    if (typeof x === "string") return setProblem(x);
    setProblem(null);
    send.mutate(x, { onSuccess: () => (onDone?.(), onOpenChange(false)) });
  };
  const error = problem ?? (send.error as Error | null)?.message;
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} description={description} wide={wide}>
      <form onSubmit={onSubmit} onChange={() => problem && setProblem(null)} className="space-y-4">
        {children}
        {error && <Alert tone="error" title={problem ? undefined : "FET doesn't allow this"}>{error}</Alert>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button className={danger ? "btn-danger" : "btn-primary"} disabled={send.isPending}>
            {send.isPending && <Spinner className="size-4 text-white" />} {submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TextField({ id, label, value, onChange, autoFocus, multiline }: { id: string; label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; multiline?: boolean }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {multiline ? (
        <textarea id={id} className="input min-h-20" value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} />
      )}
    </div>
  );
}

/** A removal, after saying what goes with it, as FET asks first. */
export function RemoveDialog({ open, onOpenChange, what, edit }: { open: boolean; onOpenChange: (o: boolean) => void; what: string; edit: Edit }) {
  const { org, tt } = useTimetableIds();
  const preview = useQuery({
    queryKey: ["preview", org, tt, JSON.stringify(edit)],
    queryFn: () => api.post<{ takes: { activities: number; timeConstraints: number; spaceConstraints: number } | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit }),
    enabled: open,
    gcTime: 0,
  });
  const t = preview.data?.takes;
  const parts = t ? [t.activities && `${t.activities.toLocaleString()} ${t.activities === 1 ? "activity" : "activities"}`, t.timeConstraints && `${t.timeConstraints} time ${t.timeConstraints === 1 ? "constraint" : "constraints"}`, t.spaceConstraints && `${t.spaceConstraints} space ${t.spaceConstraints === 1 ? "constraint" : "constraints"}`].filter(Boolean) : [];
  return (
    <EditDialog open={open} onOpenChange={onOpenChange} title={`Remove ${what}?`} edit={() => edit} submit="Remove" danger>
      {preview.isLoading ? (
        <Spinner />
      ) : parts.length ? (
        <Alert tone="warning" title="This also removes">
          {parts.join(", ")}, which no longer make sense without it, as in FET.
        </Alert>
      ) : (
        <p className="muted text-sm">Nothing else goes with it. You can restore it from the history.</p>
      )}
    </EditDialog>
  );
}

// ---- choosing names

export function MultiPick({ id, label, options, value, onChange, max = 400 }: { id: string; label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; max?: number }) {
  const [q, setQ] = useState("");
  const parts = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => parts.every((p) => o.toLowerCase().includes(p)));
  const chosen = new Set(value);
  const more = parts.length ? shown.filter((o) => !chosen.has(o)) : [];
  return (
    <fieldset>
      <legend className="label">
        {label} <span className="muted font-normal">({value.length} chosen)</span>
      </legend>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {value.map((v) => (
            <button type="button" key={v} className="badge bg-accent-50 text-accent-700 hover:bg-accent-100 dark:bg-accent-500/15 dark:text-accent-100" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remove ${v}`}>
              {v} ×
            </button>
          ))}
        </div>
      )}
      {options.length > 8 && <input id={id} className="input mb-1.5" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${label.toLowerCase()}`} />}
      {more.length > 1 && (
        <button type="button" className="btn-ghost mb-1.5 px-2 py-1 text-xs" onClick={() => onChange([...value, ...more])}>
          <Plus className="size-3.5" /> Choose all {more.length} found
        </button>
      )}
      <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 p-1 dark:border-slate-700">
        {shown.slice(0, max).map((o) => (
          <label key={o} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
            <input type="checkbox" checked={chosen.has(o)} onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((x) => x !== o))} />
            {o}
          </label>
        ))}
        {shown.length > max && <p className="muted px-2 py-1 text-xs">{shown.length - max} more; search to find them</p>}
        {!shown.length && <p className="muted px-2 py-1 text-xs">None</p>}
      </div>
    </fieldset>
  );
}

export function Pick({ id, label, options, value, onChange, none }: { id: string; label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; none?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {none !== undefined && <option value="">{none}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---- activities

/** AddActivityForm and ModifyActivityForm: an activity, or one split into several lessons a week (FET's "split"), each with its own
 * length. A split one gets FET's constraint that keeps the lessons on different days, with FET's starting values (1 day, 95%,
 * consecutive if on the same day). An existing activity keeps its number of lessons, as in FET. */
export function ActivityDialog({ open, onOpenChange, model, id, preset }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  model: FetModel;
  id?: number;
  /** For a new activity: a teacher, students set or subject to start with, as activity planning opens FET's AddActivityForm. */
  preset?: { teacher?: string; students?: string; subject?: string };
}) {
  const a = id === undefined ? undefined : model.activities.find((x) => x.id === id);
  const group = a ? (a.groupId === 0 ? [a] : model.activities.filter((x) => x.groupId === a.groupId)) : [];
  const [teachers, setTeachers] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [students, setStudents] = useState<string[]>([]);
  const [parts, setParts] = useState<{ duration: number; active: boolean }[]>([{ duration: 1, active: true }]);
  const [minDays, setMinDays] = useState(1);
  const [weight, setWeight] = useState(95);
  const [consecutive, setConsecutive] = useState(true);
  const [half, setHalf] = useState(false);
  // FET's SecondMinDaysDialog, whose recommended answer is "Yes, 95%".
  const [second, setSecond] = useState(true);
  const [secondWeight, setSecondWeight] = useState(95);
  const [comments, setComments] = useState("");
  // The app's own: the teachers picked are the possible ones, and the app chooses one of them (src/edit/teacherchoice.ts).
  const [choose, setChoose] = useState(false);
  const now = a?.teachers ?? [];
  useEffect(() => {
    if (!open) return;
    const options = group.map((x) => readOptions(x.comments)).find((x) => x);
    setChoose(!!options);
    setTeachers(options ?? a?.teachers ?? (preset?.teacher ? [preset.teacher] : []));
    setSubject(a?.subject ?? preset?.subject ?? model.subjects[0]?.name ?? "");
    setTags(a?.tags ?? []);
    setStudents(a?.students ?? (preset?.students ? [preset.students] : []));
    setParts(a ? group.map((x) => ({ duration: x.duration, active: x.active })) : [{ duration: 1, active: true }]);
    setMinDays(1);
    setWeight(95);
    setConsecutive(true);
    setHalf(false);
    setSecond(true);
    setSecondWeight(95);
    setComments(plainComments(a?.comments ?? ""));
  }, [open, id]);
  const ma = model.mode === "Mornings_Afternoons";
  const mostDays = Math.max(0, ma && !half ? Math.trunc(model.days.length / 2) - 1 : model.days.length - 1);
  const asksSecond = minDays > 1 && weight < 100;
  const secondApart = `${minDays - 1} ${half ? (minDays - 1 === 1 ? "half day" : "half days") : minDays - 1 === 1 ? "day" : "days"}`;
  const setCount = (n: number) => setParts(Array.from({ length: Math.min(50, Math.max(1, n)) }, (_, i) => parts[i] ?? { duration: parts[parts.length - 1]?.duration ?? 1, active: true }));
  const data = { teachers: choose ? now : teachers, options: choose ? teachers : [], subject, tags, students, duration: parts[0]?.duration ?? 1, active: parts[0]?.active ?? true, comments };
  const total = parts.reduce((t, p) => t + p.duration, 0);
  const split = parts.length > 1;
  return (
    <EditDialog
      open={open}
      onOpenChange={onOpenChange}
      title={a ? (group.length > 1 ? `Activity ${group[0].id} to ${group[group.length - 1].id}` : `Activity ${a.id}`) : "Add an activity"}
      description={a ? (group.length > 1 ? "These lessons belong together: who teaches them and who takes them is the same for all." : undefined) : "A subject taught to these students by these teachers, as one or more lessons a week."}
      edit={() =>
        !subject
          ? "Choose a subject"
          : choose && teachers.length < 2
            ? "Choose at least two possible teachers, or untick the box under them"
            : a
            ? { op: "changeActivity", id: a.id, activity: data, parts }
            : { op: "addActivity", activity: data, split: split ? { parts, minDays, weight, consecutive, ...(half ? { half } : {}), ...(asksSecond && second ? { second: secondWeight } : {}) } : undefined }
      }
      submit={a ? "Save" : "Add"}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Pick id="act-subject" label="Subject" options={model.subjects.map((s) => ({ value: s.name, label: s.name }))} value={subject} onChange={setSubject} none="Choose a subject" />
        <div>
          <label className="label" htmlFor="act-count">
            Lessons a week
          </label>
          <input id="act-count" className="input" type="number" min={1} max={50} value={parts.length} disabled={!!a} aria-describedby={a ? "act-count-note" : undefined} onChange={(e) => setCount(Number(e.target.value) || 1)} />
          {a && (
            <p id="act-count-note" className="muted mt-1 text-xs">
              As in FET, this can't change. Remove the activity and add it again to change it.
            </p>
          )}
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="label">
            {split ? "Length of each lesson, in hours" : "Length, in hours"} {split && <span className="muted font-normal">({total} in all)</span>}
          </legend>
          <div className="flex flex-wrap gap-3">
            {parts.map((p, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2 py-1.5 dark:border-zinc-700">
                <input className="input w-16 py-1" type="number" min={1} max={model.hours.length} aria-label={split ? `Lesson ${i + 1}: length in hours` : "Length in hours"} value={p.duration} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, duration: Math.max(1, Number(e.target.value) || 1) } : x)))} />
                <label className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={p.active} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)))} /> {split ? `Lesson ${i + 1} active` : "Active"}
                </label>
              </div>
            ))}
          </div>
        </fieldset>
        {split && !a && (
          <fieldset className="rounded-lg border border-zinc-200 p-3 sm:col-span-2 dark:border-zinc-700">
            <legend className="label px-1">Spreading the lessons over the week</legend>
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="label" htmlFor="act-mindays">
                  At least this many days apart
                </label>
                <input id="act-mindays" className="input w-24" type="number" min={0} max={mostDays} value={minDays} onChange={(e) => setMinDays(Math.min(mostDays, Math.max(0, Number(e.target.value) || 0)))} />
              </div>
              <div>
                <label className="label" htmlFor="act-weight">
                  How strictly (%)
                </label>
                <input id="act-weight" className="input w-24" type="number" min={0} max={100} step="any" disabled={minDays === 0} value={weight} onChange={(e) => setWeight(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
              </div>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" checked={consecutive} disabled={minDays === 0} onChange={(e) => setConsecutive(e.target.checked)} /> If two fall on the same day, one right after the other
              </label>
            </div>
            {ma && (
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={half}
                  onChange={(e) => {
                    setHalf(e.target.checked);
                    if (!e.target.checked) setMinDays(Math.min(minDays, Math.max(0, Math.trunc(model.days.length / 2) - 1)));
                  }}
                />{" "}
                Count half days (mornings and afternoons), not real days
              </label>
            )}
            {asksSecond && (
              <div className="mt-3 rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-800/50">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={second} onChange={(e) => setSecond(e.target.checked)} aria-describedby="act-second-help" /> Also keep them at least {secondApart} apart, almost always
                </label>
                <p id="act-second-help" className="muted mt-1">
                  FET's recommendation: a second constraint for when the first is skipped. With both at 95%, the lessons end up at least {secondApart} apart in 99.75% of timetables. Too tight a pair can make a timetable impossible, and either can be removed later.
                </p>
                {second && (
                  <div className="mt-2">
                    <label className="label" htmlFor="act-second-weight">
                      How strictly (%)
                    </label>
                    <input id="act-second-weight" className="input w-24" type="number" min={0} max={100} step="any" value={secondWeight} onChange={(e) => setSecondWeight(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
                  </div>
                )}
              </div>
            )}
            {minDays > 0 && parts.length > (ma && !half ? Math.trunc(model.days.length / 2) : model.days.length) && (
              <Alert tone="warning" title="More lessons than days">
                FET warns that this slows generating down and makes a timetable harder to find. It suggests joining some lessons into longer ones, or adding the extra lessons as a second activity.
              </Alert>
            )}
          </fieldset>
        )}
        <div>
          <MultiPick id="act-teachers" label={choose ? "Possible teachers" : "Teachers"} options={model.teachers.map((t) => t.name)} value={teachers} onChange={setTeachers} />
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={choose} onChange={(e) => setChoose(e.target.checked)} />
            <span>
              Only one of them takes it, and the app chooses who
              {choose && a && <span className="muted block text-xs">{now.length ? `Now: ${now.join(", ")}` : "Not chosen yet"}</span>}
            </span>
          </label>
        </div>
        <MultiPick id="act-students" label="Students" options={model.studentsSets.map((s) => s.name)} value={students} onChange={setStudents} />
        <MultiPick id="act-tags" label="Activity tags" options={model.activityTags.map((t) => t.name)} value={tags} onChange={setTags} />
        <TextField id="act-comments" label="Comments" value={comments} onChange={setComments} multiline />
      </div>
    </EditDialog>
  );
}

// ---- constraints, with a form made from the schema

type Values = Record<string, unknown>;

/** The values a new constraint starts with: FET's dialog's where it sets one, otherwise the reader's default. */
function startValues(t: ConstraintTypeInfo, m: FetModel): Values {
  const vars = { days: m.days.length, hours: m.hours.length, terms: m.terms, days_per_term: m.daysPerTerm, ma: m.mode === "Mornings_Afternoons" };
  const v: Values = {};
  for (const f of t.fields) {
    const start = t.starts[f.name];
    const s = start ? (vars.ma ? start.halves : start.other) : null;
    const num = (x: unknown) => (typeof x === "string" ? (evalLimit(x, vars) ?? 0) : (x as number));
    switch (f.kind) {
      case "Bool":
        v[f.name] = s ?? f.default ?? false;
        break;
      case "Teacher":
        v[f.name] = f.optional ? "" : (m.teachers[0]?.name ?? "");
        break;
      case "Students":
        v[f.name] = f.optional ? "" : (m.studentsSets[0]?.name ?? "");
        break;
      case "Subject":
        v[f.name] = f.optional ? "" : (m.subjects[0]?.name ?? "");
        break;
      case "ActivityTag":
        v[f.name] = f.optional ? "" : (m.activityTags[0]?.name ?? "");
        break;
      case "Room":
        v[f.name] = f.optional ? "" : (m.rooms[0]?.name ?? "");
        break;
      case "Building":
        v[f.name] = f.optional ? "" : (m.buildings[0]?.name ?? "");
        break;
      case "ActivityTags":
      case "Rooms":
      case "RealRooms":
      case "ActivityIds":
      case "ActivityIdSet":
      case "Slots":
      case "SlotSets":
        v[f.name] = [];
        break;
      case "ActivityId":
        v[f.name] = m.activities[0]?.id ?? 0;
        break;
      case "Slot":
        v[f.name] = { day: 0, hour: 0 };
        break;
      case "IntervalEnd":
      case "RealIntervalEnd":
        v[f.name] = s !== null && s !== undefined ? num(s) : f.kind === "IntervalEnd" ? m.hours.length : (m.realHours?.length ?? m.hours.length * 2);
        break;
      default:
        v[f.name] = s !== null && s !== undefined ? num(s) : num(f.default ?? (f.min ?? 0));
    }
  }
  return v;
}

function SlotGrid({ model, value, onChange, label }: { model: FetModel; value: { day: number; hour: number }[]; onChange: (v: { day: number; hour: number }[]) => void; label: string }) {
  const on = new Set(value.map((s) => `${s.day}:${s.hour}`));
  const toggle = (day: number, hour: number) => {
    const k = `${day}:${hour}`;
    const next = on.has(k) ? value.filter((s) => `${s.day}:${s.hour}` !== k) : [...value, { day, hour }];
    // In FET's order: by day, then hour.
    next.sort((a, b) => a.day - b.day || a.hour - b.hour);
    onChange(next);
  };
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label={label}>
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="p-1.5" />
              {model.days.map((d) => (
                <th key={d.name} className="p-1.5 font-semibold">
                  {d.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.hours.map((h, hi) => (
              <tr key={h.name}>
                <th className="muted p-1.5 text-right font-medium whitespace-nowrap">{h.name}</th>
                {model.days.map((d, di) => (
                  <td key={d.name} className="p-0.5 text-center">
                    <button
                      type="button"
                      aria-label={`${d.name} ${h.name}`}
                      aria-pressed={on.has(`${di}:${hi}`)}
                      onClick={() => toggle(di, hi)}
                      className={on.has(`${di}:${hi}`) ? "size-6 rounded bg-accent-600 text-white" : "size-6 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"}
                    >
                      {on.has(`${di}:${hi}`) ? "×" : ""}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}

const LABELS: Record<string, string> = { SlotSets: "Sets of times" };
/** "MaxHoursDaily" as "Max hours daily". */
function fieldLabel(name: string) {
  return (LABELS[name] ??= name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])(?=[a-z])/g, (_, c) => " " + c.toLowerCase()));
}

type Slot = { day: number; hour: number };

/** Sets of times, as FET's table of numbers (getSpinBoxTimesTable): each time is in one set at most; a set lists its times by day and
 * then hour. Choose a set, then click the times that belong to it. */
function SlotSetsGrid({ model, value, onChange, label }: { model: FetModel; value: Slot[][]; onChange: (v: Slot[][]) => void; label: string }) {
  const [current, setCurrent] = useState(0);
  const sets = value.length ? value : [[]];
  const where = new Map<string, number>();
  sets.forEach((set, i) => set.forEach((s) => where.set(`${s.day}:${s.hour}`, i)));
  const toggle = (day: number, hour: number) => {
    const k = `${day}:${hour}`;
    const next = sets.map((set) => set.filter((s) => `${s.day}:${s.hour}` !== k));
    if (where.get(k) !== current) next[current] = [...next[current], { day, hour }];
    for (const set of next) set.sort((a, b) => a.day - b.day || a.hour - b.hour);
    onChange(next);
  };
  const cur = Math.min(current, sets.length - 1);
  return (
    <fieldset>
      <legend className="label">
        {label} <span className="muted font-normal">(choose a set, then click its times)</span>
      </legend>
      <div className="mb-2 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Set to fill">
        {sets.map((set, i) => (
          <button key={i} type="button" role="radio" aria-checked={i === cur} onClick={() => setCurrent(i)} className={i === cur ? "badge bg-accent-600 text-white" : "badge bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"}>
            Set {i + 1} <span className="opacity-80">({set.length})</span>
          </button>
        ))}
        <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => (onChange([...sets, []]), setCurrent(sets.length))}>
          <Plus className="size-3.5" /> New set
        </button>
        {sets.length > 1 && (
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => (onChange(sets.filter((_, i) => i !== cur)), setCurrent(Math.max(0, cur - 1)))}>
            <Minus className="size-3.5" /> Remove set {cur + 1}
          </button>
        )}
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label={label}>
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="p-1.5" />
              {model.days.map((d) => (
                <th key={d.name} className="p-1.5 font-semibold">
                  {d.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.hours.map((h, hi) => (
              <tr key={h.name}>
                <th className="muted p-1.5 text-right font-medium whitespace-nowrap">{h.name}</th>
                {model.days.map((d, di) => {
                  const n = where.get(`${di}:${hi}`);
                  return (
                    <td key={d.name} className="p-0.5 text-center">
                      <button
                        type="button"
                        aria-label={`${d.name} ${h.name}${n === undefined ? "" : `, in set ${n + 1}`}`}
                        aria-pressed={n === cur}
                        onClick={() => toggle(di, hi)}
                        className={n === cur ? "size-6 rounded bg-accent-600 font-semibold text-white" : n !== undefined ? "size-6 rounded bg-slate-300 font-semibold text-slate-800 dark:bg-slate-600 dark:text-slate-100" : "size-6 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"}
                      >
                        {n === undefined ? "" : n + 1}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}

function FieldInput({ f, model, value, set }: { f: ConstraintTypeInfo["fields"][number]; model: FetModel; value: unknown; set: (v: unknown) => void }) {
  const id = `field-${f.name}`;
  const label = fieldLabel(f.name);
  const names = (list: { name: string }[]) => list.map((x) => ({ value: x.name, label: x.name }));
  const hours = (list = model.hours) => list.map((h, i) => ({ value: String(i), label: h.name }));
  const vars = { days: model.days.length, hours: model.hours.length, terms: model.terms, days_per_term: model.daysPerTerm, ma: model.mode === "Mornings_Afternoons" };
  const activityLabel = (id: number) => {
    const a = model.activities.find((x) => x.id === id);
    return a ? `${a.id}: ${a.subject} · ${a.teachers.join(", ")} · ${a.students.join(", ")}` : String(id);
  };
  switch (f.kind) {
    case "Bool":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} /> {label}
        </label>
      );
    case "Teacher":
      return <Pick id={id} label={label} options={names(model.teachers)} value={value as string} onChange={set} none={f.optional ? "Any" : undefined} />;
    case "Students":
      return <Pick id={id} label={label} options={names(model.studentsSets)} value={value as string} onChange={set} none={f.optional ? "Any" : undefined} />;
    case "Subject":
      return <Pick id={id} label={label} options={names(model.subjects)} value={value as string} onChange={set} none={f.optional ? "Any" : undefined} />;
    case "ActivityTag":
      return <Pick id={id} label={label} options={names(model.activityTags)} value={value as string} onChange={set} none={f.optional ? "Any" : undefined} />;
    case "Room":
      return <Pick id={id} label={label} options={names(model.rooms)} value={value as string} onChange={set} none={f.optional ? "Any" : undefined} />;
    case "Building":
      return <Pick id={id} label={label} options={names(model.buildings)} value={value as string} onChange={set} none={f.optional ? "Any" : undefined} />;
    case "ActivityTags":
      return <MultiPick id={id} label={label} options={model.activityTags.map((t) => t.name)} value={value as string[]} onChange={set} />;
    case "Rooms":
    case "RealRooms":
      return <MultiPick id={id} label={label} options={model.rooms.filter((r) => f.kind === "Rooms" || !r.virtual).map((r) => r.name)} value={value as string[]} onChange={set} />;
    case "ActivityId":
      return <Pick id={id} label={label} options={model.activities.map((a) => ({ value: String(a.id), label: activityLabel(a.id) }))} value={String(value)} onChange={(v) => set(Number(v))} />;
    case "ActivityIds":
    case "ActivityIdSet": {
      const labels = model.activities.map((a) => activityLabel(a.id));
      const byLabel = new Map(labels.map((l, i) => [l, model.activities[i].id]));
      return <MultiPick id={id} label={label} options={labels} value={(value as number[]).map(activityLabel)} onChange={(v) => set(v.map((l) => byLabel.get(l)!))} />;
    }
    case "Day":
      return <Pick id={id} label={label} options={model.days.map((d, i) => ({ value: String(i), label: d.name }))} value={String(value)} onChange={(v) => set(Number(v))} />;
    case "Hour":
    case "IntervalStart":
      return <Pick id={id} label={label} options={hours()} value={String(value)} onChange={(v) => set(Number(v))} />;
    case "IntervalEnd":
      return <Pick id={id} label={label} options={[...hours().slice(1), { value: String(model.hours.length), label: "End of day" }]} value={String(value)} onChange={(v) => set(Number(v))} />;
    case "RealIntervalStart":
    case "RealIntervalEnd": {
      const list = model.realHours ?? model.hours;
      const opts = hours(list);
      return <Pick id={id} label={label} options={f.kind === "RealIntervalEnd" ? [...opts.slice(1), { value: String(list.length), label: "End of day" }] : opts} value={String(value)} onChange={(v) => set(Number(v))} />;
    }
    case "Slot": {
      const s = value as { day: number; hour: number };
      return (
        <div className="grid grid-cols-2 gap-3">
          <Pick id={id + "-day"} label={`${label}: day`} options={model.days.map((d, i) => ({ value: String(i), label: d.name }))} value={String(s.day)} onChange={(v) => set({ ...s, day: Number(v) })} />
          <Pick id={id + "-hour"} label={`${label}: hour`} options={hours()} value={String(s.hour)} onChange={(v) => set({ ...s, hour: Number(v) })} />
        </div>
      );
    }
    case "Slots":
      return <SlotGrid model={model} value={value as { day: number; hour: number }[]} onChange={set} label={label} />;
    case "SlotSets":
      return <SlotSetsGrid model={model} value={value as { day: number; hour: number }[][]} onChange={set} label={label} />;
    default: {
      const min = evalLimit(f.min ?? null, vars);
      const max = evalLimit(f.max ?? null, vars);
      return (
        <div>
          <label className="label" htmlFor={id}>
            {label}
          </label>
          <input id={id} className="input" type="number" min={min ?? undefined} max={max ?? undefined} value={value as number} onChange={(e) => set(Number(e.target.value))} />
        </div>
      );
    }
  }
}

/** Add a constraint (choosing its kind first), or change one: a form made from the type's fields in the schema. */
/** One teacher or students set, as FET's dialog takes, or several: the same constraint is then added for each. For several,
 * quick choices: everyone, or the teachers of a subject, or the years, groups or subgroups. */
function ForEach({ f, model, many, setMany, single }: { f: FieldInfo; model: FetModel; many: string[] | null; setMany: (v: string[] | null) => void; single: ReactNode }) {
  const teachers = f.kind === "Teacher";
  const all = teachers ? model.teachers.map((x) => x.name) : model.studentsSets.map((x) => x.name);
  const [subject, setSubject] = useState("");
  const ofSubject = (name: string) => {
    const s = new Set(model.activities.filter((a) => a.subject === name).flatMap((a) => a.teachers));
    return all.filter((x) => s.has(x));
  };
  const level = (l: 0 | 1 | 2) => model.studentsSets.filter((x) => x.level === l).map((x) => x.name);
  const what = teachers ? "teacher" : "students set";
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label={`For one ${what} or several`} className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" name={`foreach-${f.name}`} checked={many === null} onChange={() => setMany(null)} /> One {what}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={`foreach-${f.name}`} checked={many !== null} onChange={() => setMany([])} /> Several {teachers ? "teachers" : "students sets"}, one constraint each
        </label>
      </div>
      {many === null ? (
        single
      ) : (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className="btn-secondary py-1" onClick={() => setMany(all)}>
              All {teachers ? "teachers" : "students sets"}
            </button>
            {teachers ? (
              <label className="flex items-center gap-2">
                <span>Those who teach</span>
                <select
                  className="input w-auto py-1"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    if (e.target.value) setMany(ofSubject(e.target.value));
                  }}
                  aria-label="Choose the teachers of a subject"
                >
                  <option value="">a subject…</option>
                  {model.subjects.map((x) => (
                    <option key={x.name} value={x.name}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              ([[0, "All years"], [1, "All groups"], [2, "All subgroups"]] as const).map(([l, label]) => (
                <button key={l} type="button" className="btn-secondary py-1" onClick={() => setMany(level(l))} disabled={!level(l).length}>
                  {label}
                </button>
              ))
            )}
            <button type="button" className="btn-ghost py-1" onClick={() => setMany([])} disabled={!many.length}>
              Clear
            </button>
          </div>
          <MultiPick id={`foreach-pick-${f.name}`} label={teachers ? "Teachers" : "Students sets"} options={all} value={many} onChange={(v) => setMany(all.filter((x) => v.includes(x)))} />
          <p className="muted text-xs">
            {many.length > 1 ? `${many.length} constraints will be added, the same but for the ${teachers ? "teacher" : "students set"}, as if added one by one in FET. If one can't be added, none are.` : `Each ${what} chosen gets a constraint of its own.`}
          </p>
        </div>
      )}
    </div>
  );
}

/** A constraint to start the form with, for a need (needs.ts). */
export interface Preset {
  type: string;
  values: Values;
  weight?: number;
  need: string;
  how: string;
  care?: string;
}

/** What is still missing from a constraint's form, or null: fields that name something the timetable has none of yet, or that need
 * a choice. FET's dialogs don't open, or refuse, in these cases. */
function missing(t: ConstraintTypeInfo, values: Values): string | null {
  const NAMES: Record<string, string> = { Teacher: "teacher", Students: "students set", Subject: "subject", ActivityTag: "activity tag", Room: "room", Building: "building" };
  for (const f of t.fields) {
    const v = values[f.name];
    if (NAMES[f.kind] && !f.optional && v === "") return `There is no ${NAMES[f.kind]} to choose yet. Add one first`;
    if ((f.kind === "ActivityIds" || f.kind === "ActivityIdSet") && !(v as unknown[]).length) return `Choose the activities (${fieldLabel(f.name)})`;
    if (f.kind === "ActivityTags" && !(v as unknown[]).length) return "Choose the activity tags";
    if (f.kind === "Rooms" && !(v as unknown[]).length) return "Choose the rooms";
  }
  return null;
}

export function ConstraintDialog({ open, onOpenChange, onDone, model, space: asked, at, preset }: { open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void; model: FetModel; space: boolean; at?: number; preset?: Preset }) {
  const schema = useSchema();
  /** The need this answers, chosen here or before: its explanation stays above the form. */
  const [help, setHelp] = useState<Preset | null>(null);
  const [openNeed, setOpenNeed] = useState<string | null>(null);
  const old = at === undefined ? undefined : (asked ? model.spaceConstraints : model.timeConstraints)[at];
  const [type, setType] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [weight, setWeight] = useState(100);
  const [active, setActive] = useState(true);
  const [comments, setComments] = useState("");
  const [values, setValues] = useState<Values>({});
  /** Several teachers or students sets: one constraint for each (the edit addConstraintForEach). Null: one, as in FET. */
  const [many, setMany] = useState<string[] | null>(null);
  const types = useMemo(() => (schema.data ?? []).filter((t) => t.space === asked && t.modes.includes(model.mode) && !t.name.startsWith("Basic")), [schema.data, asked, model.mode]);
  const needs = useMemo(() => needIndex(needsIn(model.mode)), [model.mode]);
  const t = schema.data?.find((x) => x.name === (old?.type ?? type));
  // A need may lead from the time constraints to a space constraint, or back.
  const space = t?.space ?? asked;
  useEffect(() => {
    if (!open) return;
    setQ("");
    setType(old?.type ?? null);
    setWeight(old ? (old.weight === "inf" ? 100 : old.weight) : 100);
    setActive(old?.active ?? true);
    setComments(old?.comments ?? "");
    setValues(old ? { ...old.values } : {});
    setMany(null);
    setHelp(null);
    setOpenNeed(null);
  }, [open, at]);
  const choose = (name: string, p?: Preset) => {
    const x = schema.data!.find((y) => y.name === name)!;
    setType(name);
    setValues({ ...startValues(x, model), ...p?.values });
    setWeight(x.anyWeight ? (p?.weight ?? 100) : 100);
    setMany(null);
    setHelp(p ?? null);
  };
  useEffect(() => {
    if (open && preset && schema.data) choose(preset.type, preset);
  }, [open, preset, !!schema.data]);
  if (!t && preset && !schema.error) return null;
  if (!t) {
    const everyday = q.trim().length > 2 ? findNeeds(needs, q, 4) : [];
    const groups = new Map<string, ConstraintTypeInfo[]>();
    for (const x of types) if ((x.label + " " + x.longLabel).toLowerCase().includes(q.toLowerCase())) groups.set(x.category, [...(groups.get(x.category) ?? []), x]);
    return (
      <Modal open={open} onOpenChange={onOpenChange} title={`Add a ${space ? "space" : "time"} constraint`} description="Choose what kind of rule to add, or say what you need." wide>
        <input className="input mb-4" placeholder="Search, such as max hours daily, or: a free lunch hour" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search kinds of constraint" />
        {schema.isLoading ? (
          <Spinner />
        ) : (
          <div className="space-y-4">
            {everyday.length > 0 && (
              <section aria-label="In everyday words">
                <h3 className="muted mb-1 text-xs font-semibold tracking-wide uppercase">In everyday words</h3>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {everyday.map((n) => (
                    <NeedCard key={n.id} need={n} mode={model.mode} canEdit open={openNeed === n.id} onToggle={() => setOpenNeed(openNeed === n.id ? null : n.id)} onRule={(r, need) => { const p = presetOf(r, need, model); choose(p.type, p); }} onLeave={() => onOpenChange(false)} />
                  ))}
                </ul>
              </section>
            )}
            {!groups.size && (
              <p className="muted text-sm">
                {everyday.length ? "No kind of constraint has these words in its name." : "Nothing found. Try other words, such as gaps, days or room."}
              </p>
            )}
            {[...groups].map(([g, list]) => (
              <section key={g}>
                <h3 className="muted mb-1 text-xs font-semibold tracking-wide uppercase">{g}</h3>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {list.map((x) => (
                    <li key={x.name}>
                      <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => choose(x.name)}>
                        <span className="block">{x.label}</span>
                        {x.longLabel !== x.label && <span className="muted block text-xs">{x.longLabel}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Modal>
    );
  }
  const constraint = { type: t.name, weight, active, comments, values };
  // The first field naming one teacher or one students set, which can be given several when adding.
  const who = at === undefined ? t.fields.find((f) => f.kind === "Teacher" || f.kind === "Students") : undefined;
  const edit = (): Edit | string => {
    const lacks = missing(t, who && many ? { ...values, [who.name]: many[0] ?? "" } : values);
    if (lacks && at === undefined && !(who && many && !many.length)) return lacks;
    if (at !== undefined) return { op: "changeConstraint", space, at, constraint };
    if (who && many) {
      if (!many.length) return `Choose at least one ${who.kind === "Teacher" ? "teacher" : "students set"}`;
      return { op: "addConstraintForEach", space, constraint: { ...constraint, values: { ...values, [who.name]: many[0] } }, field: who.name, names: many };
    }
    return { op: "addConstraint", space, constraint };
  };
  return (
    <EditDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={t.label}
      description={t.longLabel !== t.label ? t.longLabel : undefined}
      edit={edit}
      submit={at !== undefined ? "Save" : many && many.length > 1 ? `Add ${many.length} constraints` : "Add"}
      wide
    >
      {help && (
        <Alert title={help.need}>
          {help.how}
          {help.care ? `\n\nWatch out: ${help.care}` : ""}
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="c-weight">
            Weight (percent)
          </label>
          <input id="c-weight" className="input" type="number" min={0} max={100} step="any" value={weight} disabled={!t.anyWeight} onChange={(e) => setWeight(Number(e.target.value))} />
          {t.anyWeight ? (
            <p className="mt-1 text-xs">
              <HelpLink to="weights">What the weight means</HelpLink>
            </p>
          ) : (
            <p className="muted mt-1 text-xs">FET needs this kind at 100%.</p>
          )}
        </div>
        <label className="mt-7 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active
        </label>
        {t.fields.map((f) =>
          f === who ? (
            <div key={f.name} className="sm:col-span-2">
              <ForEach f={f} model={model} many={many} setMany={setMany} single={<FieldInput f={f} model={model} value={values[f.name]} set={(v) => setValues((x) => ({ ...x, [f.name]: v }))} />} />
            </div>
          ) : (
            <div key={f.name} className={["Slots", "SlotSets", "ActivityIds", "ActivityIdSet"].includes(f.kind) ? "sm:col-span-2" : undefined}>
              <FieldInput f={f} model={model} value={values[f.name]} set={(v) => setValues((x) => ({ ...x, [f.name]: v }))} />
            </div>
          ),
        )}
        <div className="sm:col-span-2">
          <TextField id="c-comments" label="Comments" value={comments} onChange={setComments} multiline />
        </div>
      </div>
      {at === undefined && !preset && (
        <button type="button" className="text-sm text-accent-700 underline dark:text-accent-100" onClick={() => setType(null)}>
          Choose another kind
        </button>
      )}
    </EditDialog>
  );
}
