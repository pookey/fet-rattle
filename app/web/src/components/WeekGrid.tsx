// A week of one teacher, students set or room: lessons by day and hour, coloured by subject, with clashes and unplaced
// activities shown. Used in the app, on published links and when printing.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { Lock, Move } from "lucide-react";
import { useMemo, useState, type CSSProperties, type DragEvent } from "react";
import { showDate, timesOf } from "../../../src/calendar/calendar";
import type { Placement } from "../api";
import { activityLine, hueOf } from "../useTimetable";
import type { Dated } from "./DatedWeeks";

export type View = "teachers" | "students" | "rooms" | "pupils";

/** As much of a timetable's data as a week needs: what a published link sends (publicModel in src/server/app.ts). */
export interface WeekModel {
  days: { name: string; longName: string }[];
  hours: { name: string; longName: string }[];
  studentsSets: { name: string; below: string[] }[];
  activities: { id: number; subject: string; teachers: string[]; students: string[]; duration: number; tags?: string[] }[];
}

/** Students sets related to one: itself, the sets it is part of, and the sets that are part of it (as FET's views show). */
export function related(model: WeekModel, name: string): Set<string> {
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


/** What the timetable's page adds when the week can be changed: which lessons are locked or moved, and what to do when one is
 * opened or dropped on another time. */
export interface WeekActions {
  locked: Map<number, { time: boolean; room: boolean }>;
  /** Lessons locked at another time than the timetable put them, shown there. */
  moved: Set<number>;
  open: (id: number) => void;
  move: (id: number, day: number, hour: number) => void;
  /** Why the lesson can't be moved to start there, or null. */
  blocked: (id: number, day: number, hour: number) => string | null;
}

export function WeekGrid({ model, placements, view, of, title, note, printing, actions, dated }: { model: WeekModel; placements: Placement[]; view: View; of: string; title?: string; note?: string; printing?: boolean; actions?: WeekActions; dated?: Dated }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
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
  // With dates, only the days of that week, in the order of their dates; else every one of FET's days.
  const columns: { di: number; date?: string; closed?: string | null; bell: number }[] = dated ? dated.week.days.map((d) => ({ di: d.day, date: d.date, closed: d.closed, bell: d.bell })) : model.days.map((_, di) => ({ di, bell: 0 }));
  // Lesson times go beside the hours when they hold for the whole week, and otherwise on each lesson.
  const bells = new Set(columns.filter((c) => !c.closed).map((c) => c.bell));
  const time = (bell: number, hour: number, span = 1) => {
    const t = dated ? timesOf(dated.calendar, bell, hour, span) : null;
    return t && `${t.start}–${t.end}`;
  };
  const covered = new Set<string>();
  for (const [k, list] of cells) {
    const [d, h] = k.split(":").map(Number);
    const span = Math.max(...list.map((x) => x.span));
    for (let i = 1; i < span; i++) covered.add(`${d}:${h + i}`);
  }
  return (
    <div className={clsx("card overflow-hidden print:rounded-none print:border-0 print:shadow-none", printing && "break-after-page")}>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div>
          <h2 className="font-semibold">{title ?? of}</h2>
          {note && <p className="muted text-xs">{note}</p>}
        </div>
        {unplaced.length > 0 && <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100">{unplaced.length} not placed</span>}
      </div>
      <div className="overflow-x-auto print:overflow-visible" tabIndex={0} role="region" aria-label={`Week of ${title ?? of}`}>
        <table className={clsx("w-full table-fixed border-collapse text-xs", !printing && "min-w-(--narrow) md:min-w-(--wide)")} style={{ "--narrow": `${4 + columns.length * 5}rem`, "--wide": `max(40rem, ${5 + columns.length * 7}rem)` } as CSSProperties}>
          <thead>
            <tr>
              <th className="w-20 border-b border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900" />
              {columns.map(({ di, date }) => (
                <th key={di} className="border-b border-l border-slate-200 bg-slate-50 p-2 text-sm font-semibold break-words dark:border-slate-800 dark:bg-slate-900">
                  {model.days[di].longName || model.days[di].name}
                  {date && <div className="text-xs font-normal text-slate-600 dark:text-slate-300">{showDate(date, { weekday: "short", day: "numeric", month: "short" })}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.hours.map((h, hi) => (
              <tr key={h.name}>
                <th className="border-b border-slate-100 p-2 text-right font-medium whitespace-nowrap text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  {h.longName || h.name}
                  {bells.size === 1 && time([...bells][0], hi) && <div className="text-[0.65rem] font-normal">{time([...bells][0], hi)}</div>}
                </th>
                {columns.map(({ di, closed, bell }) => {
                  if (closed) {
                    return hi === 0 ? (
                      <td key={di} rowSpan={model.hours.length} className="border-b border-l border-slate-100 bg-slate-100 p-2 text-center align-middle text-sm break-words text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                        {closed}
                      </td>
                    ) : null;
                  }
                  const k = `${di}:${hi}`;
                  if (covered.has(k)) return null;
                  const list = cells.get(k) ?? [];
                  const clash = view !== "students" && list.length > 1;
                  const span = list.length ? Math.min(Math.max(...list.map((x) => x.span)), model.hours.length - hi) : 1;
                  // While a lesson is dragged, the times it can't start at are marked.
                  const why = dragging !== null && actions ? actions.blocked(dragging, di, hi) : null;
                  const fits = dragging !== null && !why;
                  const drop = actions && !printing
                    ? {
                        onDragOver: (e: DragEvent) => {
                          if (!fits) return;
                          e.preventDefault();
                          setOver(k);
                        },
                        onDragLeave: () => setOver((o) => (o === k ? null : o)),
                        onDrop: (e: DragEvent) => {
                          e.preventDefault();
                          setOver(null);
                          const id = Number(e.dataTransfer.getData("text/plain"));
                          setDragging(null);
                          if (fits && id) actions.move(id, di, hi);
                        },
                      }
                    : {};
                  return (
                    <td key={di} data-day={di} rowSpan={span} {...drop} className={clsx("h-14 border-b border-l border-slate-100 p-1 align-top dark:border-slate-800", clash && "bg-rose-50 outline-2 -outline-offset-2 outline-rose-500 dark:bg-rose-950/40", over === k && "bg-accent-50 outline-2 -outline-offset-2 outline-accent-500 dark:bg-accent-500/15", why && "bg-slate-100 bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(148_163_184/0.25)_6px_8px)] dark:bg-slate-800/60")} title={why ?? (clash ? `${list.length} activities at the same time` : undefined)}>
                      <div className="flex h-full flex-col gap-1">
                        {list.map(({ id, span: lasts }) => {
                          const a = acts.get(id)!;
                          const p = placements.find((x) => x.activityId === id)!;
                          const hue = hueOf(a.subject);
                          const body = (
                            <>
                              <div className="flex items-center gap-1">
                                <span className="min-w-0 flex-1 truncate font-semibold">{a.subject}</span>
                                {actions?.moved.has(id) ? <Move className="size-3 shrink-0" aria-label="Moved" /> : actions?.locked.get(id)?.time && <Lock className="size-3 shrink-0" aria-label="Locked" />}
                              </div>
                              <div className="truncate">{view === "teachers" ? a.students.join(", ") : a.teachers.join(", ")}</div>
                              {view !== "rooms" && p.room && <div className="truncate">{p.room}</div>}
                              {bells.size > 1 && time(bell, hi, lasts) && <div className="truncate">{time(bell, hi, lasts)}</div>}
                            </>
                          );
                          if (!actions || printing) {
                            return (
                              <div key={id} className="lesson flex-1 rounded-md border-l-4 px-1.5 py-1 leading-tight" style={{ "--hue": hue } as CSSProperties} title={`Activity ${id}`}>
                                {body}
                              </div>
                            );
                          }
                          return (
                            <button
                              key={id}
                              type="button"
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData("text/plain", String(id));
                                e.dataTransfer.effectAllowed = "move";
                                setDragging(id);
                              }}
                              onDragEnd={() => (setDragging(null), setOver(null))}
                              onClick={() => actions.open(id)}
                              className={clsx("lesson flex-1 cursor-grab rounded-md border-l-4 px-1.5 py-1 text-left leading-tight", actions.moved.has(id) && "outline-2 outline-offset-1 outline-dashed outline-accent-600", dragging === id && "opacity-50")}
                              style={{ "--hue": hue } as CSSProperties}
                              title={`Activity ${id}. Drag it to another time, or open it to lock it.`}
                            >
                              {body}
                            </button>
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
