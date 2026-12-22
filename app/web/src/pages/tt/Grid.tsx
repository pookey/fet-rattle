import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { CalendarX2, Search } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router";
import { api, type FetModel, type Job, type Placement, type PupilsResponse } from "../../api";
import { EmptyState, Spinner } from "../../components/ui";
import { activityLine, hueOf, useModel, useModelAt, useTimetableIds } from "../../useTimetable";

type View = "teachers" | "students" | "rooms" | "pupils";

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

/** Students sets related to one: itself, the sets it is part of, and the sets that are part of it (as FET's views show). */
function related(model: FetModel, name: string): Set<string> {
  const byName = new Map(model.studentsSets.map((s) => [s.name, s]));
  const out = new Set<string>([name]);
  const down = (n: string) => {
    for (const b of byName.get(n)?.below ?? []) if (!out.has(b)) (out.add(b), down(b));
  };
  down(name);
  // Ancestors only of the chosen set itself, not of its parts.
  const anc = new Set<string>();
  const findUp = (n: string) => {
    for (const s of model.studentsSets) if (s.below.includes(n) && !anc.has(s.name)) (anc.add(s.name), findUp(s.name));
  };
  findUp(name);
  for (const a of anc) out.add(a);
  return out;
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
  const placements = source === "file" ? fromFile : (job.data?.result?.placements ?? []);
  const [q, setQ] = useState("");

  const m = model.data?.model;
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
              </option>
            ))}
          </select>
        )}
      </div>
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
            <WeekGrid model={m} placements={placements} view="students" of={pupil.subgroup} title={chosen.label} note={`${pupil.classes.join(", ")}. In FET, the subgroup ${pupil.subgroup}.`} />
          ) : (
            <WeekGrid model={m} placements={placements} view={view} of={chosen.key} />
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

function WeekGrid({ model, placements, view, of, title, note }: { model: FetModel; placements: Placement[]; view: View; of: string; title?: string; note?: string }) {
  const acts = useMemo(() => new Map(model.activities.map((a) => [a.id, a])), [model]);
  const studentsOf = useMemo(() => (view === "students" ? related(model, of) : null), [model, view, of]);
  const cells = new Map<string, { id: number; span: number }[]>();
  const unplaced: number[] = [];
  for (const p of placements) {
    const a = acts.get(p.activityId);
    if (!a) continue;
    const mine = view === "teachers" ? a.teachers.includes(of) : view === "rooms" ? p.room === of || p.realRooms.includes(of) : a.students.some((s) => studentsOf!.has(s));
    if (!mine) continue;
    if (p.day === null || p.hour === null) {
      unplaced.push(a.id);
      continue;
    }
    const k = `${p.day}:${p.hour}`;
    const list = cells.get(k) ?? [];
    list.push({ id: a.id, span: a.duration });
    cells.set(k, list);
  }
  const covered = new Set<string>();
  for (const [k, list] of cells) {
    const [d, h] = k.split(":").map(Number);
    const span = Math.max(...list.map((x) => x.span));
    for (let i = 1; i < span; i++) covered.add(`${d}:${h + i}`);
  }
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div>
          <h2 className="font-semibold">{title ?? of}</h2>
          {note && <p className="muted text-xs">{note}</p>}
        </div>
        {unplaced.length > 0 && <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100">{unplaced.length} not placed</span>}
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Week of ${title ?? of}`}>
        <table className="w-full table-fixed border-collapse text-xs" style={{ minWidth: `max(40rem, ${5 + model.days.length * 7}rem)` }}>
          <thead>
            <tr>
              <th className="w-20 border-b border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900" />
              {model.days.map((d) => (
                <th key={d.name} className="border-b border-l border-slate-200 bg-slate-50 p-2 text-sm font-semibold break-words dark:border-slate-800 dark:bg-slate-900">
                  {d.longName || d.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.hours.map((h, hi) => (
              <tr key={h.name}>
                <th className="border-b border-slate-100 p-2 text-right font-medium whitespace-nowrap text-slate-500 dark:border-slate-800 dark:text-slate-400">{h.longName || h.name}</th>
                {model.days.map((_, di) => {
                  const k = `${di}:${hi}`;
                  if (covered.has(k)) return null;
                  const list = cells.get(k) ?? [];
                  const clash = view !== "students" && list.length > 1;
                  const span = list.length ? Math.min(Math.max(...list.map((x) => x.span)), model.hours.length - hi) : 1;
                  return (
                    <td key={di} rowSpan={span} className={clsx("h-14 border-b border-l border-slate-100 p-1 align-top dark:border-slate-800", clash && "bg-rose-50 outline-2 -outline-offset-2 outline-rose-500 dark:bg-rose-950/40")} title={clash ? `${list.length} activities at the same time` : undefined}>
                      <div className="flex h-full flex-col gap-1">
                        {list.map(({ id }) => {
                          const a = acts.get(id)!;
                          const p = placements.find((x) => x.activityId === id)!;
                          const hue = hueOf(a.subject);
                          return (
                            <div key={id} className="lesson flex-1 rounded-md border-l-4 px-1.5 py-1 leading-tight" style={{ "--hue": hue } as CSSProperties} title={`Activity ${id}`}>
                              <div className="truncate font-semibold">{a.subject}</div>
                              <div className="truncate">{view === "teachers" ? a.students.join(", ") : a.teachers.join(", ")}</div>
                              {view !== "rooms" && p.room && <div className="truncate">{p.room}</div>}
                            </div>
                          );
                        })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unplaced.length > 0 && (
        <div className="border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800">
          <div className="font-medium">Not placed</div>
          <ul className="mt-1 space-y-0.5">
            {unplaced.map((id) => (
              <li key={id}>
                <span className="muted font-mono text-xs">{id}</span> {activityLine(acts.get(id)!)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
