import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { CheckCircle2, CircleAlert, CircleStop, Clock3, Download, FileText, GitCompareArrows, Hourglass, LayoutGrid, Loader2, Play, Settings2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { DEFAULT_ENGINE, ENGINES, engineName, type EngineId } from "../../../../src/engine/engines";
import { MAX_TIMETABLES, seriesOrder } from "../../../../src/engine/series";
import { LEAST_FOR_MORE } from "../../../../src/engine/choosing-times";
import { api, type Job, type TimetableInfo } from "../../api";
import { useConfig } from "../../App";
import { HelpLink } from "../../components/HelpLink";
import { Alert, Spinner, timeAgo } from "../../components/ui";
import { useTimetableIds } from "../../useTimetable";
import { Clash, CheckNote } from "./Finding";
import { FetOutputDialog, lastOutput, rememberOutput } from "./FetOutput";
import { languageName } from "../../../../src/engine/fetlang";
import type { OutputSettings } from "../../../../src/engine/fetoutput";
import { ChosenTeachers, Difficult, JobActions, Messages, SoftConflicts } from "./JobResult";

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
  const [count, setCount] = useState(1);
  const maxCount = Math.min(MAX_TIMETABLES, config.data?.maxSeries ?? MAX_TIMETABLES);
  const countOk = Number.isInteger(count) && count >= 1 && count <= maxCount;
  const jobs = useQuery({
    queryKey: ["jobs", org, tt],
    queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`),
    refetchInterval: (q) => (q.state.data?.some((j) => j.state === "queued" || j.state === "running") ? 1500 : false),
  });
  // The engine this timetable last used, until another is picked. None while that is still loading, so that a quick click can't start the wrong one.
  const [picked, setPicked] = useState<EngineId | null>(null);
  const offered = ENGINES.filter((e) => config.data?.engines?.includes(e.id) ?? !e.optional);
  const lastUsed = jobs.data?.[0]?.settings.engine;
  const engine = picked ?? (jobs.isPending || config.isPending ? null : offered.some((e) => e.id === lastUsed) ? lastUsed! : DEFAULT_ENGINE);
  // FET's settings for its files: as this timetable last used them, or as last saved in this browser, until changed here.
  const [pickedOutput, setPickedOutput] = useState<OutputSettings | null>(null);
  const output = pickedOutput ?? (jobs.data?.length ? (jobs.data[0].settings.output ?? {}) : lastOutput());
  const [outputOpen, setOutputOpen] = useState(false);
  const outputChanges = Object.keys(output).length;
  const [chooseTeachers, setChooseTeachers] = useState(true);
  const start = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: limit, engine: engine ?? undefined, count, output, chooseTeachers }),
    onSuccess: (r) => {
      setSelected(r.id);
      return qc.invalidateQueries({ queryKey: ["jobs", org, tt] });
    },
  });
  const canEdit = info.role !== "viewer";
  const active = jobs.data?.find((j) => j.state === "queued" || j.state === "running");
  const [selected, setSelected] = useState<string | null>(null);
  const shown = selected ?? jobs.data?.[0]?.id ?? null;
  const shownJob = jobs.data?.find((j) => j.id === shown);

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
            <div className={clsx("grid gap-2", offered.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
              {offered.map((e) => (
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
          <div className="mt-4">
            <span className="label" id="fet-files">
              FET's files
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="muted text-sm">{outputChanges ? `${outputChanges} setting${outputChanges === 1 ? "" : "s"} changed from FET's defaults.` : "FET's default settings for its HTML timetables and other files."}</span>
              <button type="button" className="btn-secondary" onClick={() => setOutputOpen(true)} disabled={!canEdit} aria-describedby="fet-files">
                <Settings2 className="size-4" /> Settings for FET's files
              </button>
            </div>
            <FetOutputDialog
              open={outputOpen}
              onOpenChange={setOutputOpen}
              value={output}
              onSave={(o) => {
                setPickedOutput(o);
                rememberOutput(o);
              }}
            />
          </div>
          <fieldset className="mt-4" disabled={!canEdit}>
            <legend className="label">How many timetables</legend>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="number"
                className="input w-24"
                min={1}
                max={maxCount}
                value={Number.isNaN(count) ? "" : count}
                onChange={(e) => setCount(e.target.valueAsNumber)}
                aria-label="How many timetables"
                aria-describedby="count-help"
                aria-invalid={!countOk}
              />
              <span id="count-help" className="muted text-sm">
                {countOk && count > 1
                  ? `${count} timetables, one after another, each from its own random start, so the longest it can take is ${duration(count * limit * 1000)}. They are listed from the fewest soft conflicts to the most, as FET does when it generates multiple, and you keep the one you like.`
                  : countOk
                    ? "Make more than one to compare them and keep the best."
                    : `Give a whole number from 1 to ${maxCount.toLocaleString()}.`}
              </span>
            </div>
          </fieldset>
          {info.choices.total > 0 && (
            <fieldset className="mt-4" disabled={!canEdit}>
              <legend className="label">Teachers</legend>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={chooseTeachers} onChange={(e) => setChooseTeachers(e.target.checked)} aria-describedby="choose-help" />
                <span>
                  Let the app choose from the possible teachers
                  <span id="choose-help" className="muted block text-xs">
                    {info.choices.without > 0
                      ? `${info.choices.without.toLocaleString()} of the ${info.choices.total.toLocaleString()} activities with several possible teachers ${info.choices.without === 1 ? "has" : "have"} none yet. ${chooseTeachers ? "The app chooses first, and" : "They are placed without a teacher unless you tick this."}`
                      : `${info.choices.total.toLocaleString()} ${info.choices.total === 1 ? "activity has" : "activities have"} several possible teachers.`}
                    {chooseTeachers && (info.choices.without > 0 ? " if they don't fit, it tries others" : " If the ones chosen don't fit, the app tries others")}
                    {chooseTeachers && (limit >= LEAST_FOR_MORE ? ", up to three goes within the time limit." : ", given a time limit of 20 seconds or more.")}
                  </span>
                </span>
              </label>
            </fieldset>
          )}
          <div className="mt-5 flex items-center gap-3">
            <button className="btn-primary" disabled={!canEdit || !engine || start.isPending || !!active || info.summary.activities === 0 || !countOk} onClick={() => start.mutate()}>
              {start.isPending ? <Spinner className="size-4 text-white" /> : <Play className="size-4" />} {count > 1 && countOk ? `Generate ${count} timetables` : "Start generating"}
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
        {shownJob?.settings.series && <SeriesCard jobs={jobs.data!} seriesId={shownJob.settings.series.id} shown={shown!} onPick={setSelected} />}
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
                      {j.settings.series && ` · timetable ${j.settings.series.number} of ${j.settings.series.count}`}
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

/** FET's list of the timetables it generated in a series, from the best to the worst (src/engine/series.ts, seriesOrder). */
function SeriesCard({ jobs, seriesId, shown, onPick }: { jobs: Job[]; seriesId: string; shown: string; onPick: (id: string) => void }) {
  const mine = jobs.filter((j) => j.settings.series?.id === seriesId);
  const count = mine[0]?.settings.series?.count ?? 0;
  const ordered = seriesOrder(mine.map((j) => ({ ...j, number: j.settings.series!.number, placed: j.progress?.placed ?? 0, softTotal: j.softTotal ?? null })));
  const done = mine.filter((j) => j.state !== "queued" && j.state !== "running").length;
  const going = mine.some((j) => j.state === "queued" || j.state === "running");
  const ended = !going && done < count;
  const complete = mine.filter((j) => j.outcome === "solved").length;
  return (
    <div className="card">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
        <h2 className="font-semibold">
          {count} timetables, best first
        </h2>
        <span className="muted text-sm" aria-live="polite">
          {done} of {count} done{complete ? `, ${complete} complete` : ""}
          {ended ? ". The rest weren't made, because one was stopped or failed." : ""}
        </span>
      </div>
      <ol className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {ordered.map((j, i) => (
          <li key={j.id}>
            <button onClick={() => onPick(j.id)} aria-current={j.id === shown ? "true" : undefined} className={clsx("flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50", j.id === shown && "bg-slate-50 dark:bg-slate-800/50")}>
              <span>
                <span className="font-medium" data-series-name>
                  Timetable {j.number}
                </span>
                {i === 0 && j.outcome === "solved" && <span className="ml-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">{going ? "best so far" : "best"}</span>}
                <span className="muted block text-xs">
                  {j.outcome === "solved"
                    ? j.softBroken
                      ? `${j.softBroken} soft constraint${j.softBroken === 1 ? "" : "s"} not fully met, total ${j.softTotal ?? "0"}`
                      : "every soft constraint met"
                    : j.state === "queued"
                      ? "waiting"
                      : j.progress
                        ? `${j.progress.placed.toLocaleString()} of ${j.progress.total.toLocaleString()} activities placed`
                        : ""}
                </span>
              </span>
              <OutcomeBadge job={j} />
            </button>
          </li>
        ))}
        {Array.from({ length: Math.max(0, count - mine.length) }, (_, k) => (
          <li key={`not-yet-${k}`} className="muted px-5 py-2.5 text-sm">
            Timetable {mine.length + k + 1}: {ended ? "not made" : "not started yet"}
          </li>
        ))}
      </ol>
    </div>
  );
}

function JobCard({ id, canEdit }: { id: string; canEdit: boolean }) {
  const config = useConfig();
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
            {j.settings.output && Object.keys(j.settings.output).length > 0 && ` · ${Object.keys(j.settings.output).length} of FET's file settings changed`}
            {typeof j.settings.output?.language === "string" && ` · FET's files in ${languageName(j.settings.output.language)}`}
          </span>
        </div>
        {(running || j.state === "queued") && (
          <button className="btn-secondary" onClick={() => stop.mutate()} disabled={stop.isPending}>
            <CircleStop className="size-4" /> {j.settings.series && j.settings.series.number < j.settings.series.count ? "Stop them all" : "Stop"}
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
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label="Activities placed" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-accent-600 transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
          {p?.go && (
            <p className="mt-2 text-sm">
              The lessons didn't fit with the teachers chosen at first, so others are being tried ({p.go.number} of {p.go.of}).
            </p>
          )}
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
          {["timed out", "interrupted", "impossible", "rejected"].includes(j.outcome ?? "") && (
            <p className="text-sm">
              {j.outcome === "impossible" || j.outcome === "rejected" || j.result?.finding?.outcome === "impossible" ? (
                <HelpLink to="impossible">What to do about an impossible timetable</HelpLink>
              ) : (
                <HelpLink to="stuck">What to do when FET gets stuck</HelpLink>
              )}
            </p>
          )}
          {j.result?.finding && <CheckNote finding={j.result.finding} />}
          <ChosenTeachers job={j} />
          <Difficult job={j} />
          <SoftConflicts job={j} />
          <div className="flex flex-wrap gap-2">
            {!!j.result?.placements?.length && (
              <Link className="btn-primary" to={`../view?job=${j.id}`} relative="path">
                <LayoutGrid className="size-4" /> Open the timetable
              </Link>
            )}
            {!!j.result?.placements?.length && (
              <Link className="btn-secondary" to={`../compare?b=${j.id}`} relative="path">
                <GitCompareArrows className="size-4" /> Compare with another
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
          {j.result?.trimmed && (
            <p className="muted text-sm">
              {j.result.trimmedForSpace ??
                `Only some of FET's files were kept for this one, to save space: all of them are kept for the best ${config.data?.seriesKeepFiles ?? 5} of its series. Its timetable can still be opened and kept, and generating it again with the same seeds gives back every file.`}
            </p>
          )}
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
