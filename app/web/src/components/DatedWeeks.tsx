// Choosing a dated week of a timetable that has term dates (src/calendar/calendar.ts): the week of today, or the next one with
// school, with a step to the weeks beside it. Used in the app and on published links.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { addDays, fitCalendar, schoolWeeks, showDate, today, weekFor, weekLetter, weeksIn, type Calendar, type DatedModel, type DatedWeek } from "../../../src/calendar/calendar";

export interface Dated {
  calendar: Calendar;
  week: DatedWeek;
}

/** The school weeks of a timetable: none when it has no dates. */
export function useDatedWeeks(calendar: Calendar | null | undefined, model: DatedModel | undefined) {
  return useMemo(() => {
    if (!calendar || !model) return null;
    const fitted = fitCalendar(calendar, model).calendar;
    const weeks = schoolWeeks(fitted, model);
    return weeks.length ? { calendar: fitted, weeks } : null;
  }, [calendar, model]);
}
export type DatedWeeks = NonNullable<ReturnType<typeof useDatedWeeks>>;

/** The week that `date` (or today) opens on. */
export const weekAt = (d: DatedWeeks, date?: string | null) => weekFor(d.weeks, date || today())!.at;

const range = (w: DatedWeek) => {
  const last = w.days[w.days.length - 1]?.date ?? addDays(w.start, 6);
  const first = w.days[0]?.date ?? w.start;
  return first === last ? showDate(first) : `${showDate(first, { day: "numeric", month: "short" })} to ${showDate(last)}`;
};

/** "Every week" or one dated week. `date` is a date of the week shown, or null for every week. */
export function WeekPicker({ dates, date, onChange }: { dates: DatedWeeks; date: string | null; onChange: (date: string | null) => void }) {
  const { weeks, calendar } = dates;
  const many = weeksIn(calendar) > 1;
  const at = date === null ? -1 : weekAt(dates, date);
  const now = weekFor(weeks, today())!;
  const terms = [...calendar.terms].sort((a, b) => a.start.localeCompare(b.start));
  const w = weeks[at];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden" role="group" aria-label="Which week">
      <div className="flex items-center gap-1">
        <button type="button" className="btn-secondary px-2" aria-label="The school week before" disabled={at <= 0} onClick={() => onChange(weeks[at - 1].start)}>
          <ChevronLeft className="size-4" />
        </button>
        <select className="input w-auto max-w-full" aria-label="Week" value={w?.start ?? ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Every week, without dates</option>
          {terms.map((t, ti) => (
            <optgroup key={ti} label={t.name}>
              {weeks.filter((x) => x.term === ti).map((x) => (
                <option key={x.start} value={x.start}>
                  {range(x)}
                  {many ? ` (week ${weekLetter(x.week)})` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button type="button" className="btn-secondary px-2" aria-label="The next school week" disabled={at < 0 || at >= weeks.length - 1} onClick={() => onChange(weeks[at + 1].start)}>
          <ChevronRight className="size-4" />
        </button>
      </div>
      {at !== now.at && (
        <button type="button" className="btn-ghost" onClick={() => onChange(weeks[now.at].start)}>
          {now.when === "now" ? "This week" : now.when === "later" ? "Next school week" : "Last school week"}
        </button>
      )}
      {w && (
        <span className="muted text-sm">
          {terms[w.term].name}, week {w.number}
          {many ? `, week ${weekLetter(w.week)} of the timetable` : ""}
          {at === now.at && now.when === "later" ? ". School is closed until then." : at === now.at && now.when === "over" ? ". The terms are over." : ""}
        </span>
      )}
    </div>
  );
}
