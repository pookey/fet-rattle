// Find a time to meet: choose teachers, and see when none of them teaches or is unavailable (src/edit/meeting.ts), on a generated
// timetable or the one in the file. The teachers, the length and the timetable are in the address, so the page can be shared.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { CalendarX2, Check, Copy, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { bestTimes, meetingTimes, rulesFor, teachersOf, timeName, withoutTime, type MeetingTime, type Person } from "../../../../src/edit/meeting";
import { api, type FetModel, type Job } from "../../api";
import { Alert, EmptyState, plural, Spinner } from "../../components/ui";
import { activityLine, useModel, useModelAt, useTimetableIds } from "../../useTimetable";
import { locksOf, placementsOfFile, withMoves } from "./Grid";

const HAS_TIMETABLE = new Set(["solved", "timed out", "interrupted"]);
const MAX_LENGTH = 6;
/** How many of the best times to list; the week shows them all. */
const LISTED = 6;

function whyNot(p: Person): string {
  if (p.busy?.why === "teaching") return `teaches ${p.busy.activity.subject}${p.busy.activity.students.length ? ` to ${p.busy.activity.students.join(", ")}` : ""}`;
  return "isn't available";
}

/** Who would miss a time: one or two with the reason, more by name only (choosing the time gives each one's reason). */
function missing(t: MeetingTime): string[] {
  const out = t.people.filter((p) => p.busy);
  return out.length > 2 ? [`Without ${out.map((p) => p.teacher).join(", ")}`] : out.map((p) => `${p.teacher} ${whyNot(p)}`);
}

/** What to know about a time besides who is free: who would come in for it on a day off, or would rather not, and breaks. */
function notes(t: MeetingTime): string[] {
  const names = (l: Person[]) => l.map((p) => p.teacher).join(", ");
  const off = t.people.filter((p) => !p.busy && p.around === "day off");
  const wish = t.people.filter((p) => p.ratherNot);
  return [
    ...(t.inBreak ? ["During a break"] : []),
    ...(off.length ? [`No lessons that day: ${names(off)}`] : []),
    ...(wish.length ? [`Would rather keep it free: ${names(wish)}`] : []),
  ];
}

