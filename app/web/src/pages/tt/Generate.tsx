import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { CheckCircle2, CircleAlert, CircleStop, Clock3, Download, FileText, Hourglass, LayoutGrid, Loader2, Play, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { DEFAULT_ENGINE, ENGINES, engineName, type EngineId } from "../../../../src/engine/engines";
import { api, type Job, type TimetableInfo } from "../../api";
import { useConfig } from "../../App";
import { Alert, Spinner, timeAgo } from "../../components/ui";
import { useTimetableIds } from "../../useTimetable";
import { Clash, CheckNote } from "./Finding";
import { Difficult, JobActions, Messages, SoftConflicts } from "./JobResult";

const LIMITS = [
  { s: 30, label: "30 seconds" },
  { s: 120, label: "2 minutes" },
  { s: 600, label: "10 minutes" },
  { s: 1800, label: "30 minutes" },
];

export function OutcomeBadge({ job }: { job: Pick<Job, "state" | "outcome"> }) {
  const map: Record<string, [string, string, typeof CheckCircle2]> = {
    queued: ["Waiting", "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200", Hourglass],
    running: ["Generating", "bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-100", Loader2],
    solved: ["Complete", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100", CheckCircle2],
    "timed out": ["Time ran out", "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100", Clock3],
    impossible: ["Impossible", "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100", XCircle],
    interrupted: ["Stopped", "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200", CircleStop],
    rejected: ["Refused", "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100", CircleAlert],
    error: ["Failed", "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100", CircleAlert],
    lost: ["Interrupted", "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100", CircleStop],
    failed: ["Failed", "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100", CircleAlert],
  };
  const key = job.state === "queued" || job.state === "running" ? job.state : (job.outcome ?? job.state);
  const [label, cls, Icon] = map[key] ?? map.error;
  return (
    <span className={clsx("badge", cls)}>
      <Icon className={clsx("size-3.5", key === "running" && "animate-spin")} /> {label}
    </span>
  );
}

function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

export function GeneratePage({ info }: { info: TimetableInfo }) {
  const { org, tt } = useTimetableIds();
  const qc = useQueryClient();
  const config = useConfig();
  const [limit, setLimit] = useState(120);
  const jobs = useQuery({
    queryKey: ["jobs", org, tt],
    queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`),
    refetchInterval: (q) => (q.state.data?.some((j) => j.state === "queued" || j.state === "running") ? 1500 : false),
  });
  // The engine this timetable last used, until another is picked. None while that is still loading, so that a quick click can't start the wrong one.
  const [picked, setPicked] = useState<EngineId | null>(null);
  const engine = picked ?? (jobs.isPending ? null : (jobs.data?.[0]?.settings.engine ?? DEFAULT_ENGINE));
  const start = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: limit, engine: engine ?? undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["jobs", org, tt] }),
  });
  const canEdit = info.role !== "viewer";
  const active = jobs.data?.find((j) => j.state === "queued" || j.state === "running");
  const [selected, setSelected] = useState<string | null>(null);
  const shown = selected ?? jobs.data?.[0]?.id ?? null;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        <div className="card p-5">
          <h2 className="font-semibold">Generate a timetable</h2>
          <p className="muted mt-1 text-sm">
            {info.summary.activities > 0
              ? `FET places all ${info.summary.activities.toLocaleString()} activities so that every rule holds, trying for the longest time you allow. Hard timetables need longer.`
              : "There is nothing to place yet. Add the activities first: each subject with its teachers and students, and how many lessons a week."}
          </p>
          {info.summary.activities === 0 && (
            <Link className="btn-secondary mt-3" to="../data/activities">
              Add activities
            </Link>
          )}
          <fieldset className="mt-4" disabled={!canEdit}>
            <legend className="label">Time limit</legend>
            <div className="flex flex-wrap gap-2">
              {LIMITS.filter((l) => l.s <= (config.data?.maxTimeLimitSeconds ?? 3600)).map((l) => (
                <button key={l.s} type="button" onClick={() => setLimit(l.s)} className={clsx("btn border", limit === l.s ? "border-accent-500 bg-accent-50 text-accent-700 dark:bg-accent-500/15 dark:text-accent-100" : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900")} aria-pressed={limit === l.s}>
                  {l.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="mt-4" disabled={!canEdit}>
            <legend className="label">Engine</legend>
            <div className="grid gap-2 lg:grid-cols-3">
              {ENGINES.map((e) => (
                <label
                  key={e.id}
                  className={clsx(
                    "flex items-start gap-2.5 rounded-lg border p-3 text-sm has-focus-visible:ring-2 has-focus-visible:ring-accent-500",
                    canEdit && "cursor-pointer",
                    engine === e.id ? "border-accent-500 bg-accent-50 dark:bg-accent-500/15" : "border-slate-200 dark:border-slate-700",
                  )}
                >
                  <input type="radio" name="engine" value={e.id} checked={engine === e.id} onChange={() => setPicked(e.id)} aria-describedby={`engine-${e.id}`} className="mt-0.5 shrink-0 accent-accent-600" />
                  <span>
                    <span className="font-medium">
                      {e.name}
                      {e.id === DEFAULT_ENGINE && " (recommended)"}
                    </span>
                    <span id={`engine-${e.id}`} className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">
                      {e.about}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-5 flex items-center gap-3">
            <button className="btn-primary" disabled={!canEdit || !engine || start.isPending || !!active || info.summary.activities === 0} onClick={() => start.mutate()}>
              {start.isPending ? <Spinner className="size-4 text-white" /> : <Play className="size-4" />} Start generating
            </button>
            {active && <span className="muted text-sm">A generation is already running.</span>}
            {!canEdit && <span className="muted text-sm">Viewers can't start a generation.</span>}
          </div>
          {start.error && (
            <div className="mt-4">
              <Alert tone="error">{(start.error as Error).message}</Alert>
            </div>
          )}
        </div>
        {shown && <JobCard id={shown} canEdit={canEdit} />}
      </div>
      <div className="card h-fit">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">History</div>
        {!jobs.data?.length ? (
          <p className="muted px-4 py-6 text-sm">Nothing generated yet.</p>
        ) : (
          <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {jobs.data.map((j) => (
              <li key={j.id}>
                <button onClick={() => setSelected(j.id)} className={clsx("flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50", shown === j.id && "bg-slate-50 dark:bg-slate-800/50")}>
                  <span>
                    <span className="block">{timeAgo(j.createdAt)}</span>
                    <span className="muted text-xs">
                      revision {j.revision} · limit {duration(j.settings.timeLimitSeconds * 1000)}
                      {engineName(j.settings.engine) && ` · ${engineName(j.settings.engine)}`}
                    </span>
                  </span>
                  <OutcomeBadge job={j} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function JobCard({ id, canEdit }: { id: string; canEdit: boolean }) {
  const { org, tt } = useTimetableIds();
  const qc = useQueryClient();
  const job = useQuery({
    queryKey: ["job", org, id],
    queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${id}`),
    refetchInterval: (q) => (q.state.data && (q.state.data.state === "queued" || q.state.data.state === "running") ? 1000 : false),
  });
  const files = useQuery({
    queryKey: ["job-files", org, id],
    queryFn: () => api.get<{ path: string; size: number }[]>(`/orgs/${org}/jobs/${id}/files`),
    enabled: !!job.data && job.data.state !== "queued" && job.data.state !== "running",
  });
  const stop = useMutation({ mutationFn: () => api.post(`/orgs/${org}/jobs/${id}/stop`), onSuccess: () => qc.invalidateQueries({ queryKey: ["job", org, id] }) });
  const [, tick] = useState(0);
  const j = job.data;
  useEffect(() => {
    if (j?.state === "running" || j?.state === "queued") {
      const t = setInterval(() => tick((x) => x + 1), 1000);
      return () => clearInterval(t);
    }
    qc.invalidateQueries({ queryKey: ["jobs", org, tt] });
  }, [j?.state, org, tt, qc]);
  if (!j) return <div className="card grid place-items-center p-10">{job.isLoading ? <Spinner /> : null}</div>;
  const p = j.progress;
  const pct = p && p.total ? Math.round((100 * p.placed) / p.total) : 0;
  const running = j.state === "running";
  const elapsed = j.startedAt ? (j.finishedAt ? new Date(j.finishedAt).getTime() : Date.now()) - new Date(j.startedAt).getTime() : 0;
  const ORDER = ["teachers", "years", "rooms"];
  // FET's pages of the timetable kept (NAME/, or NAME-highest/ after a stop; NAME-current/ is left in the file list).
  const folder = j.result?.folder;
  const pages = folder ? ORDER.flatMap((k) => (files.data ?? []).filter((f) => f.path.startsWith(folder + "/") && f.path.endsWith(`_${k}_days_horizontal.html`))) : [];
  const placed = j.result?.placements?.filter((x) => x.day !== null).length ?? p?.placed ?? 0;
  return (
    <div className="card p-5" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <OutcomeBadge job={j} />
          <span className="muted text-sm">
            {j.state === "queued" ? `Waiting for the engine${j.queuePosition ? ` (number ${j.queuePosition} in the queue)` : ""}` : `${duration(elapsed)} of at most ${duration(j.settings.timeLimitSeconds * 1000)}`}
            {engineName(j.settings.engine) && ` · ${engineName(j.settings.engine)}`}
          </span>
        </div>
        {(running || j.state === "queued") && (
          <button className="btn-secondary" onClick={() => stop.mutate()} disabled={stop.isPending}>
            <CircleStop className="size-4" /> Stop
          </button>
        )}
      </div>
      {(running || j.state === "queued") && !!j.settings.restarts && (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          The app restarted while this was generating, so it started again from the beginning{j.settings.restarts > 1 ? ` (${j.settings.restarts} times)` : ""}.
        </p>
      )}
      {(running || j.state === "queued") && (
        <div className="mt-5">
          <div className="flex justify-between text-sm">
            <span>Activities placed</span>
            <span className="tabular-nums">
              {p ? `${p.placed.toLocaleString()} of ${p.total.toLocaleString()}` : "…"}
            </span>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-accent-600 transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
          <p className="muted mt-2 text-xs">FET goes back and forth as it searches, so this number can fall as well as rise. Stopping keeps the best timetable found so far.</p>
          {p?.finding && <Clash job={j} finding={p.finding} running />}
          {p?.proved && <p className="mt-3 text-sm">This timetable looks impossible. Working out which rules clash…</p>}
        </div>
      )}
      {!running && j.state !== "queued" && (
        <div className="mt-4 space-y-4">
          {j.outcome === "solved" && (
            <Alert tone="success" title="Every activity has its place">
              {j.result?.softConflicts ? `${j.result.softConflicts.broken} soft constraints are not fully met (total ${j.result.softConflicts.total}).` : null}
            </Alert>
          )}
          {j.result?.finding && <Clash job={j} finding={j.result.finding} />}
          {(j.outcome === "timed out" || j.outcome === "interrupted") && (
            <Alert tone="warning" title={`${placed.toLocaleString()} of ${p?.total.toLocaleString() ?? "?"} activities were placed`}>
              {j.result?.finding?.outcome === "impossible"
                ? "The best timetable found so far is kept. A longer time limit won't help until the rules above are changed."
                : `${j.error ?? "The best timetable found so far is kept."} Try a longer time limit, or look at the constraints of the activities FET couldn't place.`}
            </Alert>
          )}
          {j.outcome === "impossible" && <Alert tone="error" title="FET found that this timetable is impossible">The activity it couldn't place is below. Its constraints, or those of the activities placed before it, can't all hold at once.</Alert>}
          {j.state === "failed" && !j.result?.errors?.length && (
            <Alert tone={j.outcome === "lost" ? "warning" : "error"} title={j.outcome === "lost" ? "The generation was interrupted" : j.outcome === "rejected" ? "The engine refused this timetable" : "The generation failed"}>
              {j.error}
            </Alert>
          )}
          {j.state === "failed" && !!j.result?.errors?.length && <p className="text-sm font-medium">FET refused to start, because the data can't work as it is:</p>}
          <Messages job={j} />
          {j.result?.finding && <CheckNote finding={j.result.finding} />}
          <Difficult job={j} />
          <SoftConflicts job={j} />
          <div className="flex flex-wrap gap-2">
            {!!j.result?.placements?.length && (
              <Link className="btn-primary" to={`../view?job=${j.id}`} relative="path">
                <LayoutGrid className="size-4" /> Open the timetable
              </Link>
            )}
            {pages.map((f) => (
              <a key={f.path} className="btn-secondary" href={`/api/v1/orgs/${org}/jobs/${j.id}/files/${f.path.split("/").map(encodeURIComponent).join("/")}`} target="_blank" rel="noreferrer">
                <FileText className="size-4" /> FET's {f.path.match(/_(teachers|years|rooms)_days_horizontal/)?.[1]} page
              </a>
            ))}
            {!!files.data?.length && (
              <a className="btn-secondary" href={`/api/v1/orgs/${org}/jobs/${j.id}/zip`}>
                <Download className="size-4" /> All FET's files (.zip)
              </a>
            )}
          </div>
          <JobActions job={j} canEdit={canEdit} />
          {!!files.data?.length && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">All {files.data.length} files FET wrote</summary>
              <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-slate-200 p-2 font-mono text-xs dark:border-slate-800">
                {files.data.map((f) => (
                  <li key={f.path} className="flex justify-between gap-4 py-0.5">
                    <a className="truncate text-accent-700 hover:underline dark:text-accent-100" href={`/api/v1/orgs/${org}/jobs/${j.id}/files/${f.path.split("/").map(encodeURIComponent).join("/")}?download`}>
                      {f.path}
                    </a>
                    <span className="muted shrink-0">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {j.log && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">The engine's log</summary>
              <pre tabIndex={0} aria-label="FET's log" className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">{j.log}</pre>
            </details>
          )}
          {j.seeds && j.outcome !== "rejected" && <p className="muted text-xs">Random seeds: {j.seeds.join(", ")}. Starting again with the same seeds and limit gives the same timetable.</p>}
        </div>
      )}
    </div>
  );
}
