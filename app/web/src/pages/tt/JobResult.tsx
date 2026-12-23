// What a finished generation found: the activities FET couldn't place and why, its messages, the soft constraints not fully
// met, and what to do next (keep the timetable, try again with the same seeds).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, Repeat, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, type Activity, type Job } from "../../api";
import { Alert, Spinner } from "../../components/ui";
import { activityLine, useJobModel, useTimetableIds } from "../../useTimetable";

export function ActivityItem({ a, id, note }: { a: Activity | undefined; id: number; note?: string }) {
  return (
    <li className="flex items-start gap-3 py-2">
      <span className="badge shrink-0 bg-slate-100 font-mono text-slate-700 dark:bg-slate-800 dark:text-slate-200">{id}</span>
      <span className="min-w-0">
        <span className="block">{a ? activityLine(a) : "An activity that is no longer in the data"}</span>
        {note && <span className="muted block text-xs">{note}</span>}
      </span>
    </li>
  );
}

/** The activities FET names in logs/difficult_activities.txt. On a time-out it names one it "might cause problems" (the next
 * one in its initial order after the most it placed), then the chain of placed activities that led to the dead end, the last
 * ones most likely the difficult ones (src/cl/fetcl.cpp). The chain is shown last first, so the likely culprits come first. */
export function Difficult({ job }: { job: Job }) {
  const model = useJobModel(job);
  const d = job.result?.difficult;
  const acts = useMemo(() => new Map((model.data?.model.activities ?? []).map((a) => [a.id, a])), [model.data]);
  const unplaced = (job.result?.placements ?? []).filter((p) => p.day === null).map((p) => p.activityId);
  if (!d && !unplaced.length) return null;
  if (model.isLoading) return <Spinner />;
  const chain = [...(d?.chain ?? [])].reverse();
  return (
    <section className="rounded-lg border border-slate-200 dark:border-slate-800" aria-labelledby={`difficult-${job.id}`}>
      <h3 id={`difficult-${job.id}`} className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold dark:border-slate-800">
        Where FET got stuck
      </h3>
      <div className="space-y-4 px-4 py-3 text-sm">
        {d?.suspect != null && (
          <div>
            <p className="muted text-xs">The activity FET could not place next, which might be the problem. Look at its constraints first:</p>
            <ul>
              <ActivityItem id={d.suspect} a={acts.get(d.suspect)} />
            </ul>
          </div>
        )}
        {chain.length > 0 && (
          <details open={d?.suspect == null}>
            <summary className="cursor-pointer font-medium">
              {job.outcome === "impossible" ? "The activity FET found impossible to place" : `The ${chain.length} activities that led to the dead end`}
            </summary>
            <p className="muted mt-1 text-xs">The last placed first: those are most likely the difficult ones.</p>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {chain.slice(0, 50).map((id, i) => (
                <ActivityItem key={`${id}-${i}`} id={id} a={acts.get(id)} />
              ))}
            </ul>
            {chain.length > 50 && <p className="muted text-xs">And {chain.length - 50} more, in FET's log files below.</p>}
          </details>
        )}
        {unplaced.length > 0 && (
          <details>
            <summary className="cursor-pointer font-medium">
              {unplaced.length.toLocaleString()} {unplaced.length === 1 ? "activity has" : "activities have"} no place in the best timetable found
            </summary>
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800" tabIndex={0} aria-label="Activities with no place">
              {unplaced.map((id) => (
                <ActivityItem key={id} id={id} a={acts.get(id)} />
              ))}
            </ul>
          </details>
        )}
        <p className="muted text-xs">
          Change these activities or their constraints in{" "}
          <Link className="text-accent-700 underline dark:text-accent-100" to="../data/activities" relative="path">
            Activities
          </Link>{" "}
          and{" "}
          <Link className="text-accent-700 underline dark:text-accent-100" to="../data/time-constraints" relative="path">
            Time constraints
          </Link>
          , then generate again.
        </p>
      </div>
    </section>
  );
}

/** FET's own messages: errors.txt says why it refused the data; warnings.txt what it noticed but went on with. */
export function Messages({ job }: { job: Job }) {
  const errors = job.result?.errors ?? [];
  const warnings = job.result?.warnings ?? [];
  if (!errors.length && !warnings.length) return null;
  return (
    <div className="space-y-2">
      {errors.map((m, i) => (
        <Alert key={`e${i}`} tone="error" title={i === 0 ? "What FET found wrong with the data" : undefined}>
          {m}
        </Alert>
      ))}
      {warnings.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {warnings.length} {warnings.length === 1 ? "warning" : "warnings"} from FET
          </summary>
          <div className="mt-2 space-y-2">
            {warnings.map((m, i) => (
              <Alert key={`w${i}`} tone="warning">
                {m}
              </Alert>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

/** FET's *_soft_conflicts.txt: each soft constraint not fully met, worst first. */
export function SoftConflicts({ job }: { job: Job }) {
  const sc = job.result?.softConflicts;
  const [q, setQ] = useState("");
  if (!sc || !sc.list.length) return null;
  const shown = sc.list.filter((l) => l.toLowerCase().includes(q.toLowerCase()));
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">
        {sc.broken.toLocaleString()} soft {sc.broken === 1 ? "constraint" : "constraints"} not fully met
      </summary>
      <div className="relative mt-2">
        <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" />
        <input className="input pl-8" placeholder="Find a teacher, students set, activity…" aria-label="Find in the soft conflicts" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 px-3 dark:divide-slate-800 dark:border-slate-800" tabIndex={0} aria-label="Soft conflicts">
        {shown.slice(0, 300).map((l, i) => (
          <li key={i} className="py-1.5 text-xs">
            {l}
          </li>
        ))}
      </ul>
      {shown.length > 300 && <p className="muted mt-1 text-xs">The first 300 of {shown.length}; the whole list is in FET's files below.</p>}
    </details>
  );
}

/** Keep the timetable (as a new revision, from FET's *_data_and_timetable.fet), or run again with the same seeds. */
export function JobActions({ job, canEdit }: { job: Job; canEdit: boolean }) {
  const { org, tt } = useTimetableIds();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const keep = useMutation({
    mutationFn: () => api.post<{ revision: number }>(`/orgs/${org}/jobs/${job.id}/keep`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
      navigate(`/o/${org}/t/${tt}/view?job=file`);
    },
  });
  const again = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: job.settings.timeLimitSeconds, engine: job.settings.engine, seeds: job.seeds, output: job.settings.output }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["jobs", org, tt] }),
  });
  if (!canEdit) return null;
  const hasTimetable = !!job.result?.folder;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {hasTimetable && (
          <button className="btn-secondary" onClick={() => keep.mutate()} disabled={keep.isPending} title="Saves the data with every activity locked where this timetable placed it, as a new revision">
            {keep.isPending ? <Spinner className="size-4" /> : <Archive className="size-4" />} Keep this timetable
          </button>
        )}
        {job.seeds && job.outcome !== "rejected" && (
          <button className="btn-secondary" onClick={() => again.mutate()} disabled={again.isPending}>
            {again.isPending ? <Spinner className="size-4" /> : <Repeat className="size-4" />} Generate again with the same seeds
          </button>
        )}
      </div>
      {hasTimetable && <p className="muted text-xs">Keeping it saves a new revision with every activity locked in its place, as FET's own "data and timetable" file does.</p>}
      {(keep.error || again.error) && <Alert tone="error">{((keep.error || again.error) as Error).message}</Alert>}
    </div>
  );
}

/** The teachers the app chose for this timetable (src/engine/choosing.ts). Keeping the timetable keeps them. */
export function ChosenTeachers({ job }: { job: Job }) {
  const model = useJobModel(job);
  const chosen = job.result?.teachers;
  const acts = useMemo(() => new Map((model.data?.model.activities ?? []).map((a) => [a.id, a])), [model.data]);
  if (!chosen?.length) return null;
  const none = chosen.filter((t) => t.teacher === null).length;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">
        Teachers chosen for {chosen.length.toLocaleString()} {chosen.length === 1 ? "activity" : "activities"}
        {(job.result?.goes ?? 1) > 1 && <span className="muted font-normal"> (after {job.result!.goes} goes)</span>}
        {none > 0 && <span className="font-normal text-amber-800 dark:text-amber-200">, {none} without a teacher: nobody on the list has room</span>}
      </summary>
      <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 px-3 dark:divide-slate-800 dark:border-slate-800" tabIndex={0} aria-label="Teachers chosen">
        {chosen.map((t) => {
          const a = acts.get(t.id);
          return (
            <li key={t.id} className="flex justify-between gap-3 py-1.5">
              <span>{a ? [a.subject, a.students.join(", ")].filter(Boolean).join(" · ") : `Activity ${t.id}`}</span>
              <span className="font-medium">{t.teacher ?? "no teacher"}</span>
            </li>
          );
        })}
      </ul>
      <p className="muted mt-1 text-xs">They belong to this timetable. Keep the timetable to put them in the data.</p>
    </details>
  );
}
