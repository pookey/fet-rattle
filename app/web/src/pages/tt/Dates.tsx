// Term dates: the terms, the days the school is closed, which weekday each of FET's days is, and the lesson times. FET has none of
// these; the app keeps them beside the timetable (src/calendar/calendar.ts), and the timetable's page and the published link use
// them to show any week of the year. Nothing here changes how FET places the lessons.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { addDays, calendarProblem, countDays, datesSupported, fitCalendar, isDate, MAX_WEEKS, schoolWeeks, showDate, startingCalendar, suggestDays, WEEKDAYS, weekdayOf, weekLetter, weeksIn, type Calendar, type DatedModel } from "../../../../src/calendar/calendar";
import { feedNeeds, needsText } from "../../../../src/calendar/feed";
import { api, type TimetableInfo } from "../../api";
import { Alert, Modal, plural, Spinner } from "../../components/ui";
import { useCanEdit } from "../../edit";
import { useModel, useTimetableIds } from "../../useTimetable";

function Section({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5" aria-label={title}>
      <h3 className="font-semibold">{title}</h3>
      <p className="muted mt-1 mb-4 text-sm">{text}</p>
      {children}
    </section>
  );
}

const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Every place, with the reader's own and the one kept, whatever the browser calls them. */
const zones = (kept?: string) => [...new Set([...Intl.supportedValuesOf("timeZone"), HERE, ...(kept ? [kept] : [])])].sort();

const replaced = <T,>(list: T[], i: number, change: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...change } : x));
const without = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i);

