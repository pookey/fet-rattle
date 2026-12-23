// Comparing two generated timetables (src/edit/movedlessons.ts): which lessons moved, changed room, or gained or lost their
// place, for everyone or for one teacher or students set, so that the people whose lessons moved can be told.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { changedBy, lessonsOf, movedLessons, type Change, type MovedLesson, type Place } from "../../../../src/edit/movedlessons";
import { api, type Job } from "../../api";
import { Alert, Spinner, timeAgo } from "../../components/ui";
import { activityLine, useJobModel, useTimetableIds } from "../../useTimetable";

/** Generations that have a timetable to compare, complete or the best one found before a stop. */
const HAS_TIMETABLE = new Set(["solved", "timed out", "interrupted"]);

const CHANGES: { change: Change; label: string; one: string; tone: string }[] = [
  { change: "moved", label: "moved", one: "Moved", tone: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100" },
  { change: "room", label: "changed room only", one: "Room", tone: "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100" },
  { change: "placed", label: "now placed", one: "Placed", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-100" },
  { change: "teacher", label: "changed teacher only", one: "Teacher", tone: "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-100" },
  { change: "unplaced", label: "no longer placed", one: "No place", tone: "bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-100" },
  { change: "added", label: "new lessons", one: "New", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-100" },
  { change: "removed", label: "lessons removed", one: "Removed", tone: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100" },
];
const BY_CHANGE = new Map(CHANGES.map((c) => [c.change, c]));

function jobLabel(j: Job, n: number) {
  const what = j.outcome === "solved" ? "complete" : "best found before it stopped";
  return `Generation ${n}, ${timeAgo(j.createdAt)} · revision ${j.revision} · ${what}`;
}

function where(p: Place | null) {
  if (!p) return <span className="muted">no place</span>;
  return (
    <span>
      {p.day} {p.hour}
      {p.room && <span className="muted"> · {p.room}</span>}
    </span>
  );
}

export function ComparePage() {
  const { org, tt } = useTimetableIds();
  const [params, setParams] = useSearchParams();
  const jobs = useQuery({ queryKey: ["jobs", org, tt], queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`) });
  const candidates = (jobs.data ?? []).filter((j) => j.outcome && HAS_TIMETABLE.has(j.outcome));
  // Numbered from the oldest, as people speak of them: the first generation, the second...
  const number = new Map([...candidates].reverse().map((j, i) => [j.id, i + 1]));
  const later = params.get("b") ?? candidates[0]?.id;
  const earlier = params.get("a") ?? candidates.find((j) => j.id !== later)?.id;
  const set = (k: "a" | "b", v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    if (k === "a" && !next.get("b") && later) next.set("b", later);
    if (k === "b" && !next.get("a") && earlier) next.set("a", earlier);
    setParams(next, { replace: true });
  };
  const jobA = useQuery({ queryKey: ["job", org, earlier], queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${earlier}`), enabled: !!earlier, staleTime: Infinity });
  const jobB = useQuery({ queryKey: ["job", org, later], queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${later}`), enabled: !!later, staleTime: Infinity });
  const modelA = useJobModel(jobA.data);
  const modelB = useJobModel(jobB.data);
  const lessons = useMemo(() => {
    if (!jobA.data?.result || !jobB.data?.result || !modelA.data || !modelB.data) return null;
    return movedLessons({ model: modelA.data.model, placements: jobA.data.result.placements }, { model: modelB.data.model, placements: jobB.data.result.placements });
  }, [jobA.data, jobB.data, modelA.data, modelB.data]);
  const [who, setWho] = useState("");

  if (jobs.isLoading) return <Spinner />;
  if (candidates.length < 2)
    return (
      <div className="card max-w-2xl p-6">
        <h2 className="font-semibold">Compare two timetables</h2>
        <p className="muted mt-2 text-sm">
          Generate at least two timetables to see which lessons moved between them. {candidates.length === 1 ? "There is one so far." : "There are none yet."}
        </p>
        <Link className="btn-primary mt-4" to="../generate" relative="path">
          Generate
        </Link>
      </div>
    );

  const model = modelB.data?.model;
  const teachers = lessons ? changedBy(lessons, "teachers") : [];
  const students = lessons ? changedBy(lessons, "students") : [];
  const filter = who.startsWith("t:") ? { teacher: who.slice(2) } : who.startsWith("s:") ? { students: who.slice(2) } : null;
  const shown: MovedLesson[] = lessons && model ? lessonsOf(lessons, model, filter) : [];
  const counts = CHANGES.map((c) => ({ ...c, n: shown.filter((l) => l.change === c.change).length })).filter((c) => c.n > 0);
  const same = jobA.data && jobB.data && earlier === later;

  return (
    <div className="space-y-6">
      <div className="card p-5">
        <h2 className="font-semibold">Compare two timetables</h2>
        <p className="muted mt-1 text-sm">See which lessons are no longer where they were, so you can tell the teachers and classes concerned.</p>
        <div className="mt-4 grid items-end gap-3 md:grid-cols-[1fr_auto_1fr]">
          <label className="block text-sm">
            <span className="label">Earlier timetable</span>
            <select className="input w-full" value={earlier ?? ""} onChange={(e) => set("a", e.target.value)}>
              {candidates.map((j) => (
                <option key={j.id} value={j.id}>
                  {jobLabel(j, number.get(j.id)!)}
                </option>
              ))}
            </select>
          </label>
          <ArrowRight className="mx-auto mb-2.5 hidden size-5 text-slate-400 md:block" aria-hidden />
          <label className="block text-sm">
            <span className="label">Later timetable</span>
            <select className="input w-full" value={later ?? ""} onChange={(e) => set("b", e.target.value)}>
              {candidates.map((j) => (
                <option key={j.id} value={j.id}>
                  {jobLabel(j, number.get(j.id)!)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {jobA.data && jobB.data && jobA.data.revision !== jobB.data.revision && (
          <p className="muted mt-3 text-sm">
            They were made from different revisions of the data (revision {jobA.data.revision} and {jobB.data.revision}), so some lessons may have been added or removed in between.
          </p>
        )}
      </div>

      {same && <Alert tone="warning">That is the same timetable twice. Choose two different ones.</Alert>}
      {(jobA.error || jobB.error) && <Alert tone="error">{((jobA.error || jobB.error) as Error).message}</Alert>}
      {!lessons && !jobA.error && !jobB.error && <Spinner />}

      {lessons && model && !same && (
        <div className="card">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="font-semibold" aria-live="polite">
                {shown.length === 0 ? "No lessons changed" : `${shown.length.toLocaleString()} ${shown.length === 1 ? "lesson" : "lessons"} changed`}
                {filter && ` for ${"teacher" in filter ? filter.teacher : filter.students}`}
              </h3>
              {counts.length > 0 && (
                <p className="mt-1 flex flex-wrap gap-1.5 text-xs" data-counts>
                  {counts.map((c) => (
                    <span key={c.change} className={clsx("badge", c.tone)}>
                      {c.n} {c.label}
                    </span>
                  ))}
                </p>
              )}
            </div>
            <label className="text-sm">
              <span className="label">Whose lessons</span>
              <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">Everyone</option>
                {teachers.length > 0 && (
                  <optgroup label="Teachers">
                    {teachers.map((t) => (
                      <option key={t.name} value={`t:${t.name}`}>
                        {t.name} ({t.count})
                      </option>
                    ))}
                  </optgroup>
                )}
                {students.length > 0 && (
                  <optgroup label="Students">
                    {students.map((s) => (
                      <option key={s.name} value={`s:${s.name}`}>
                        {s.name} ({s.count})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          </div>
          {shown.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Lessons that changed between the two timetables</caption>
                <thead className="text-left text-xs text-slate-600 dark:text-slate-300">
                  <tr className="border-b border-slate-200 dark:border-slate-800">
                    <th scope="col" className="px-5 py-2 font-medium">
                      Lesson
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Was
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Now
                    </th>
                    <th scope="col" className="px-5 py-2 font-medium">
                      Change
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {shown.slice(0, 500).map((l) => {
                    const c = BY_CHANGE.get(l.change)!;
                    return (
                      <tr key={`${l.change}-${l.activityId}`}>
                        <td className="px-5 py-2">
                          <span className="badge mr-2 bg-slate-100 font-mono text-slate-700 dark:bg-slate-800 dark:text-slate-200">{l.activityId}</span>
                          {activityLine(l.activity)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{where(l.before)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{where(l.after)}</td>
                        <td className="px-5 py-2">
                          <span className={clsx("badge", c.tone)}>{c.one}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {shown.length > 500 && <p className="muted px-5 py-3 text-xs">The first 500 of {shown.length.toLocaleString()}. Choose a teacher or students set to see theirs.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
