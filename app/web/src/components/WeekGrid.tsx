// A week of one teacher, students set or room: lessons by day and hour, coloured by subject, with clashes and unplaced
// activities shown. Used in the app and on published links; printed pages are PrintedWeeks.tsx.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { Lock, Move } from "lucide-react";
import { useMemo, useState, type CSSProperties, type DragEvent } from "react";
import { showDate, timesOf } from "../../../src/calendar/calendar";
import { blocksOf, lessonsOf, type Lesson, type WeekModel, type WeekView } from "../../../src/print/week";
import type { Placement } from "../api";
import { activityLine, hueOf } from "../useTimetable";
import type { Dated } from "./DatedWeeks";

export type View = WeekView | "pupils";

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

export function WeekGrid({ model, placements, view, of, title, note, actions, dated }: { model: WeekModel; placements: Placement[]; view: View; of: string; title?: string; note?: string; actions?: WeekActions; dated?: Dated }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const acts = useMemo(() => new Map(model.activities.map((a) => [a.id, a])), [model]);
  // The page gives a pupil's week as their subgroup's, with the view "students".
  const lessons = useMemo(() => lessonsOf(model, placements, view === "pupils" ? "students" : view, of, acts), [model, placements, view, of, acts]);
  // A cell holds the lessons that touch each other. One that starts later than its cell says when.
  const cells = new Map<string, { span: number; lessons: (Lesson & { hour: number })[] }>();
  const covered = new Set<string>();
  model.days.forEach((_, day) => {
    const today = lessons.flatMap((l) => (l.day === day && l.hour !== null ? [{ ...l, hour: l.hour, duration: l.activity.duration }] : []));
    for (const b of blocksOf(today, model.hours.length)) {
      cells.set(`${day}:${b.hour}`, { span: b.span, lessons: today.filter((l) => l.hour >= b.hour && l.hour < b.hour + b.span) });
      for (let i = 1; i < b.span; i++) covered.add(`${day}:${b.hour + i}`);
    }
  });
  // With dates, only the days of that week, in the order of their dates; else every one of FET's days.
  const columns: { di: number; date?: string; closed?: string | null; bell: number }[] = dated ? dated.week.days.map((d) => ({ di: d.day, date: d.date, closed: d.closed, bell: d.bell })) : model.days.map((_, di) => ({ di, bell: 0 }));
  // Lesson times go beside the hours when they hold for the whole week, and otherwise on each lesson.
  const bells = new Set(columns.filter((c) => !c.closed).map((c) => c.bell));
  const time = (bell: number, hour: number, span = 1) => {
    const t = dated ? timesOf(dated.calendar, bell, hour, span) : null;
    return t && `${t.start}–${t.end}`;
  };
  const unplaced = lessons.filter((l) => l.day === null).map((l) => l.activity.id);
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
        <table className="w-full table-fixed border-collapse text-xs min-w-(--narrow) md:min-w-(--wide)" style={{ "--narrow": `${4 + columns.length * 5}rem`, "--wide": `max(40rem, ${5 + columns.length * 7}rem)` } as CSSProperties}>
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
                  const list = cells.get(k)?.lessons ?? [];
                  const clash = view !== "students" && list.length > 1;
                  const span = cells.get(k)?.span ?? 1;
                  // While a lesson is dragged, the times it can't start at are marked.
                  const why = dragging !== null && actions ? actions.blocked(dragging, di, hi) : null;
                  const fits = dragging !== null && !why;
                  const drop = actions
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
                        {list.map(({ activity: a, hour, room }) => {
                          const id = a.id;
                          const hue = hueOf(a.subject);
                          const body = (
                            <>
                              <div className="flex items-center gap-1">
                                <span className="min-w-0 flex-1 truncate font-semibold">{a.subject}</span>
                                {actions?.moved.has(id) ? <Move className="size-3 shrink-0" aria-label="Moved" /> : actions?.locked.get(id)?.time && <Lock className="size-3 shrink-0" aria-label="Locked" />}
                              </div>
                              <div className="truncate">{view === "teachers" ? a.students.join(", ") : a.teachers.join(", ")}</div>
                              {view !== "rooms" && room && <div className="truncate">{room}</div>}
                              {hour !== hi && <div className="truncate">From {model.hours[hour].longName || model.hours[hour].name}</div>}
                              {bells.size > 1 && time(bell, hour, a.duration) && <div className="truncate">{time(bell, hour, a.duration)}</div>}
                            </>
                          );
                          if (!actions) {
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
