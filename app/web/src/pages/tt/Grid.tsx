import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { CalendarDays, CalendarX2, FileSpreadsheet, Lock, Printer, Search } from "lucide-react";
import { Publish } from "./Publish";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { engineName } from "../../../../src/engine/engines";
import { api, type FetModel, type Job, type Placement, type PupilsResponse } from "../../api";
import { CsvDialog } from "../../components/CsvDialog";
import { useDatedWeeks, weekAt, WeekPicker } from "../../components/DatedWeeks";
import { EmptyState, Spinner } from "../../components/ui";
import { useModel, useModelAt, useTimetableIds, useTimetableInfo } from "../../useTimetable";
import { WeekGrid, type View, type WeekActions } from "../../components/WeekGrid";
import { useCanEdit, useEdit } from "../../edit";
import { LessonDialog } from "./Lesson";
import { blockedAt } from "./blocked";
import { LockManyDialog } from "./LockMany";


/**
 * The timetable a .fet file carries itself: FET's "data and timetable" files lock each activity with a preferred starting time
 * and a preferred room of weight 100%. Only active constraints count, as only they bind the generation.
 */
export function placementsOfFile(model: FetModel): Placement[] {
  const time = new Map<number, { day: number; hour: number }>();
  for (const c of model.timeConstraints) {
    if (c.type !== "ActivityPreferredStartingTime" || c.weight !== 100 || !c.active) continue;
    const id = c.values.ActivityId as number;
    if (!time.has(id)) time.set(id, { day: c.values.Day as number, hour: c.values.Hour as number });
  }
  const room = new Map<number, { room: string; realRooms: string[] }>();
  for (const c of model.spaceConstraints) {
    if (c.type !== "ActivityPreferredRoom" || c.weight !== 100 || !c.active) continue;
    const id = c.values.ActivityId as number;
    if (!room.has(id)) room.set(id, { room: c.values.Room as string, realRooms: (c.values.RealRooms as string[] | undefined) ?? [] });
  }
  const out: Placement[] = [];
  for (const a of model.activities) {
    if (!a.active) continue;
    const t = time.get(a.id);
    const r = room.get(a.id);
    out.push({ activityId: a.id, day: t?.day ?? null, hour: t?.hour ?? null, room: r?.room ?? "", realRooms: r?.realRooms ?? [] });
  }
  return time.size ? out : [];
}

/** The time and room locks of each activity, as FET's views count them (lock.ts): weight 100%, active; a time with a day and hour. */
export function locksOf(model: FetModel) {
  const out = new Map<number, { times: { day: number; hour: number }[]; room: boolean }>();
  const of = (id: number) => out.get(id) ?? (out.set(id, { times: [], room: false }), out.get(id)!);
  for (const c of model.timeConstraints) {
    if (c.type !== "ActivityPreferredStartingTime" || c.weight !== 100 || !c.active) continue;
    const day = c.values.Day as number;
    const hour = c.values.Hour as number;
    if (day >= 0 && hour >= 0) of(c.values.ActivityId as number).times.push({ day, hour });
  }
  for (const c of model.spaceConstraints) {
    if (c.type === "ActivityPreferredRoom" && c.weight === 100 && c.active) of(c.values.ActivityId as number).room = true;
  }
  return out;
}

/** A generation's placements with the lessons people have moved since. Locks are the latest revision's: a lesson locked at one other
 * time than the timetable gave it has been moved there, and is shown where it was moved to until the next generation. */
export function withMoves(generated: Placement[], locks: ReturnType<typeof locksOf>): { placements: Placement[]; moved: Set<number> } {
  const moved = new Set<number>();
  const placements = generated.map((p) => {
    const t = locks.get(p.activityId)?.times;
    if (t?.length !== 1 || (t[0].day === p.day && t[0].hour === p.hour)) return p;
    moved.add(p.activityId);
    return { ...p, day: t[0].day, hour: t[0].hour };
  });
  return { placements, moved };
}

