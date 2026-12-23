// The printed pages: sheets of paper at their real size, each with one or more weeks that fill it. Every week has the school's name and
// logo, whose week it is, the lessons, and notes on who teaches what. The text of each week is made as large as fits. On screen
// the same sheets are the preview, scaled to the page's width.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { Printer } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { showDate, timesOf } from "../../../src/calendar/calendar";
import { sheetGrid, sheetSize, type PrintSettings } from "../../../src/print/settings";
import { blocksOf, lessonsOf, notesOf, usedHours, type Lesson, type Named, type PrintModel, type WeekView } from "../../../src/print/week";
import type { Placement } from "../api";
import { hueOf } from "../useTimetable";
import type { Dated } from "./DatedWeeks";

export const VIEW_NAMES: Record<WeekView, string> = { teachers: "Teachers", students: "Students", rooms: "Rooms" };

export function namesOf(model: PrintModel, view: WeekView): string[] {
  return listOf(model, view).map((x) => x.name);
}
function listOf(model: PrintModel, view: WeekView): Named[] {
  return view === "teachers" ? model.teachers : view === "rooms" ? model.rooms : model.studentsSets;
}

/** Paper is white: a printed page is light whatever the screen's theme, and goes back after. */
export function useLightWhilePrinting() {
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    const before = () => {
      wasDark = root.classList.contains("dark");
      root.classList.remove("dark");
    };
    const after = () => {
      if (wasDark) root.classList.add("dark");
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
}

export function ViewTabs({ views, view, onChange }: { views: WeekView[]; view: WeekView; onChange: (v: WeekView) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm print:hidden dark:border-slate-700 dark:bg-slate-900" role="tablist">
      {views.map((v) => (
        <button key={v} role="tab" aria-selected={view === v} onClick={() => onChange(v)} className={clsx("rounded-md px-3 py-1.5 text-sm font-medium", view === v ? "bg-accent-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>
          {VIEW_NAMES[v]}
        </button>
      ))}
    </div>
  );
}

export function PrintButton({ primary }: { primary?: boolean }) {
  return (
    <button className={clsx(primary ? "btn-primary" : "btn-secondary", "print:hidden")} onClick={() => window.print()}>
      <Printer className="size-4" /> Print
    </button>
  );
}

const PX_PER_MM = 96 / 25.4;
/** Sizes of text in points: from the largest that still looks like a timetable, to the smallest that can be read on paper. Below WORDS a
 * long word is broken rather than made smaller still. */
const LARGEST = 15;
const WORDS = 6.5;
const SMALLEST = 5;

/** Gives every week the largest text that fits, and marks the ones that need more than their share of a sheet even at the
 * smallest. All weeks are measured together, so that the browser lays the page out once a step and not once a week. */
function fitWeeks(root: HTMLElement): number {
  const zoom = root.style.zoom;
  root.style.zoom = "1";
  const weeks = [...root.querySelectorAll<HTMLElement>(".sheet-week")];
  for (const s of root.querySelectorAll(".sheet")) s.classList.remove("sheet-long");
  const parts = weeks.map((w) => ({ week: w, grid: w.querySelector<HTMLElement>(".sheet-grid")!, words: [...w.querySelectorAll<HTMLElement>(".sheet-lesson, .sheet-day")] }));
  type Part = (typeof parts)[number];
  const tall = (p: Part) => p.week.scrollHeight > p.week.clientHeight + 1 || p.grid.scrollHeight > p.grid.clientHeight + 1;
  const wide = (p: Part) => p.words.some((e) => e.scrollWidth > e.clientWidth + 1);
  const set = (p: Part, pt: number) => p.week.style.setProperty("--fit", `${pt}pt`);
  const search = (list: Part[], from: number, to: number, bad: (p: Part) => boolean): Part[] => {
    for (const p of list) set(p, from);
    const failed = new Set(list.filter(bad));
    const found = list.filter((p) => !failed.has(p)).map((p) => ({ p, lo: from, hi: to }));
    for (let i = 0; i < 7; i++) {
      for (const f of found) set(f.p, (f.lo + f.hi) / 2);
      const fits = found.map((f) => !bad(f.p));
      found.forEach((f, k) => (fits[k] ? (f.lo = (f.lo + f.hi) / 2) : (f.hi = (f.lo + f.hi) / 2)));
    }
    // A little under, as a printer's layout can differ by a fraction of a pixel.
    for (const f of found) set(f.p, f.lo * 0.985);
    return [...failed];
  };
  for (const p of parts) p.week.classList.remove("sheet-break-words");
  const rest = search(parts, WORDS, LARGEST, (p) => tall(p) || wide(p));
  for (const p of rest) p.week.classList.add("sheet-break-words");
  const long = search(rest, SMALLEST, WORDS + 1.5, tall);
  for (const p of long) p.week.closest(".sheet")!.classList.add("sheet-long");
  root.style.zoom = zoom;
  return long.length;
}

export interface PrintedWeeksProps {
  model: PrintModel;
  placements: Placement[];
  view: WeekView;
  names: string[];
  settings: PrintSettings;
  school: string;
  /** The logo's address; null for none. */
  logo: string | null;
  /** Which timetable this is, at the foot of each week. */
  stamp: string;
  /** One week by its dates, instead of the repeating timetable. */
  dated?: Dated;
  /** Only laid out to be printed, and not shown on screen. */
  hidden?: boolean;
  /** Told how many weeks don't fit their share of a sheet. */
  onLong?: (weeks: number) => void;
}

/** The names that have a page: everyone asked for, or only those with a lesson. */
export function withLessons(model: PrintModel, placements: Placement[], view: WeekView, names: string[]): string[] {
  const byId = new Map(model.activities.map((a) => [a.id, a]));
  return names.filter((n) => lessonsOf(model, placements, view, n, byId).length > 0);
}

export function PrintedWeeks(props: PrintedWeeksProps) {
  const { model, placements, view, names, settings: s, dated, hidden, onLong } = props;
  const outer = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [fonts, setFonts] = useState(0);
  const size = sheetSize(s);
  const grid = sheetGrid(s);
  const byId = useMemo(() => new Map(model.activities.map((a) => [a.id, a])), [model]);
  const hours = useMemo(() => (s.trimHours ? usedHours(model, placements) : { first: 0, last: model.hours.length - 1 }), [model, placements, s.trimHours]);
  const long = useMemo(() => {
    const of = (list: Named[] | undefined) => new Map((list ?? []).map((x) => [x.name, x.longName || x.name]));
    return { subjects: of(model.subjects), teachers: of(model.teachers), students: of(model.studentsSets), rooms: of(model.rooms) };
  }, [model]);
  const sheets: string[][] = [];
  for (let i = 0; i < names.length; i += s.perPage) sheets.push(names.slice(i, i + s.perPage));

  useEffect(() => {
    let on = true;
    void document.fonts.ready.then(() => on && setFonts((n) => n + 1));
    return () => {
      on = false;
    };
  }, []);
  useEffect(() => {
    const el = outer.current!;
    const see = new ResizeObserver(() => el.clientWidth && setZoom(Math.min(1, el.clientWidth / (size.width * PX_PER_MM))));
    see.observe(el);
    return () => see.disconnect();
  }, [size.width]);
  const shown = names.join("\n");
  useLayoutEffect(() => {
    const n = fitWeeks(root.current!);
    onLong?.(n);
  }, [model, placements, view, shown, s, props.school, props.logo, props.stamp, dated, fonts]);

  return (
    <div ref={outer} className={clsx("sheets-outer", hidden && "sheets-hidden")} aria-hidden={hidden || undefined}>
      <style>{`@page { size: ${size.width}mm ${size.height}mm; margin: 0; }`}</style>
      <div ref={root} className="sheets" dir={s.rightToLeft ? "rtl" : "ltr"} style={{ zoom, "--sheet-w": `${size.width}mm`, "--sheet-h": `${size.height}mm`, "--head": `${[11, 9, 8, 8][s.perPage - 1]}pt`, "--logo": `${[16, 12, 10, 10][s.perPage - 1]}mm` } as CSSProperties}>
        {sheets.map((on) => (
          <div key={on[0]} className="sheet" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}>
            {on.map((of) => (
              <PrintedWeek key={of} {...props} of={of} lessons={lessonsOf(model, placements, view, of, byId)} first={hours.first} last={hours.last} long={long} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

type LongNames = Record<"subjects" | "teachers" | "students" | "rooms", Map<string, string>>;

function PrintedWeek({ model, view, of, lessons, settings: s, school, logo, stamp, dated, first, last, long }: PrintedWeeksProps & { of: string; lessons: Lesson[]; first: number; last: number; long: LongNames }) {
  const who = listOf(model, view).find((x) => x.name === of);
  const kind = view === "students" ? "students" : view;
  const name = (what: keyof LongNames, n: string) => (s.names === "long" ? (long[what].get(n) ?? n) : n);
  const many = (what: keyof LongNames, list: string[]) => list.map((n) => name(what, n)).join(", ");
  /** In the notes, a short name is explained by its long one. */
  const explained = (what: keyof LongNames, n: string) => {
    const l = long[what].get(n) ?? n;
    return s.names === "long" || l === n ? l : `${n} (${l})`;
  };
  const hours = model.hours.slice(first, last + 1);
  const placed = lessons.flatMap((l) => (l.day === null || l.hour === null ? [] : [{ ...l, day: l.day, hour: l.hour, duration: l.activity.duration }]));
  // With dates, only the days of that week, in the order of their dates; else every one of FET's days.
  const columns: { day: number; date?: string; closed?: string | null; bell: number }[] = dated ? dated.week.days : model.days.map((_, day) => ({ day, bell: 0 }));
  const open = new Set(columns.filter((c) => !c.closed).map((c) => c.day));
  // As on screen (WeekGrid.tsx): beside the hours if the whole week has the same lesson times, else on each lesson.
  const bells = new Set(columns.filter((c) => !c.closed).map((c) => c.bell));
  const time = (bell: number, hour: number, span = 1) => {
    const t = dated ? timesOf(dated.calendar, bell, hour, span) : null;
    return t ? `${t.start}–${t.end}` : "";
  };
  const missing = lessons.filter((l) => l.day === null);
  const notes = s.notes ? notesOf(view, of, lessons.filter((l) => l.day === null || open.has(l.day))) : [];
  const title = long[kind].get(of) ?? of;
  const lessonText = (l: Lesson, bell?: number) => [
    view === "teachers" ? "" : many("teachers", l.activity.teachers),
    view === "students" && l.activity.students.length === 1 && l.activity.students[0] === of ? "" : many("students", l.activity.students),
    view === "rooms" ? "" : l.room && name("rooms", l.room),
    bells.size > 1 && bell !== undefined && l.hour !== null ? time(bell, l.hour, l.activity.duration) : "",
  ].filter(Boolean) as string[];
  return (
    <section className="sheet-week" aria-label={`Week of ${of}`}>
      <header className="sheet-head">
        {logo && s.logo && <img src={logo} alt="" className="sheet-logo" />}
        <div className="sheet-school">
          <div className="sheet-school-name">{school}</div>
          {s.heading && <div className="sheet-heading">{s.heading}</div>}
        </div>
        <div className="sheet-who">
          <h2>{title}</h2>
          {title !== of && <div>{of}</div>}
          {s.comments && who?.comments && <div className="sheet-heading">{who.comments}</div>}
        </div>
      </header>
      <div className={clsx("sheet-grid", !s.colours && "sheet-plain")} role="table" aria-label={`Lessons of ${of}`} style={{ gridTemplateColumns: `auto repeat(${columns.length}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${hours.length}, 1fr)` }}>
        <div role="row" className="contents">
          <div role="columnheader" className="sheet-day sheet-corner" style={{ gridArea: "1 / 1" }}>
            <span className="sr-only">Hour</span>
          </div>
          {columns.map(({ day, date }, i) => (
            <div key={day} role="columnheader" className="sheet-day" style={{ gridArea: `1 / ${i + 2}` }}>
              {model.days[day].longName || model.days[day].name}
              {date && <div className="font-normal">{showDate(date, { day: "numeric", month: "short" })}</div>}
            </div>
          ))}
        </div>
        {hours.map((h, hi) => (
          <div key={h.name} role="row" className="contents">
            <div role="rowheader" className="sheet-hour" style={{ gridArea: `${hi + 2} / 1` }}>
              {h.longName || h.name}
              {bells.size === 1 && time([...bells][0], first + hi) && <small>{time([...bells][0], first + hi)}</small>}
            </div>
            {columns.map(({ day, closed, bell }, di) => {
              if (closed) {
                return hi === 0 ? (
                  <div key={day} role="cell" className="sheet-closed" style={{ gridArea: `2 / ${di + 2} / span ${hours.length}` }}>
                    {closed}
                  </div>
                ) : null;
              }
              const blocks = blocksOf(placed.filter((l) => l.day === day), model.hours.length).filter((b) => b.hour === first + hi);
              return (
                <div key={day} role="cell" className="contents">
                  <div className="sheet-slot" style={{ gridArea: `${hi + 2} / ${di + 2}` }} />
                  {blocks.map((b) => (
                    <div key={b.hour} className="sheet-block" style={{ gridArea: `${hi + 2} / ${di + 2} / span ${b.span}`, gridTemplateColumns: `repeat(${b.lanes.length}, minmax(0, 1fr))` }}>
                      {b.lanes.map((lane, li) =>
                        lane.map((st) => (
                          <div key={`${li}:${st.hour}`} className="sheet-stack" style={{ gridArea: `${st.hour - b.hour + 1} / ${li + 1} / span ${st.span}` }}>
                            {st.items.map((l) => (
                              // Many lessons at once, as a whole year has, run on in one line each to save height.
                              <div key={l.activity.id} className={clsx("sheet-lesson", st.items.length > 2 && "sheet-run-on")} style={{ "--hue": hueOf(l.activity.subject) } as CSSProperties}>
                                <b>{name("subjects", l.activity.subject)}</b>
                                {lessonText(l, bell).length > 0 && <span>{lessonText(l, bell).join(" · ")}</span>}
                              </div>
                            ))}
                          </div>
                        )),
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {missing.length > 0 && (
        <p className="sheet-missing">
          <b>Not placed:</b> {missing.map((l) => [name("subjects", l.activity.subject), ...lessonText(l)].join(", ")).join("; ")}
        </p>
      )}
      {notes.length > 0 && (
        <ul className="sheet-notes" aria-label="Who teaches what">
          {notes.map((n, i) => (
            <li key={i}>
              <b>{explained("subjects", n.subject)}</b>
              {n.teachers.length > 0 && `, ${n.teachers.map((t) => explained("teachers", t)).join(", ")}`}
              {": "}
              {n.classes.map((c) => (c.students.length ? `${c.students.map((t) => explained("students", t)).join(" + ")}\u00a0×\u00a0${c.periods}` : c.periods)).join(", ")}
            </li>
          ))}
        </ul>
      )}
      <footer className="sheet-foot">
        <span className="sheet-heading">{s.footer}</span>
        <span>
          {[notes.length > 0 ? "× the number of periods" : "", stamp].filter(Boolean).join(" · ")}
        </span>
      </footer>
    </section>
  );
}
