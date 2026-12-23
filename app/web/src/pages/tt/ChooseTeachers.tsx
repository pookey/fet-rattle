// Lessons with several possible teachers, one of whom the app chooses (src/edit/teacherchoice.ts): which lessons, who could take
// them, and sharing them out, with everyone's hours shown before anything is saved. FET has no such thing.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Shuffle, UserRoundCog } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { qualifiedFor } from "../../../../src/edit/planning";
import { choices, type Choice, type Shared } from "../../../../src/edit/teacherchoice";
import { api, type FetModel } from "../../api";
import { Alert, EmptyState, Spinner } from "../../components/ui";
import { EditDialog, MultiPick, Pick, useCanEdit, type Edit } from "../../edit";
import { useModel, useTimetableIds } from "../../useTimetable";

const lessonCount = (c: Choice) => c.lessons.filter((a) => a.active).length;
const what = (c: Choice) => `${c.lessons[0].subject}, ${c.lessons[0].students.join(", ") || "no students"}`;
const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function ChooseTeachersPage() {
  const model = useModel();
  const can = useCanEdit();
  const [open, setOpen] = useState<"options" | "share" | null>(null);
  const m = model.data?.model;
  const list = useMemo(() => (m ? choices(m) : []), [m]);
  if (!m) return <Spinner />;
  const without = list.filter((c) => !c.byHand && c.teacher === null && c.hours > 0).length;
  return (
    <div className="space-y-6">
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-semibold">Let the app choose the teachers</h2>
            <p className="muted mt-1 text-sm">
              When any of several teachers could take a lesson, list them all and the app picks one. It goes by when each teacher is free, their target hours and an even share. When you generate and the lessons don't fit, it tries other teachers from your lists.
            </p>
          </div>
          {can && (
            <div className="flex flex-wrap gap-2">
              <button className={list.length ? "btn-secondary" : "btn-primary"} onClick={() => setOpen("options")}>
                <UserRoundCog className="size-4" /> List possible teachers
              </button>
              {list.length > 0 && (
                <button className="btn-primary" onClick={() => setOpen("share")}>
                  <Shuffle className="size-4" /> Share out the lessons
                </button>
              )}
            </div>
          )}
        </div>
        {without > 0 && (
          <p className="mt-3 text-sm" data-without={without}>
            <span className="font-medium">{without === 1 ? "1 has no teacher yet." : `${without.toLocaleString()} have no teacher yet.`}</span> Share them out to see who gets what, or just{" "}
            <Link className="text-accent-700 underline dark:text-accent-100" to="../generate" relative="path">
              generate
            </Link>{" "}
            and the app chooses then.
          </p>
        )}
      </div>
      <div className="card">
        {!list.length ? (
          <EmptyState icon={<UserRoundCog className="size-6" />} title="No lessons to choose teachers for yet">
            For example, pick Art, and the two teachers who could take it. Every class's Art lesson is then shared between them.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Lessons with several possible teachers">
            <table className="w-full text-sm">
              <caption className="px-4 py-3 text-left font-semibold">
                Lessons with several possible teachers <span className="muted font-normal">({list.length.toLocaleString()})</span>
              </caption>
              <thead className="border-y border-slate-200 text-left text-xs dark:border-slate-800">
                <tr>
                  {["Subject", "Students", "Lessons a week", "Possible teachers", "Teacher now"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {list.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2 font-medium">{c.lessons[0].subject}</td>
                    <td className="px-4 py-2">{c.lessons[0].students.join(", ")}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {lessonCount(c)} ({plural(c.hours, "hour")})
                    </td>
                    <td className="px-4 py-2">{c.options.join(", ")}</td>
                    <td className="px-4 py-2">
                      {c.byHand ? (
                        <>
                          {[...new Set(c.lessons.flatMap((a) => a.teachers))].join(", ")} <span className="muted block text-xs">not on the list, so the app leaves it alone</span>
                        </>
                      ) : (
                        (c.teacher ?? <span className="muted">not chosen yet</span>)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {open === "options" && <OptionsDialog model={m} onClose={() => setOpen(null)} />}
      {open === "share" && <ShareDialog model={m} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The same list of possible teachers for several lessons of a subject at once. */
function OptionsDialog({ model, onClose }: { model: FetModel; onClose: () => void }) {
  const subjects = useMemo(() => {
    const used = new Set(model.activities.map((a) => a.subject));
    return model.subjects.filter((s) => used.has(s.name)).map((s) => s.name);
  }, [model]);
  const [subject, setSubject] = useState("");
  const [teachers, setTeachers] = useState<string[]>([]);
  const [off, setOff] = useState<Set<number>>(new Set());
  const lessons = useMemo(() => {
    const seen = new Set<number>();
    return model.activities.filter((a) => {
      const k = a.groupId || -a.id;
      if (a.subject !== subject || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [model, subject]);
  const listed = useMemo(() => new Set(choices(model).map((c) => c.id)), [model]);
  const pick = (s: string) => {
    setSubject(s);
    // To start with: the teachers whose subjects (Teachers, "Subjects and hours") say they can, and those who teach it now. A
    // lesson with two teachers or more needs them all, so it starts unticked.
    const acts = model.activities.filter((a) => a.subject === s);
    const now = new Set([...qualifiedFor(model, s), ...acts.filter((a) => a.teachers.length === 1).flatMap((a) => a.teachers)]);
    for (const c of choices(model)) if (c.lessons[0].subject === s) c.options.forEach((t) => now.add(t));
    setTeachers(model.teachers.map((t) => t.name).filter((t) => now.has(t)));
    setOff(new Set(acts.filter((a) => a.teachers.length > 1).map((a) => a.id)));
  };
  const ids = lessons.filter((a) => !off.has(a.id)).map((a) => a.id);
  const [clear, setClear] = useState(false);
  return (
    <EditDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="List possible teachers"
      description="Pick a subject, everyone who could take it, and which classes' lessons the app may share between them."
      submit={clear ? "Take the lists away" : "Save"}
      edit={() => {
        if (!subject) return "Choose a subject";
        if (!ids.length) return "Tick at least one lesson";
        if (clear) return { op: "teacherOptions", ids, options: [] };
        if (teachers.length < 2) return "Choose at least two possible teachers";
        return { op: "teacherOptions", ids, options: teachers };
      }}
    >
      <Pick id="opt-subject" label="Subject" options={subjects.map((s) => ({ value: s, label: s }))} value={subject} onChange={pick} none="Choose a subject" />
      {subject && (
        <>
          {!clear && <MultiPick id="opt-teachers" label="Who could take it" options={model.teachers.map((t) => t.name)} value={teachers} onChange={setTeachers} />}
          <fieldset>
            <legend className="label">
              Lessons <span className="muted font-normal">({ids.length} of {lessons.length} ticked)</span>
            </legend>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 p-1 dark:border-slate-700">
              {lessons.map((a) => (
                <label key={a.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    type="checkbox"
                    checked={!off.has(a.id)}
                    onChange={(e) => {
                      const next = new Set(off);
                      if (e.target.checked) next.delete(a.id);
                      else next.add(a.id);
                      setOff(next);
                    }}
                  />
                  <span>
                    {a.students.join(", ") || "No students"} <span className="muted">· {plural(a.totalDuration, "hour")} · {a.teachers.join(", ") || "no teacher"}{a.teachers.length > 1 ? " together" : ""}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="muted text-xs">A lesson keeps its teacher until the lessons are shared out, unless they aren't on the list. All the lessons a class has in one activity go to the same teacher.</p>
          {lessons.some((a) => listed.has(a.id)) && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Take the lists away from these lessons instead, keeping the teachers they have
            </label>
          )}
        </>
      )}
    </EditDialog>
  );
}

/** Who gets which lesson, worked out by the server and shown before it is saved, with any teacher changed by hand. */
function ShareDialog({ model, onClose }: { model: FetModel; onClose: () => void }) {
  const { org, tt } = useTimetableIds();
  const list = useMemo(() => new Map(choices(model).map((c) => [c.id, c])), [model]);
  const some = [...list.values()].some((c) => !c.byHand && c.hours > 0 && c.teacher === null);
  const all = [...list.values()].every((c) => c.byHand || c.hours === 0 || c.teacher === null);
  const [again, setAgain] = useState(!some);
  const [seed, setSeed] = useState(1);
  /** Teachers changed by hand, on top of the sharing out shown. */
  const [mine, setMine] = useState<{ id: number; teacher: string | null }[] | null>(null);
  const edit: Edit = mine ? { op: "shareTeachers", given: mine } : { op: "shareTeachers", plan: { again, seed } };
  const q = useQuery({
    queryKey: ["preview", org, tt, JSON.stringify(edit)],
    queryFn: () => api.post<{ takes: { shared: Shared | { refused: string } } }>(`/orgs/${org}/timetables/${tt}/edits/preview`, { edit }),
    gcTime: 0,
    placeholderData: (old) => old,
  });
  const r = q.data?.takes.shared;
  const s = r && !("refused" in r) ? r : null;
  const fresh = !q.isFetching && !q.isPlaceholderData;
  useEffect(() => setMine(null), [again, seed]);
  const changed = s?.given.filter((g) => g.teacher !== g.was).length ?? 0;
  const given = mine ?? s?.given.map(({ id, teacher }) => ({ id, teacher })) ?? [];
  return (
    <EditDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title="Share out the lessons"
      description="Nothing changes until you save. You can give any lesson to someone else on its list."
      submit="Save these teachers"
      edit={() => {
        if (r && "refused" in r) return r.refused;
        if (!s || !fresh) return "Wait a moment: the lessons are being shared out";
        if (!s.given.length) return "There is nothing to share out";
        return { op: "shareTeachers", given: s.given.map(({ id, teacher }) => ({ id, teacher })) };
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        {some && !all && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> Also choose again for lessons that have a teacher
          </label>
        )}
        <button type="button" className="btn-secondary" onClick={() => setSeed(seed + 1)}>
          <Shuffle className="size-4" /> Try another way
        </button>
        {q.isFetching && <Spinner className="size-4" />}
      </div>
      {q.error && <Alert tone="error">{(q.error as Error).message}</Alert>}
      {s && (
        <div className={clsx("space-y-4", !fresh && "opacity-60")}>
          <div aria-live="polite">
            {s.problems.length ? (
              <Alert tone="warning" title="Look at these first">
                <ul className="list-disc pl-5">
                  {s.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Alert>
            ) : (
              <Alert tone="success" title="Everyone's lessons fit in the times they are free">
                {changed === 0 ? "Nothing would change." : `${plural(changed, "activity", "activities")} would get a new teacher.`} FET still has to find each lesson a time.
              </Alert>
            )}
          </div>
          <section aria-labelledby="share-hours">
            <h3 id="share-hours" className="label">
              Hours a week
            </h3>
            <div className="max-h-52 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-labelledby="share-hours">
              <table className="w-full text-sm">
                <thead className="text-left text-xs">
                  <tr>
                    {["Teacher", "Now", "Then", "Target"].map((h) => (
                      <th key={h} scope="col" className="px-3 py-1.5 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {s.loads.map((l) => (
                    <tr key={l.teacher}>
                      <th scope="row" className="px-3 py-1.5 text-left font-medium">
                        {l.teacher}
                      </th>
                      <td className="px-3 py-1.5 tabular-nums">{l.before}</td>
                      <td className="px-3 py-1.5 font-medium tabular-nums">
                        {l.after}
                        {l.target > 0 && l.after > l.target && <span className="ml-2 text-xs font-medium text-amber-800 dark:text-amber-200">{l.after - l.target} over</span>}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums">{l.target || <span className="muted">none set</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section aria-labelledby="share-who">
            <h3 id="share-who" className="label">
              Who takes what
            </h3>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              {s.given.map((g) => {
                const c = list.get(g.id);
                if (!c) return null;
                return (
                  <li key={g.id} className="grid items-center gap-2 text-sm sm:grid-cols-[1fr_14rem]">
                    <span>
                      {what(c)} <span className="muted">· {plural(c.hours, "hour")}</span>
                      {g.was && g.was !== g.teacher && <span className="muted block text-xs">was {g.was}</span>}
                    </span>
                    <select className="input py-1" aria-label={`Teacher of ${what(c)}`} value={given.find((x) => x.id === g.id)?.teacher ?? ""} onChange={(e) => setMine(given.map((x) => (x.id === g.id ? { ...x, teacher: e.target.value || null } : x)))}>
                      <option value="">No teacher yet</option>
                      {c.options.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </section>
          <p className="muted text-xs">The app never goes over a target if it can avoid it. Set targets under Teachers, "Subjects and hours".</p>
        </div>
      )}
    </EditDialog>
  );
}
