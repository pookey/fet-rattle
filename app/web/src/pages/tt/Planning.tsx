// FET's activity planning (src/edit/planning.ts): a table of students sets by subjects, each cell the hours of their activities and
// who teaches them, and a table of teachers with their target, subjects and students. Choosing a cell, a students set, a subject
// or a teacher opens what can be done there, as FET's actions: see and edit the activities, add one, give them a new teacher,
// swap their teachers or students with another's, or delete them, with FET's questions about related activities.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Pencil, Plus, Settings2, Trash2, UserX } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { describeActivity } from "../../../../src/edit/activityfilter";
import { type PlanAction, type PlanAsk, plan, planStudents, pseudo, qualifiedFor, selected, type Shown, shownRows, type Where } from "../../../../src/edit/planning";
import { api, type FetModel } from "../../api";
import { Alert, Modal, Spinner } from "../../components/ui";
import { ActivityDialog, EditDialog, Pick, useCanEdit } from "../../edit";
import { useModel, useTimetableIds } from "../../useTimetable";

interface Options {
  shown: Shown;
  years: boolean;
  groups: boolean;
  subgroups: boolean;
  teachers: boolean;
  tags: boolean;
  duplicates: boolean;
  hideEmpty: boolean;
  hideFullTeachers: boolean;
  swapAxes: boolean;
}
/** FET's starting choices (ActivityPlanningForm's constructor). */
const START: Options = { shown: "active", years: true, groups: true, subgroups: false, teachers: true, tags: false, duplicates: false, hideEmpty: false, hideFullTeachers: false, swapAxes: false };
const KEY = "planning-options";
const BOXES: [keyof Options, string][] = [
  ["years", "Years"],
  ["groups", "Groups"],
  ["subgroups", "Subgroups"],
  ["teachers", "Teachers in cells"],
  ["tags", "Activity tags"],
  ["duplicates", "Sets listed twice"],
  ["hideEmpty", "Hide empty rows and columns"],
  ["hideFullTeachers", "Hide teachers at their target"],
  ["swapAxes", "Subjects as rows"],
];

const whereText = (w: Where) => (w.teacher !== undefined ? w.teacher : [w.students, w.subject].filter((x) => x !== undefined).join(" · "));