export function MeetingPage() {
  const { org, tt } = useTimetableIds();
  const [params, setParams] = useSearchParams();
  // Kept here as well as in the address, which a router updates too late for the next quick tick to build on.
  const [wanted, setWanted] = useState(() => new Set(params.getAll("teacher")));
  const head = useModel();
  const jobs = useQuery({ queryKey: ["jobs", org, tt], queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`) });
  const usable = (jobs.data ?? []).filter((j) => j.outcome && HAS_TIMETABLE.has(j.outcome));
  const fromFile = useMemo(() => (head.data ? placementsOfFile(head.data.model) : []), [head.data]);
  const source = params.get("job") ?? usable[0]?.id ?? (fromFile.length ? "file" : undefined);
  const jobId = source !== "file" ? source : undefined;
  const job = useQuery({ queryKey: ["job", org, jobId], queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${jobId}`), enabled: !!jobId });
  const atJob = useModelAt(jobId ? job.data?.revision : undefined);
  const model = jobId ? atJob.data?.model : head.data?.model;
  const latest = head.data?.model;
  const { placements, moved } = useMemo(
    () => (jobId ? withMoves(job.data?.result?.placements ?? [], latest ? locksOf(latest) : new Map()) : { placements: fromFile, moved: new Set<number>() }),
    [jobId, job.data, latest, fromFile],
  );
  const error = head.error ?? jobs.error ?? job.error ?? atJob.error;

  if (error) return <Alert tone="error">{(error as Error).message}</Alert>;
  if (jobs.isLoading || !latest || (jobId && (!job.data || !model)))
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  if (!model || !placements.length)
    return (
      <div className="card">
        <EmptyState icon={<CalendarX2 className="size-6" />} title="No timetable to look in yet">
          <Link className="text-accent-700 underline dark:text-accent-100" to="../generate" relative="path">
            Generate one
          </Link>{" "}
          first. Then choose some teachers here to see when they are all free.
        </EmptyState>
      </div>
    );
  const set = (change: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(params);
    change(p);
    setParams(p, { replace: true });
  };
  const chosen = model.teachers.map((t) => t.name).filter((n) => wanted.has(n));
  const choose = (names: string[]) => {
    setWanted(new Set(names));
    set((p) => {
      p.delete("teacher");
      for (const n of names) p.append("teacher", n);
    });
  };
  const longest = Math.min(MAX_LENGTH, model.hours.length);
  const length = Math.min(longest, Math.max(1, Math.floor(Number(params.get("length"))) || 1));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">Find a time to meet</h2>
          <p className="muted mt-1 text-sm">Choose the teachers, and see when none of them is teaching or unavailable.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {usable.length + (fromFile.length ? 1 : 0) > 1 && (
            <label className="text-sm">
              <span className="label">Which timetable</span>
              <select className="input w-auto" value={source} onChange={(e) => set((p) => p.set("job", e.target.value))}>
                {fromFile.length > 0 && <option value="file">The timetable in the file</option>}
                {usable.map((j) => (
                  <option key={j.id} value={j.id}>
                    {new Date(j.createdAt).toLocaleString()} · {j.outcome === "solved" ? "complete" : "best found before it stopped"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="text-sm">
            <span className="label">How long</span>
            <select className="input w-auto" value={length} onChange={(e) => set((p) => p.set("length", e.target.value))}>
              {Array.from({ length: longest }, (_, i) => (
                <option key={i} value={i + 1}>
                  {plural(i + 1, "period")}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Choose model={model} chosen={chosen} choose={choose} />
        {chosen.length === 0 ? (
          <div className="card">
            <EmptyState icon={<Search className="size-6" />} title="Who is meeting?">
              Tick the teachers, or pick everyone who teaches a subject or a class.
            </EmptyState>
          </div>
        ) : (
          <Times model={model} rules={rulesFor(model, latest)} placements={placements} moved={moved} teachers={chosen} length={length} />
        )}
      </div>
    </div>
  );
}

/** The teachers, to tick one by one or by the subject or class they teach. */
function Choose({ model, chosen, choose }: { model: FetModel; chosen: string[]; choose: (names: string[]) => void }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const active = model.activities.filter((a) => a.active && a.teachers.length);
    const [subjects, students] = [new Set(active.map((a) => a.subject)), new Set(active.flatMap((a) => a.students))];
    return { subjects: model.subjects.filter((s) => subjects.has(s.name)), students: model.studentsSets.filter((s) => students.has(s.name)) };
  }, [model]);
  const names = model.teachers.map((t) => t.name);
  const shown = names.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
  const add = (v: string) => {
    if (!v) return;
    const more = new Set(v === "all" ? names : teachersOf(model, v.startsWith("s:") ? { subject: v.slice(2) } : { students: v.slice(2) }));
    choose(names.filter((n) => more.has(n) || chosen.includes(n)));
  };
  return (
    <div className="card">
      <div className="space-y-2 border-b border-slate-200 p-3 dark:border-slate-800">
        <select className="input" aria-label="Add teachers by subject or class" value="" onChange={(e) => add(e.target.value)}>
          <option value="">Add by subject or class…</option>
          <option value="all">All teachers</option>
          <optgroup label="Everyone who teaches the subject">
            {groups.subjects.map((s) => (
              <option key={s.name} value={`s:${s.name}`}>
                {s.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Everyone who teaches the students">
            {groups.students.map((s) => (
              <option key={s.name} value={`c:${s.name}`}>
                {s.name}
              </option>
            ))}
          </optgroup>
        </select>
        <input className="input" type="search" placeholder="Find a teacher" aria-label="Find a teacher" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex items-center justify-between text-sm">
          <span aria-live="polite">{chosen.length} chosen</span>
          <button type="button" className="btn-ghost px-2 py-1" disabled={!chosen.length} onClick={() => choose([])}>
            <X className="size-4" /> Clear
          </button>
        </div>
      </div>
      <fieldset className="max-h-[55vh] overflow-y-auto p-1">
        <legend className="sr-only">Teachers</legend>
        {shown.map((n) => (
          <label key={n} className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
            <input type="checkbox" checked={chosen.includes(n)} onChange={(e) => choose(e.target.checked ? names.filter((x) => x === n || chosen.includes(x)) : chosen.filter((x) => x !== n))} />
            <span className="truncate">{n}</span>
          </label>
        ))}
        {!shown.length && <p className="muted px-2.5 py-2 text-sm">No teacher by that name.</p>}
      </fieldset>
    </div>
  );
}

function Times({ model, rules, placements, moved, teachers, length }: { model: FetModel; rules: FetModel; placements: ReturnType<typeof placementsOfFile>; moved: Set<number>; teachers: string[]; length: number }) {
  const who = teachers.join("\n");
  const times = useMemo(() => meetingTimes(model, placements, teachers, length, rules), [model, placements, who, length, rules]);
  const best = useMemo(() => bestTimes(times), [times]);
  const unplaced = useMemo(() => withoutTime(model, placements, teachers), [model, placements, who]);
  const movedHere = model.activities.filter((a) => moved.has(a.id) && a.teachers.some((t) => teachers.includes(t))).length;
  const [open, setOpen] = useState<{ day: number; hour: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const at = new Map(times.map((t) => [`${t.day},${t.hour}`, t]));
  const opened = open && at.get(`${open.day},${open.hour}`);
  const all = teachers.length;
  const everyone = best.length > 0 && best[0].free === all;
  const absent = best.length ? all - best[0].free : all;
  const headline = everyone
    ? all === 1
      ? `${teachers[0]} is free at ${plural(best.length, "time")}`
      : `${all === 2 ? "Both" : `All ${all}`} are free at ${plural(best.length, "time")}`
    : best.length
      ? `No time suits everyone. ${plural(best.length, "time")} would leave out ${absent} of ${all}`
      : "Nobody is free at any time";
  const copy = async () => {
    const lines = best.map((t) => {
      const out = t.people.filter((p) => p.busy).map((p) => p.teacher);
      return timeName(model, t, length) + (out.length ? ` (without ${out.join(", ")})` : "");
    });
    await navigator.clipboard.writeText(`Times to meet for ${teachers.join(", ")}:\n${lines.join("\n")}\n`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-w-0 space-y-4">
      {unplaced.length > 0 && (
        <Alert tone="warning">
          {`This timetable has no time for ${plural(unplaced.length, "lesson")} of ${all === 1 ? "this teacher" : "these teachers"}, so a time shown as free may still be needed.`}
        </Alert>
      )}
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h3 className="font-semibold" aria-live="polite">
            {headline}
          </h3>
          {best.length > 0 && (
            <button type="button" className="btn-secondary py-1.5" onClick={copy}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy the list"}
            </button>
          )}
        </div>
        {best.length > 0 && (
          <ul className="divide-y divide-slate-100 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800" data-best>
            {best.slice(0, LISTED).map((t) => (
              <li key={`${t.day},${t.hour}`} className="grid items-baseline gap-x-4 gap-y-1 px-5 py-2 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
                <button type="button" className="text-left font-medium text-accent-700 hover:underline dark:text-accent-100" onClick={() => setOpen(t)}>
                  {timeName(model, t, length)}
                </button>
                <span className="muted">
                  {[...missing(t), ...notes(t)].join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {best.length > LISTED && <p className="muted border-t border-slate-100 px-5 py-2 text-xs dark:border-slate-800">The first {LISTED} of {best.length}. The week below shows them all.</p>}
      </div>

      <div className="card p-4">
        <h3 className="font-semibold">The whole week</h3>
        <p className="muted mt-0.5 mb-3 text-sm">
          How many are free{length > 1 && ` for ${length} periods from each time`}. Choose a time to see who.
          {movedHere > 0 && ` ${plural(movedHere, "lesson")} moved since the timetable was generated ${movedHere === 1 ? "is" : "are"} counted where ${movedHere === 1 ? "it was" : "they were"} moved to.`}
        </p>
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-0.5 text-xs">
            <caption className="sr-only">How many of the chosen teachers are free at each time</caption>
            <thead>
              <tr>
                <td />
                {model.days.map((d, i) => (
                  <th key={i} scope="col" className="px-1 pb-1 font-medium">
                    {d.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.hours.map((h, hi) => (
                <tr key={hi}>
                  <th scope="row" className="pr-2 text-right font-medium whitespace-nowrap">
                    {h.name}
                  </th>
                  {model.days.map((d, di) => {
                    const t = at.get(`${di},${hi}`);
                    if (!t) return <td key={di} className="h-9 min-w-16 rounded bg-slate-50 dark:bg-slate-800/40" />;
                    const full = t.free === all;
                    const on = open?.day === di && open.hour === hi;
                    return (
                      <td key={di} className="p-0">
                        <button
                          type="button"
                          data-free={t.free}
                          aria-pressed={on}
                          aria-label={`${d.name} ${h.name}: ${full ? (all === 1 ? "Free" : "All free") : `${t.free} of ${all} free`}${t.inBreak ? ", during a break" : ""}`}
                          onClick={() => setOpen(on ? null : t)}
                          className={clsx(
                            "h-9 w-full min-w-16 rounded border px-1 tabular-nums",
                            full
                              ? "border-emerald-600 bg-emerald-100 font-semibold text-emerald-900 dark:border-emerald-400 dark:bg-emerald-500/25 dark:text-emerald-50"
                              : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300",
                            on && "outline-2 outline-offset-1 outline-accent-600",
                          )}
                        >
                          {full ? (all === 1 ? "Free" : "All free") : `${t.free} of ${all}`}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {opened && (
          <div className="mt-4 border-t border-slate-200 pt-3 text-sm dark:border-slate-800" data-opened>
            <h4 className="font-medium">
              {timeName(model, opened, length)}
              {opened.inBreak && <span className="muted font-normal"> · during a break</span>}
            </h4>
            <ul className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {opened.people.map((p) => (
                <li key={p.teacher} className="flex items-start gap-2">
                  {p.busy ? <X className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-300" aria-label="Not free" /> : <Check className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-label="Free" />}
                  <span title={p.busy?.why === "teaching" ? activityLine(p.busy.activity) : undefined}>
                    <span className="font-medium">{p.teacher}</span> <span className="muted">{p.busy ? whyNot(p) : p.around === "day off" ? "has no lessons that day" : p.around}</span>
                    {p.ratherNot && <span className="muted">, would rather keep it free</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