/** Terms or holidays: a name, a first and a last day. */
function Ranges<T extends { name: string; start: string; end: string }>({ list, what, placeholder, onChange, extra }: { list: T[]; what: string; placeholder: string; onChange: (l: T[]) => void; extra?: (x: T, i: number) => ReactNode }) {
  return (
    <ul className="space-y-3">
      {list.map((x, i) => (
        <li key={i} className="flex flex-wrap items-end gap-2">
          <label className="min-w-40 flex-1 text-xs">
            Name
            <input className="input mt-1" maxLength={100} placeholder={placeholder} value={x.name} onChange={(e) => onChange(replaced(list, i, { name: e.target.value } as Partial<T>))} />
          </label>
          <label className="text-xs">
            First day
            {/* One day is the usual holiday, so the last day follows the first until it is given. */}
            <input type="date" className="input mt-1" value={x.start} onChange={(e) => onChange(replaced(list, i, { start: e.target.value, ...(what === "holiday" && (!x.end || x.end === x.start) ? { end: e.target.value } : {}) } as Partial<T>))} />
          </label>
          <label className="text-xs">
            Last day
            <input type="date" className="input mt-1" min={x.start || undefined} value={x.end} onChange={(e) => onChange(replaced(list, i, { end: e.target.value } as Partial<T>))} />
          </label>
          {extra?.(x, i)}
          <button type="button" className="btn-ghost px-2" aria-label={`Remove ${what} ${x.name || i + 1}`} onClick={() => onChange(without(list, i))}>
            <Trash2 className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function DatesPage({ info }: { info: TimetableInfo }) {
  const model = useModel().data?.model;
  if (!model) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  }
  if (!datesSupported(model)) {
    return (
      <Alert tone="info" title="Not supported yet in block planning">
        In this mode FET's days are teachers rather than days of the week, so they can't be put on dates.
      </Alert>
    );
  }
  return <DatesForm info={info} model={model} />;
}

function DatesForm({ info, model }: { info: TimetableInfo; model: DatedModel }) {
  const { org, tt } = useTimetableIds();
  const can = useCanEdit();
  const qc = useQueryClient();
  const kept = useMemo(() => (info.calendar ? fitCalendar(info.calendar, model) : { calendar: { ...startingCalendar(model), timeZone: HERE }, unknown: [] }), [info.calendar, model]);
  // What is being typed, with the version it was started from; null while nothing has been changed, so that others' changes show.
  const [draft, setDraft] = useState<{ version: number; calendar: Calendar } | null>(null);
  const c = draft?.calendar ?? kept.calendar;
  const save = useMutation({
    mutationFn: (calendar: Calendar | null) => api.put(`/orgs/${org}/timetables/${tt}/calendar`, { version: draft?.version ?? info.calendarVersion, calendar }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
      setDraft(null);
      setRemoving(false);
    },
    // Someone else's newer dates are what to go back to.
    onError: () => qc.invalidateQueries({ queryKey: ["timetable", org, tt] }),
  });
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  const set = (change: Partial<Calendar>) => {
    save.reset();
    setDraft({ version: draft?.version ?? info.calendarVersion, calendar: { ...c, ...change } });
  };
  useEffect(() => {
    if (!draft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft]);
  const problem = calendarProblem(c, model);
  const weeks = weeksIn(c);
  const saved = save.isSuccess && !draft;
  const needs = feedNeeds(c, model.mode) ?? [];
  const suggested = useMemo(() => suggestDays(model), [model]);
  const undated = needs.includes("weekdays");
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Term dates</h2>
        <p className="muted mt-1 max-w-3xl text-sm">
          Your timetable is {weeks > 1 ? `${weeks} weeks that repeat` : "one week that repeats"}. Say when school is open, and you can see any week of the year with its dates. These dates don't change
          how lessons are placed. Anyone with this timetable's published link sees them too.
        </p>
      </div>
      {kept.unknown.length > 0 && info.calendar && (
        <Alert tone="warning" title="The timetable's days or hours have changed">
          Check these below: {kept.unknown.slice(0, 10).join(", ")}
          {kept.unknown.length > 10 ? ` and ${kept.unknown.length - 10} more` : ""}. Until then they are left out of the dated weeks, or have no times.
        </Alert>
      )}
      <Modal open={removing} onOpenChange={setRemoving} title="Remove the dates?" description="The terms, holidays and lesson times go, here and on the published link. The timetable itself stays as it is.">
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => setRemoving(false)}>
            Cancel
          </button>
          <button type="button" className="btn-danger" disabled={save.isPending} onClick={() => save.mutate(null)}>
            Remove dates
          </button>
        </div>
      </Modal>
      <form
        className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (!problem) save.mutate(c, { onSuccess: () => setTried(false) });
        }}
      >
        <fieldset disabled={!can} className="min-w-0 space-y-4">
          <Section title="Terms" text="The first and last day of each term or semester, with lessons on both.">
            <Ranges
              list={c.terms}
              what="term"
              placeholder="Autumn term"
              onChange={(terms) => set({ terms })}
              extra={(t, i) =>
                weeks > 1 && (
                  <label className="text-xs">
                    Starts with
                    <select className="input mt-1" value={t.firstWeek ?? ""} onChange={(e) => set({ terms: replaced(c.terms, i, { firstWeek: e.target.value === "" ? null : Number(e.target.value) }) })}>
                      <option value="">{i === 0 ? "Week A" : "The next week"}</option>
                      {Array.from({ length: weeks }, (_, w) => w).slice(i === 0 ? 1 : 0).map((w) => (
                        <option key={w} value={w}>
                          Week {weekLetter(w)}
                        </option>
                      ))}
                    </select>
                  </label>
                )
              }
            />
            {can && (
              <button type="button" className="btn-secondary mt-3" onClick={() => set({ terms: [...c.terms, { name: `Term ${c.terms.length + 1}`, start: "", end: "", firstWeek: null }] })}>
                <Plus className="size-4" /> Add a term
              </button>
            )}
          </Section>
          <Section title="Holidays and closed days" text="Days within a term with no lessons, such as half-term, public holidays and training days. The gaps between terms need no entry.">
            <Ranges list={c.closed} what="holiday" placeholder="Half-term" onChange={(closed) => set({ closed })} />
            {can && (
              <button type="button" className="btn-secondary mt-3" onClick={() => set({ closed: [...c.closed, { name: "", start: "", end: "" }] })}>
                <Plus className="size-4" /> Add a holiday
              </button>
            )}
          </Section>
          <Section title="Days of the week" text={<>Which weekday each of the timetable's days is. {weeks > 1 ? "Weeks take turns; a week that is all holiday isn't counted." : "If the timetable covers two weeks, put the second one in week B."}</>}>
            {undated && (
              <div className="mb-4">
                <Alert tone="warning" title="None of these days has a weekday yet">
                  Until they do, no lesson has a date.
                  {suggested && can && (
                    <>
                      {" "}
                      From their names, they may be {weeksIn({ ...c, days: suggested })} weeks of {plural(suggested.filter((d) => d.week === 0).length, "day")}, from Monday to {WEEKDAYS[suggested[suggested.length - 1].weekday!]}. If your days carry on over the weekend instead, that isn't supported yet.
                      <button type="button" className="btn-secondary mt-2 flex" onClick={() => set({ days: suggested.map((d, i) => ({ ...d, bell: c.days[i].bell })) })}>
                        Fill in Monday to {WEEKDAYS[suggested[suggested.length - 1].weekday!]}
                      </button>
                    </>
                  )}
                </Alert>
              </div>
            )}
            <div className="max-h-96 overflow-y-auto" tabIndex={0} role="region" aria-label="Days of the week">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs">
                    <th className="pb-2 font-medium">Day</th>
                    <th className="pb-2 font-medium">Weekday</th>
                    <th className="pb-2 font-medium">Week</th>
                    {c.bells.length > 1 && <th className="pb-2 font-medium">Lesson times</th>}
                  </tr>
                </thead>
                <tbody>
                  {c.days.map((d, i) => {
                    const label = model.days[i].longName || d.name;
                    return (
                      <tr key={d.name}>
                        <td className="py-1 pr-3">{label}</td>
                        <td className="py-1 pr-2">
                          <select className="input py-1.5" aria-label={`Weekday of ${label}`} value={d.weekday ?? ""} onChange={(e) => set({ days: replaced(c.days, i, { weekday: e.target.value === "" ? null : Number(e.target.value) }) })}>
                            <option value="">Not on a weekday</option>
                            {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                              <option key={w} value={w}>
                                {WEEKDAYS[w]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1 pr-2">
                          <select className="input py-1.5" aria-label={`Week of ${label}`} value={d.week} onChange={(e) => set({ days: replaced(c.days, i, { week: Number(e.target.value) }) })}>
                            {Array.from({ length: Math.min(MAX_WEEKS, Math.max(weeks, d.week + 1) + 1) }, (_, w) => (
                              <option key={w} value={w}>
                                {weekLetter(w)}
                              </option>
                            ))}
                          </select>
                        </td>
                        {c.bells.length > 1 && (
                          <td className="py-1">
                            <select className="input py-1.5" aria-label={`Lesson times of ${label}`} value={d.bell} onChange={(e) => set({ days: replaced(c.days, i, { bell: Number(e.target.value) }) })}>
                              {c.bells.map((b, k) => (
                                <option key={k} value={k}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
          <Section title="Lesson times" text="Optional: when each hour of the timetable starts and ends. Add a second list if some days run to other times, such as a short Friday.">
            <div className="grid gap-6 md:grid-cols-2">
              {c.bells.map((b, k) => (
                <div key={k} className="min-w-0">
                  {c.bells.length > 1 && (
                    <div className="mb-2 flex gap-2">
                      <input className="input py-1.5" aria-label={`Name of lesson times ${k + 1}`} maxLength={100} value={b.name} onChange={(e) => set({ bells: replaced(c.bells, k, { name: e.target.value }) })} />
                      <button
                        type="button"
                        className="btn-ghost px-2"
                        aria-label={`Remove lesson times ${b.name}`}
                        // The days that followed it go back to the first list.
                        onClick={() => set({ bells: without(c.bells, k), days: c.days.map((d) => ({ ...d, bell: d.bell === k ? 0 : d.bell > k ? d.bell - 1 : d.bell })) })}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  )}
                  <ul className="max-h-96 space-y-1.5 overflow-y-auto">
                    {b.hours.map((h, i) => {
                      const label = `${model.hours[i].longName || h.name}${c.bells.length > 1 ? ` in ${b.name}` : ""}`;
                      const hour = (change: Partial<typeof h>) => set({ bells: replaced(c.bells, k, { hours: replaced(b.hours, i, change) }) });
                      return (
                        <li key={h.name} className="grid grid-cols-[minmax(0,1fr)_7.5rem_7.5rem] items-center gap-2 text-sm">
                          <span className="truncate">{model.hours[i].longName || h.name}</span>
                          <input type="time" className="input py-1.5" aria-label={`Start of ${label}`} value={h.start} onChange={(e) => hour({ start: e.target.value })} />
                          <input type="time" className="input py-1.5" aria-label={`End of ${label}`} value={h.end} onChange={(e) => hour({ end: e.target.value })} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            {can && c.bells.length < 20 && (
              <button type="button" className="btn-secondary mt-4" onClick={() => set({ bells: [...c.bells, { ...structuredClone(c.bells[0]), name: `Other times ${c.bells.length}` }] })}>
                <Plus className="size-4" /> Add other times for some days
              </button>
            )}
            <label className="mt-5 block max-w-sm text-sm">
              Time zone of the school
              <select className="input mt-1" value={c.timeZone ?? ""} onChange={(e) => set({ timeZone: e.target.value || undefined })}>
                <option value="">Not given</option>
                {zones(c.timeZone).map((z) => (
                  <option key={z} value={z}>
                    {z.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
              <span className="muted mt-1 block text-xs">Needed for staff to add their lessons to Google Calendar, Outlook or their phone, from the published link.</span>
            </label>
          </Section>
        </fieldset>
        <div className="space-y-4 xl:sticky xl:top-20">
          {can && (
            <div className="card space-y-3 p-4">
              {needs.length > 0 && (info.calendar || draft) && (
                <Alert tone="info" title="Still missing">
                  {needs.includes("terms") || undated ? "To show dates" : "For staff to add their lessons to their own calendars"}, this timetable needs {needsText(needs.includes("terms") || undated ? needs.filter((n) => n !== "timeZone") : needs)}.
                  {needs.length > 1 && needs.includes("timeZone") ? " Staff's own calendars need the school's time zone too." : ""}
                </Alert>
              )}
              {tried && problem && <Alert tone="error">{problem}</Alert>}
              {save.error && <Alert tone="error">{(save.error as Error).message}</Alert>}
              {saved && info.calendar && (
                <Alert tone="success">
                  Saved.{" "}
                  <Link className="font-medium underline" to="../view" relative="path">
                    See the timetable
                  </Link>
                </Alert>
              )}
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" disabled={save.isPending || (!draft && !!info.calendar && !kept.unknown.length)}>
                  {save.isPending && <Spinner className="size-4 text-white" />} Save dates
                </button>
                {draft && (
                  <button type="button" className="btn-secondary" onClick={() => (save.reset(), setTried(false), setDraft(null))}>
                    Undo changes
                  </button>
                )}
                {info.calendar && !draft && (
                  <button type="button" className="btn-ghost" disabled={save.isPending} onClick={() => setRemoving(true)}>
                    <Trash2 className="size-4" /> Remove dates
                  </button>
                )}
              </div>
            </div>
          )}
          <Year c={c} model={model} />
          {info.calendar && !draft && (
            <Link className="btn-secondary w-full" to="../view" relative="path">
              See the timetable <ArrowRight className="size-4" />
            </Link>
          )}
        </div>
      </form>
    </div>
  );
}

/** What the dates come to: the school days of each term by weekday, and the year month by month. */
function Year({ c, model }: { c: Calendar; model: DatedModel }) {
  const { counts, days, months, weekdays, first } = useMemo(() => {
    const weeks = schoolWeeks(c, model);
    const days = new Map<string, { week: number; closed: string | null }>();
    for (const w of weeks) for (const d of w.days) days.set(d.date, { week: w.week, closed: d.closed });
    const terms = c.terms.filter((t) => isDate(t.start) && isDate(t.end));
    const from = terms.map((t) => t.start).sort()[0];
    const to = terms.map((t) => t.end).sort().at(-1);
    const months: string[] = [];
    if (weeks.length) for (let m = from.slice(0, 7); m <= to!.slice(0, 7); m = addDays(m + "-28", 7).slice(0, 7)) months.push(m);
    const first = c.days.find((d) => d.weekday !== null)?.weekday ?? 1;
    const taught = new Set(c.days.map((d) => d.weekday));
    return { counts: weeks.length ? countDays(c, model) : [], days, months, weekdays: Array.from({ length: 7 }, (_, i) => (first + i) % 7).filter((w) => taught.has(w)), first };
  }, [c, model]);
  if (!counts.length) {
    return (
      <div className="card p-4 text-sm">
        <h3 className="font-semibold">Your year</h3>
        <p className="muted mt-1">{c.terms.length && !c.days.some((d) => d.weekday !== null) ? "Give the days their weekdays to see the school days here." : "Add a term to see its school days here."}</p>
      </div>
    );
  }
  const closedOn = (date: string) => c.closed.find((x) => x.start <= date && date <= x.end)?.name;
  const inTerm = (date: string) => c.terms.some((t) => t.start <= date && date <= t.end);
  const many = weeksIn(c) > 1;
  return (
    <div className="card p-4 text-sm">
      <h3 className="font-semibold">Your year</h3>
      <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="School days in each term">
        <table className="w-full text-right text-xs tabular-nums">
          <thead>
            <tr>
              <th className="py-1 text-left font-medium">School days</th>
              {weekdays.map((w) => (
                <th key={w} className="px-1 py-1 font-medium">
                  <abbr title={WEEKDAYS[w]} className="no-underline">
                    {WEEKDAYS[w].slice(0, 3)}
                  </abbr>
                </th>
              ))}
              <th className="py-1 pl-1 font-medium">All</th>
            </tr>
          </thead>
          <tbody>
            {counts.map((x, i) => (
              <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                <th className="py-1.5 pr-2 text-left font-normal">
                  {x.term.name}
                  <span className="muted block">{plural(x.weeks, "week")}</span>
                </th>
                {weekdays.map((w) => (
                  <td key={w} className="px-1">
                    {x.byWeekday[w]}
                  </td>
                ))}
                <td className="pl-1 font-semibold">{x.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* The table above says the same in numbers, so the picture is left out for screen readers. */}
      <div aria-hidden className="mt-4 grid max-h-[28rem] grid-cols-2 gap-x-5 gap-y-4 overflow-y-auto">
        {months.map((m) => {
          const start = m + "-01";
          const lead = (weekdayOf(start) - first + 7) % 7;
          const length = Number(addDays(addDays(m + "-28", 7).slice(0, 7) + "-01", -1).slice(8));
          return (
            <div key={m}>
              <div className="mb-1 text-xs font-medium">{showDate(start, { month: "long", year: "numeric" })}</div>
              <div className="grid grid-cols-7 gap-0.5 text-center text-[0.6rem] leading-4">
                {Array.from({ length: lead }, (_, i) => (
                  <span key={"b" + i} />
                ))}
                {Array.from({ length }, (_, i) => {
                  const date = addDays(start, i);
                  const d = days.get(date);
                  const school = d && d.closed === null;
                  const shut = closedOn(date) && inTerm(date) ? closedOn(date) : undefined;
                  return (
                    <span
                      key={date}
                      title={school ? (many ? `Week ${weekLetter(d.week)}` : "School day") : shut}
                      className={clsx("rounded-sm", school ? (d.week % 2 ? "bg-accent-100 text-accent-700 dark:bg-accent-500/40 dark:text-white" : "bg-accent-600 text-white") : shut ? "bg-amber-200 text-amber-950 dark:bg-amber-800 dark:text-amber-50" : "text-slate-500 dark:text-slate-400")}
                    >
                      {i + 1}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted mt-3 text-xs">{many ? "Blue days have lessons, dark in week A and pale in week B." : "Blue days have lessons."} Yellow days are holidays.</p>
    </div>
  );
}