export function PlanningPage() {
  const model = useModel();
  const can = useCanEdit();
  const [o, setO] = useState<Options>(() => {
    try {
      return { ...START, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      return START;
    }
  });
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(o)), [o]);
  const [open, setOpen] = useState<Where | null>(null);
  const [extra, setExtra] = useState<"pseudo" | "deleteAll" | "options" | null>(null);
  const m = model.data?.model;
  const p = useMemo(() => (m ? plan(m, { shown: o.shown, teachers: o.teachers, tags: o.tags }) : null), [m, o.shown, o.teachers, o.tags]);
  if (!m || !p) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  }
  const show = shownRows(p, o);
  const rows = p.students.map((s, i) => ({ s, i })).filter((x) => show.students[x.i]);
  const cols = p.subjects.map((s, j) => ({ s, j })).filter((x) => show.subjects[x.j]);
  const teachers = p.teachers.filter((_, i) => show.teachers[i]);
  const hours = (a: number, b: number) => (a === b ? String(a) : `${a} (${b})`);
  const cell = (i: number, j: number, s: string, subject: string) => {
    const lines = p.cells[i][j];
    return (
      <td key={`${i}-${j}`} className="p-0 align-top">
        <button type="button" className="block h-full min-h-10 w-full min-w-24 px-2 py-1.5 text-left text-xs hover:bg-accent-50 focus-visible:bg-accent-50 dark:hover:bg-accent-500/10 dark:focus-visible:bg-accent-500/10" onClick={() => setOpen({ students: s, subject })} aria-label={`${s}, ${subject}${lines ? `: ${lines.map((l) => `${l.hours} ${l.key.trim()}`.trim()).join("; ")}` : ": none"}`} title={lines ? "Hours a week, and who teaches them" : undefined}>
          {lines?.map((l, k) => (
            <span key={k} className="block whitespace-nowrap">
              <span className="font-semibold tabular-nums">{l.hours}</span> <span className="text-slate-600 dark:text-slate-300">{l.key.trim()}</span>
            </span>
          ))}
        </button>
      </td>
    );
  };
  const head = (w: Where, name: string, sub: string, indent = 0) => (
    <button type="button" className="w-full px-2 py-1.5 text-left whitespace-nowrap hover:text-accent-700 dark:hover:text-accent-100" style={{ paddingLeft: `${0.5 + indent}rem` }} onClick={() => setOpen(w)}>
      <span className="block font-medium">{name}</span>
      <span className="block text-xs font-normal tabular-nums text-slate-600 dark:text-slate-300">{sub} h</span>
    </button>
  );
  return (
    <div className="space-y-4">
      <p className="muted max-w-3xl text-sm">
        Plan the activities as in FET's activity planning: each cell shows the hours a week a class has in a subject, and who teaches them. Choose a cell, a class, a subject or a teacher to see its
        activities, add one, give them a new teacher, swap teachers or students with another, or delete them. A number in brackets counts an hour once for each teacher (or class).
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={o.shown} onChange={(e) => setO({ ...o, shown: e.target.value as Shown })} aria-label="Which activities">
          <option value="active">Active activities</option>
          <option value="inactive">Inactive activities</option>
          <option value="all">All activities</option>
        </select>
        <button type="button" className="btn-secondary" onClick={() => setExtra("options")}>
          <Settings2 className="size-4" /> Show and hide
        </button>
        <button type="button" className="btn-secondary" onClick={() => setExtra("pseudo")}>
          <UserX className="size-4" /> Without teachers or students
        </button>
        {can && (
          <button type="button" className="btn-secondary" disabled={!m.activities.length} onClick={() => setExtra("deleteAll")}>
            <Trash2 className="size-4" /> Delete all activities
          </button>
        )}
      </div>
      {!o.subgroups && rows.every(({ s }) => s.hours === 0) && p.students.some((s) => s.level === 2 && s.hours > 0) && (
        <Alert tone="info" title="The activities are of subgroups">
          The years and groups shown have no activities of their own.{" "}
          <button type="button" className="font-medium underline" onClick={() => setO({ ...o, subgroups: true })}>
            Show the subgroups
          </button>
        </Alert>
      )}
      <div className="card overflow-hidden">
        <div className="max-h-[65vh] overflow-auto" tabIndex={0} role="region" aria-label="Students sets by subjects">
          {!p.students.length || !p.subjects.length ? (
            <p className="muted px-4 py-10 text-center text-sm">Add students and subjects first.</p>
          ) : (
            <table className="text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900">
                <tr>
                  <th className="sticky left-0 z-20 bg-slate-50 px-2 py-1.5 text-left text-xs font-medium text-slate-600 dark:bg-slate-900 dark:text-slate-300">{o.swapAxes ? "Subject \\ Students" : "Students \\ Subject"}</th>
                  {o.swapAxes
                    ? rows.map(({ s }, k) => (
                        <th key={k} className="border-l border-slate-200 align-bottom dark:border-slate-800">
                          {head({ students: s.name }, s.name, hours(s.hours, s.hours2))}
                        </th>
                      ))
                    : cols.map(({ s }) => (
                        <th key={s.name} className="border-l border-slate-200 align-bottom dark:border-slate-800">
                          {head({ subject: s.name }, s.name, hours(s.hours, s.hours4))}
                        </th>
                      ))}
                </tr>
              </thead>
              <tbody>
                {o.swapAxes
                  ? cols.map(({ s: subj, j }) => (
                      <tr key={subj.name} className="border-t border-slate-200 odd:bg-white even:bg-slate-50/60 dark:border-slate-800 dark:odd:bg-slate-950 dark:even:bg-slate-900/40">
                        <th className="sticky left-0 bg-inherit text-left">{head({ subject: subj.name }, subj.name, hours(subj.hours, subj.hours4))}</th>
                        {rows.map(({ s, i }) => cell(i, j, s.name, subj.name))}
                      </tr>
                    ))
                  : rows.map(({ s, i }) => (
                      <tr key={i} className="border-t border-slate-200 odd:bg-white even:bg-slate-50/60 dark:border-slate-800 dark:odd:bg-slate-950 dark:even:bg-slate-900/40">
                        <th className="sticky left-0 bg-inherit text-left">{head({ students: s.name }, s.name, hours(s.hours, s.hours2), s.level)}</th>
                        {cols.map(({ s: subj, j }) => cell(i, j, s.name, subj.name))}
                      </tr>
                    ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <div className="card overflow-hidden">
        <div className="max-h-[40vh] overflow-auto" tabIndex={0} role="region" aria-label="Teachers">
          {!teachers.length ? (
            <p className="muted px-4 py-6 text-center text-sm">{p.teachers.length ? "Every teacher is at their target." : "No teachers yet."}</p>
          ) : (
            <table className="text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900">
                <tr>
                  <th className="sticky left-0 z-20 bg-slate-50 px-2 py-1.5 text-left text-xs font-medium text-slate-600 dark:bg-slate-900 dark:text-slate-300">Teacher</th>
                  {teachers.map((t) => {
                    const d = t.hours - t.target;
                    return (
                      <th key={t.name} className="border-l border-slate-200 align-bottom dark:border-slate-800">
                        <button type="button" className="w-full px-2 py-1.5 text-left hover:text-accent-700 dark:hover:text-accent-100" onClick={() => setOpen({ teacher: t.name })}>
                          <span className="block font-medium">{t.name}</span>
                          <span className={clsx("block text-xs font-normal", !t.target ? "text-slate-600 dark:text-slate-300" : d === 0 ? "text-emerald-700 dark:text-emerald-300" : "text-amber-800 dark:text-amber-200")}>
                            {hours(t.hours, t.hours2)} h{t.target ? (d === 0 ? ", at target" : d < 0 ? `, ${-d} short` : `, ${d} over`) : ""}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {(["Target", "Subjects", "Students"] as const).map((row) => (
                  <tr key={row} className="border-t border-slate-200 dark:border-slate-800">
                    <th className="sticky left-0 bg-white px-2 py-1.5 text-left text-xs font-medium dark:bg-slate-950">{row}</th>
                    {teachers.map((t) => (
                      <td key={t.name} className="border-l border-slate-200 px-2 py-1.5 align-top text-xs dark:border-slate-800">
                        {row === "Target"
                          ? t.target || <span className="muted">none</span>
                          : (row === "Subjects" ? t.subjects : t.students).map((l, k) => (
                              <span key={k} className="block whitespace-nowrap">
                                <span className="font-semibold tabular-nums">{l.hours}</span> {l.key.trim()}
                              </span>
                            ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {open && <WhereDialog where={open} model={m} shown={o.shown} onClose={() => setOpen(null)} />}
      <Modal open={extra === "options"} onOpenChange={(x) => !x && setExtra(null)} title="Show and hide">
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">Show and hide</legend>
          {BOXES.map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={o[k] as boolean} onChange={(e) => setO({ ...o, [k]: e.target.checked })} /> {label}
            </label>
          ))}
        </fieldset>
        <div className="flex justify-end pt-4">
          <button type="button" className="btn-secondary" onClick={() => setO(START)}>
            Back to FET's choices
          </button>
        </div>
      </Modal>
      <PseudoDialog open={extra === "pseudo"} onClose={() => setExtra(null)} model={m} shown={o.shown} />
      <EditDialog open={extra === "deleteAll"} onOpenChange={(x) => !x && setExtra(null)} title="Delete all activities?" description={`This removes all ${m.activities.length.toLocaleString()} activities and the constraints that name them, as FET's "Delete all". You can undo it from the history.`} edit={() => ({ op: "planning", plan: { action: "deleteAll" } })} submit="Delete all" danger>
        <span />
      </EditDialog>
    </div>
  );
}

/** FET's "Pseudo activities": those without teachers and students, without teachers, and without students. */
function PseudoDialog({ open, onClose, model, shown }: { open: boolean; onClose: () => void; model: FetModel; shown: Shown }) {
  const p = useMemo(() => pseudo(model, shown), [model, shown]);
  const part = (title: string, none: string, list: typeof p.neither) => (
    <section>
      <h3 className="text-sm font-semibold">{list.length ? title : none}</h3>
      {list.length > 0 && (
        <ul className="mt-1 font-mono text-xs whitespace-pre">
          {list.map((a) => (
            <li key={a.id}>{describeActivity(a)}</li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <Modal open={open} onOpenChange={(x) => !x && onClose()} title="Activities without teachers or students" wide>
      <div className="max-h-[60vh] space-y-4 overflow-auto">
        {part("Without teachers and without students", "There are no activities without teachers and without students.", p.neither)}
        {part("Without teachers", "There are no activities without teachers.", p.noTeachers)}
        {part("Without students", "There are no activities without students.", p.noStudents)}
      </div>
    </Modal>
  );
}

type Act = "delete" | "changeTeacher" | "swapTeachers" | "swapStudents" | "swapTeacher" | "target";

/** A cell, a students set, a subject or a teacher: its activities, and what can be done to them. */
function WhereDialog({ where, model, shown, onClose }: { where: Where; model: FetModel; shown: Shown; onClose: () => void }) {
  const can = useCanEdit();
  const [edit, setEdit] = useState<number | "add" | null>(null);
  const [act, setAct] = useState<Act | null>(null);
  const acts = selected(model, shown, where);
  const isCell = where.students !== undefined && where.subject !== undefined;
  const kind = where.teacher !== undefined ? "teacher" : isCell ? "cell" : where.students !== undefined ? "students" : "subject";
  const actions: [Act, string][] = [
    ["changeTeacher", "Give them a new teacher"],
    ...(kind === "teacher" ? ([["swapTeacher", "Swap with another teacher"], ["target", "Change the target hours"]] as [Act, string][]) : [["swapTeachers", "Swap teachers with…"] as [Act, string]]),
    ...(kind === "cell" || kind === "students" ? ([["swapStudents", "Swap students with…"]] as [Act, string][]) : []),
    ["delete", "Delete them"],
  ];
  return (
    <>
      <Modal open={edit === null && act === null} onOpenChange={(x) => !x && onClose()} title={whereText(where)} description={`${acts.length.toLocaleString()} ${shown === "all" ? "" : `${shown} `}${acts.length === 1 ? "activity" : "activities"}${kind === "students" ? " naming this students set" : ""}`} wide>
        <div className="space-y-4">
          {acts.length > 0 && (
            <ul className="max-h-56 divide-y divide-slate-200 overflow-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700" aria-label="Activities">
              {acts.slice(0, 300).map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                  <span className={clsx("font-mono text-xs whitespace-pre", !a.active && "muted")}>{describeActivity(a)}</span>
                  {can && (
                    <button type="button" className="btn-ghost p-1.5" onClick={() => setEdit(a.id)} aria-label={`Edit activity ${a.id}`} title={`Edit activity ${a.id}`}>
                      <Pencil className="size-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {can && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={() => setEdit("add")}>
                <Plus className="size-4" /> Add an activity
              </button>
              {actions.map(([a, label]) => (
                <button key={a} type="button" className={a === "delete" ? "btn-danger" : "btn-secondary"} disabled={a !== "target" && a !== "swapTeachers" && a !== "swapStudents" && !acts.length} onClick={() => setAct(a)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>
      {edit !== null && (
        <ActivityDialog
          open
          onOpenChange={(x) => !x && setEdit(null)}
          model={model}
          id={edit === "add" ? undefined : edit}
          preset={edit === "add" ? { teacher: where.teacher, students: where.students, subject: where.subject } : undefined}
        />
      )}
      {act === "target" && <TargetDialog teacher={where.teacher!} model={model} onClose={() => setAct(null)} />}
      {act !== null && act !== "target" && <ActionDialog action={act} where={where} kind={kind} model={model} shown={shown} onClose={() => setAct(null)} />}
    </>
  );
}

/** The teacher's target number of hours, as FET's planning dialog asks it (0 to the hours of the week). */
function TargetDialog({ teacher, model, onClose }: { teacher: string; model: FetModel; onClose: () => void }) {
  const t = model.teachers.find((x) => x.name === teacher);
  const [v, setV] = useState(String(t?.target ?? 0));
  const most = model.days.length * model.hours.length;
  return (
    <EditDialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={`Target hours of ${teacher}`}
      edit={() => {
        const n = Number(v);
        return Number.isInteger(n) && n >= 0 && n <= most ? { op: "teacherTarget", name: teacher, target: n } : `Give a whole number from 0 to ${most}`;
      }}
    >
      <div>
        <label className="label" htmlFor="target">
          Please enter the target number of hours (0 for none)
        </label>
        <input id="target" className="input w-32" type="number" min={0} max={most} value={v} onChange={(e) => setV(e.target.value)} autoFocus />
      </div>
    </EditDialog>
  );
}

const TITLES: Record<Exclude<Act, "target">, string> = {
  delete: "Delete activities",
  changeTeacher: "Give activities a new teacher",
  swapTeachers: "Swap teachers",
  swapStudents: "Swap students",
  swapTeacher: "Swap teachers",
};

/** One of FET's actions, with what FET would ask before it, worked out by the server as the choices change. */
function ActionDialog({ action, where, kind, model, shown, onClose }: { action: Exclude<Act, "target">; where: Where; kind: string; model: FetModel; shown: Shown; onClose: () => void }) {
  const { org, tt } = useTimetableIds();
  const sets = useMemo(() => [...new Set(planStudents(model).map((s) => s.name))], [model]);
  const qualified = where.subject !== undefined && kind !== "students" ? qualifiedFor(model, where.subject) : [];
  const teacherChoices = qualified.length ? qualified : model.teachers.map((t) => t.name);
  const [teacher, setTeacher] = useState(teacherChoices[0] ?? "");
  const [otherStudents, setOtherStudents] = useState(sets.find((s) => s !== where.students) ?? sets[0] ?? "");
  const [otherSubject, setOtherSubject] = useState(model.subjects.find((s) => s.name !== where.subject)?.name ?? model.subjects[0]?.name ?? "");
  const [otherTeacher, setOtherTeacher] = useState(model.teachers.find((t) => t.name !== where.teacher)?.name ?? "");
  const [related, setRelated] = useState({ teachers: false, students: false, subjects: false });
  const [clearEmpty, setClearEmpty] = useState(false);
  const other: Where = kind === "cell" ? { students: otherStudents, subject: otherSubject } : kind === "students" ? { students: otherStudents } : { subject: otherSubject };
  const plan: PlanAction =
    action === "delete"
      ? { action, shown, where, related }
      : action === "changeTeacher"
        ? { action, shown, where, teacher, related }
        : action === "swapTeacher"
          ? { action, shown, teacher: where.teacher!, other: otherTeacher, related }
          : { action, shown, a: where, b: other, clearEmpty };
  const key = JSON.stringify(plan);
  const preview = useQuery({
    queryKey: ["preview", org, tt, key],
    queryFn: () => api.post<{ takes: { activities: number; timeConstraints: number; spaceConstraints: number; planning: PlanAsk } | null }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit: { op: "planning", plan } }),
    gcTime: 0,
    placeholderData: (p) => p,
  });
  const t = preview.data?.takes;
  const ask = t?.planning;
  const verb = action === "delete" ? "deleted" : "changed";
  const box = (k: keyof typeof related, text: string) =>
    ask?.ask[k] ? (
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={related[k]} onChange={(e) => setRelated({ ...related, [k]: e.target.checked })} />
        <span>{text}</span>
      </label>
    ) : null;
  return (
    <EditDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`${TITLES[action]}: ${whereText(where)}`}
      submit={action === "delete" ? "Delete" : action.startsWith("swap") ? "Swap" : "Change"}
      danger={action === "delete"}
      wide
      edit={() => {
        if (preview.isFetching) return "Wait a moment: what this does is being worked out";
        return { op: "planning", plan };
      }}
    >
      <div className="space-y-4">
        {action === "changeTeacher" && (
          <Pick id="plan-teacher" label={qualified.length ? "New teacher (those qualified for the subject)" : "New teacher"} options={teacherChoices.map((n) => ({ value: n, label: n }))} value={teacher} onChange={setTeacher} />
        )}
        {action === "changeTeacher" && where.subject !== undefined && kind !== "students" && !qualified.length && (
          <p className="muted text-xs">No teacher is qualified for this subject, so every teacher is offered. You can set teachers' qualified subjects on the Teachers page.</p>
        )}
        {action === "swapTeacher" && <Pick id="plan-other-teacher" label="Swap with" options={model.teachers.filter((x) => x.name !== where.teacher).map((x) => ({ value: x.name, label: x.name }))} value={otherTeacher} onChange={setOtherTeacher} />}
        {(action === "swapTeachers" || action === "swapStudents") && (
          <div className="grid gap-4 sm:grid-cols-2">
            {(kind === "cell" || kind === "students") && <Pick id="plan-other-students" label="With the students set" options={sets.map((n) => ({ value: n, label: n }))} value={otherStudents} onChange={setOtherStudents} />}
            {(kind === "cell" || kind === "subject") && <Pick id="plan-other-subject" label="With the subject" options={model.subjects.map((s) => ({ value: s.name, label: s.name }))} value={otherSubject} onChange={setOtherSubject} />}
          </div>
        )}
        {(action === "swapTeachers" || action === "swapStudents") && kind !== "cell" && (
          <p className="muted text-xs">FET swaps {kind === "students" ? "two students sets subject by subject" : "two subjects students set by students set"}, so each pair of cells is swapped on its own.</p>
        )}
        {!ask ? (
          <Spinner />
        ) : (
          <div className="space-y-3" aria-live="polite">
            {(action === "delete" || action === "changeTeacher" || action === "swapTeacher") && (
              <p className="text-sm">
                {ask.count.toLocaleString()} {ask.count === 1 ? "activity" : "activities"} selected.
                {ask.extra > 0 && (action === "delete" ? ` Because some split activities were changed part by part, ${ask.extra} more of their parts are deleted with them.` : ` ${ask.extra} other parts of the same split activities are not changed.`)}
              </p>
            )}
            {box("students", action === "delete" ? "Also delete activities that belong to other students sets too" : "Also change activities that belong to other students sets too")}
            {box("subjects", "Also delete activities whose split activity has parts of other subjects")}
            {box("teachers", action === "delete" ? "Also delete activities that other teachers teach too" : "Also change activities that other teachers teach too")}
            {action === "swapTeachers" && ask.empty && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={clearEmpty} onChange={(e) => setClearEmpty(e.target.checked)} />
                <span>A cell has no activities, so swapping takes the teachers away from the other's activities. Take them away</span>
              </label>
            )}
            {ask.warnings.length > 0 && (
              <Alert tone="warning" title="FET won't swap these">
                <ul className="list-disc pl-4">
                  {[...new Set(ask.warnings)].map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {t && (t.activities > 0 || t.timeConstraints > 0 || t.spaceConstraints > 0) && (
              <p className="text-sm">
                This {verb === "deleted" ? "deletes" : "removes"} {t.activities.toLocaleString()} {t.activities === 1 ? "activity" : "activities"}
                {t.timeConstraints + t.spaceConstraints > 0 && ` and ${t.timeConstraints + t.spaceConstraints} constraints that name them`}.
              </p>
            )}
          </div>
        )}
      </div>
    </EditDialog>
  );
}