export function GridPage() {
  const { org, tt } = useTimetableIds();
  const [params, setParams] = useSearchParams();
  const head = useModel();
  const jobs = useQuery({ queryKey: ["jobs", org, tt], queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`) });
  const usable = (jobs.data ?? []).filter((j) => j.state === "finished" || j.state === "stopped");
  const fromFile = useMemo(() => (head.data ? placementsOfFile(head.data.model) : []), [head.data]);
  const source = params.get("job") ?? usable[0]?.id ?? (fromFile.length ? "file" : undefined);
  const jobId = source && source !== "file" ? source : undefined;
  const job = useQuery({ queryKey: ["job", org, jobId], queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${jobId}`), enabled: !!jobId });
  // A generation's placements go with the revision it ran on, which may be older than the latest.
  const atJob = useModelAt(jobId ? job.data?.revision : undefined);
  const model = jobId ? atJob : head;
  const generated = source === "file" ? fromFile : (job.data?.result?.placements ?? []);
  const [q, setQ] = useState("");
  const canEdit = useCanEdit();
  const send = useEdit();
  const [opened, setOpened] = useState<number | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [csv, setCsv] = useState(false);
  const locks = useMemo(() => (head.data ? locksOf(head.data.model) : new Map()), [head.data]);
  const { placements, moved } = useMemo(() => withMoves(generated, locks), [generated, locks]);
  const actions: WeekActions | undefined = canEdit && head.data
    ? {
        locked: new Map([...locks].map(([id, l]) => [id, { time: l.times.length > 0, room: l.room }])),
        moved,
        open: setOpened,
        blocked: (id, day, hour) => {
          const a = head.data!.model.activities.find((x) => x.id === id);
          if (!a) return "This activity has been removed since the timetable was generated";
          if (hour + a.duration > head.data!.model.hours.length) return `This lesson lasts ${a.duration} hours, so it can't start there`;
          return blockedAt(head.data!.model, id, day, hour);
        },
        move: (id, day, hour) => {
          const now = placements.find((p) => p.activityId === id);
          if (now?.day === day && now.hour === hour) return;
          send.mutate({ op: "move", id, to: { day, hour } });
        },
      }
    : undefined;

  const m = model.data?.model;
  // One dated week shows what happens on those dates. Lessons are moved and locked in the repeating week, so not there.
  const calendar = useTimetableInfo().data?.calendar;
  const dates = useDatedWeeks(calendar, m);
  const week = params.get("week");
  const dated = dates && week ? { calendar: dates.calendar, week: dates.weeks[weekAt(dates, week)] } : undefined;
  // Open on the first view that has anyone in it: a block-planning file, for one, may have no teachers.
  // Pupils, when the revision has any (src/pupils/derive.ts): each one's week is their subgroup's.
  const rev = model.data?.revision;
  const pupils = useQuery({ queryKey: ["pupils", org, tt, rev], queryFn: () => api.get<PupilsResponse>(`/orgs/${org}/timetables/${tt}/pupils?rev=${rev}`), enabled: rev !== undefined });
  const pupilRows = useMemo(() => (pupils.data?.years ?? []).flatMap((y) => y.pupils), [pupils.data]);
  const sizes: Record<View, number> = { teachers: m?.teachers.length ?? 0, students: m?.studentsSets.length ?? 0, rooms: m?.rooms.length ?? 0, pupils: pupilRows.length };
  const views = (["teachers", "students", "rooms", "pupils"] as View[]).filter((v) => v !== "pupils" || sizes.pupils > 0);
  const view = (params.get("view") as View) ?? views.find((v) => sizes[v] > 0) ?? "teachers";
  /** What the list offers: a key for the address, and the name shown. */
  const names = useMemo((): { key: string; label: string }[] => {
    if (!m) return [];
    const plain = (l: string[]) => l.map((n) => ({ key: n, label: n }));
    if (view === "teachers") return plain(m.teachers.map((t) => t.name));
    if (view === "rooms") return plain(m.rooms.map((r) => r.name));
    if (view === "pupils") return pupilRows.map((p) => ({ key: p.id, label: p.name ?? "A removed pupil" })).sort((a, b) => a.label.localeCompare(b.label));
    return plain(m.studentsSets.map((s) => s.name));
  }, [m, view, pupilRows]);
  const chosen = names.find((n) => n.key === params.get("of")) ?? names[0];
  const pupil = view === "pupils" && chosen ? pupilRows.find((p) => p.id === chosen.key) : undefined;

  if (head.isLoading || model.isLoading || jobs.isLoading || (jobId && job.isLoading)) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  }
  if (!placements.length || !m) {
    return (
      <div className="card">
        <EmptyState icon={<CalendarX2 className="size-6" />} title="No timetable to show yet">
          <Link className="text-accent-700 underline dark:text-accent-100" to="../generate" relative="path">
            Generate one
          </Link>{" "}
          first; it appears here when FET is done.
        </EmptyState>
      </div>
    );
  }
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    p.set(k, v);
    if (!v) p.delete(k);
    if (k === "view") p.delete("of");
    setParams(p, { replace: true });
  };
  const filtered = names.filter((n) => n.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm dark:border-slate-700 dark:bg-slate-900" role="tablist">
          {views.map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => set("view", v)} className={clsx("rounded-md px-3 py-1.5 text-sm font-medium capitalize", view === v ? "bg-accent-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>
              {v}
            </button>
          ))}
        </div>
        {usable.length + (fromFile.length ? 1 : 0) > 1 && (
          <select className="input w-auto" value={source} onChange={(e) => set("job", e.target.value)} aria-label="Which timetable">
            {fromFile.length > 0 && <option value="file">The timetable in the file</option>}
            {usable.map((j) => (
              <option key={j.id} value={j.id}>
                {new Date(j.createdAt).toLocaleString()} · {j.outcome}
                {engineName(j.settings.engine) && ` · ${engineName(j.settings.engine)}`}
              </option>
            ))}
          </select>
        )}
        {engineName(job.data?.settings.engine) && <span className="muted text-sm">Made by {engineName(job.data?.settings.engine)}</span>}
        <div className="flex-1" />
        {!calendar && canEdit && m.mode !== "Block_Planning" && (
          <Link className="btn-ghost" to="../dates" relative="path">
            <CalendarDays className="size-4" /> Add term dates
          </Link>
        )}
        {actions && (
          <button type="button" className="btn-secondary" onClick={() => setUnlocking(true)}>
            <Lock className="size-4" /> Lock or unlock
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={() => setCsv(true)}>
          <FileSpreadsheet className="size-4" /> CSV
        </button>
        <Link className="btn-secondary" to={`../print?${new URLSearchParams({ ...(jobId ? { job: jobId } : {}), view: view === "pupils" ? "students" : view, ...(dated && week ? { week } : {}) })}`} relative="path">
          <Printer className="size-4" /> Print all
        </Link>
      </div>
      {dates && <WeekPicker dates={dates} date={dated?.week.start ?? null} onChange={(d) => set("week", d ?? "")} />}
      {jobId && <Publish jobId={jobId} />}
      <CsvDialog open={csv} onOpenChange={setCsv} org={org} tt={tt} job={jobId} />
      {moved.size > 0 && (
        <div className="card flex flex-wrap items-center gap-3 border-accent-300 px-4 py-3 text-sm">
          <span className="flex-1">
            {moved.size === 1 ? "You moved 1 lesson and locked it there." : `You moved ${moved.size} lessons and locked them there.`} Generate again to fit the rest of the
            timetable around {moved.size === 1 ? "it" : "them"}.
          </span>
          <Link className="btn-primary" to="../generate" relative="path">
            Generate again
          </Link>
        </div>
      )}
      {send.error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{(send.error as Error).message}</p>}
      {actions && head.data && <LockManyDialog open={unlocking} onOpenChange={setUnlocking} model={head.data.model} placements={placements} anyLocked={locks.size > 0} />}
      {opened !== null && actions && head.data && (
        <LessonDialog
          open
          onOpenChange={(o) => !o && setOpened(null)}
          model={m}
          head={head.data.model}
          placement={placements.find((p) => p.activityId === opened)!}
          generated={generated.find((p) => p.activityId === opened)!}
          moved={moved.has(opened)}
          locks={locks.get(opened)}
          blocked={actions!.blocked}
        />
      )}
      <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="card flex max-h-[70vh] flex-col">
          <div className="relative border-b border-slate-200 p-2 dark:border-slate-800">
            <Search className="pointer-events-none absolute top-4.5 left-4.5 size-4 text-slate-400" />
            <input className="input pl-8" placeholder={`Find ${view === "students" ? "a students set" : view.slice(0, -1)}`} aria-label={`Find ${view === "students" ? "a students set" : view.slice(0, -1)}`} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <ul className="flex-1 overflow-y-auto p-1">
            {filtered.map((n) => (
              <li key={n.key}>
                <button onClick={() => set("of", n.key)} className={clsx("w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm", n.key === chosen?.key ? "bg-accent-50 font-medium text-accent-700 dark:bg-accent-500/15 dark:text-accent-100" : "hover:bg-slate-100 dark:hover:bg-slate-800")}>
                  {n.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
        {chosen ? (
          pupil ? (
            <WeekGrid model={m} placements={placements} view="students" of={pupil.subgroup} title={chosen.label} note={`${pupil.classes.join(", ")}. In FET, the subgroup ${pupil.subgroup}.`} actions={dated ? undefined : actions} dated={dated} />
          ) : (
            <WeekGrid model={m} placements={placements} view={view} of={chosen.key} actions={dated ? undefined : actions} dated={dated} />
          )
        ) : (
          <div className="card">
            <EmptyState icon={<CalendarX2 className="size-6" />} title={`This timetable has no ${view === "students" ? "students sets" : view}`}>
              Choose another view above.
            </EmptyState>
          </div>
        )}
      </div>
    </div>
  );
}

