// FET's statistics (src/translator/statistics.ts): each teacher's, students set's and subject's number of active activities and
// hours a week, to check the data before generating. Teachers are compared with their target number of hours, as FET's dialog
// highlights those not at it.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { studentsStats, subjectStats, teacherStats } from "../../../../src/translator/statistics";
import { Spinner } from "../../components/ui";
import { useModel } from "../../useTimetable";

type Tab = "teachers" | "students" | "subjects";
const TABS: { id: Tab; label: string }[] = [
  { id: "teachers", label: "Teachers" },
  { id: "students", label: "Students" },
  { id: "subjects", label: "Subjects" },
];

function Target({ hours, target }: { hours: number; target: number }) {
  if (!target) return <span className="muted">none set</span>;
  if (hours === target) return <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100">{target}, met</span>;
  const d = hours - target;
  return (
    <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
      {target}, {Math.abs(d)} {d < 0 ? "short" : "over"}
    </span>
  );
}

export function StatisticsPage() {
  const model = useModel();
  const [tab, setTab] = useState<Tab>("teachers");
  const [offTarget, setOffTarget] = useState(false);
  const m = model.data?.model;
  const stats = useMemo(() => (m ? { teachers: teacherStats(m), students: studentsStats(m), subjects: subjectStats(m) } : null), [m]);
  if (!stats) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner />
      </div>
    );
  }
  const teachers = offTarget ? stats.teachers.filter((t) => t.hours !== t.target) : stats.teachers;
  const total = (xs: { activities: number; hours: number }[]) => xs.reduce((s, x) => ({ activities: s.activities + x.activities, hours: s.hours + x.hours }), { activities: 0, hours: 0 });
  const empty = (what: string) => <p className="muted px-4 py-10 text-center text-sm">No {what} yet.</p>;
  return (
    <div className="space-y-4">
      <p className="muted max-w-3xl text-sm">
        How many lessons each teacher, class and subject has in a week, counting only active activities, as FET's statistics do. A lesson that lasts two hours counts as one
        lesson and two hours. A class also counts the lessons of the year or group it belongs to, and of its own groups.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm dark:border-slate-700 dark:bg-slate-900" role="tablist" aria-label="Statistics of">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={clsx("rounded-md px-3 py-1.5 text-sm font-medium", tab === t.id ? "bg-accent-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === "teachers" && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={offTarget} onChange={(e) => setOffTarget(e.target.checked)} /> Only teachers not at their target
          </label>
        )}
      </div>
      <div className="card overflow-hidden">
        <div className="max-h-[70vh] overflow-auto" tabIndex={0} role="region" aria-label={`Statistics of ${tab}`}>
          {tab === "teachers" &&
            (stats.teachers.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Teacher</th>
                    <th className="text-right">Lessons</th>
                    <th className="text-right">Hours</th>
                    <th>Target hours</th>
                  </tr>
                </thead>
                <tbody>
                  {teachers.map((t) => (
                    <tr key={t.name}>
                      <td className="font-medium">{t.name}</td>
                      <td className="text-right tabular-nums">{t.activities}</td>
                      <td className="text-right tabular-nums">{t.hours}</td>
                      <td>
                        <Target hours={t.hours} target={t.target} />
                      </td>
                    </tr>
                  ))}
                  {!teachers.length && (
                    <tr>
                      <td colSpan={4} className="muted py-6 text-center">
                        Every teacher is at their target.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              empty("teachers")
            ))}
          {tab === "students" &&
            (stats.students.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Students set</th>
                    <th className="text-right">Lessons</th>
                    <th className="text-right">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.students.map((s) => (
                    <tr key={s.name}>
                      <td className={clsx(s.level === 0 && "font-semibold", s.level === 1 && "pl-8", s.level === 2 && "pl-14")}>
                        {s.name} <span className="muted text-xs">{["year", "group", "subgroup"][s.level]}</span>
                      </td>
                      <td className="text-right tabular-nums">{s.activities}</td>
                      <td className="text-right tabular-nums">{s.hours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              empty("students")
            ))}
          {tab === "subjects" &&
            (stats.subjects.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th className="text-right">Lessons</th>
                    <th className="text-right">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.subjects.map((s) => (
                    <tr key={s.name}>
                      <td className="font-medium">{s.name}</td>
                      <td className="text-right tabular-nums">{s.activities}</td>
                      <td className="text-right tabular-nums">{s.hours}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td>All subjects</td>
                    <td className="text-right tabular-nums">{total(stats.subjects).activities}</td>
                    <td className="text-right tabular-nums">{total(stats.subjects).hours}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              empty("subjects")
            ))}
        </div>
      </div>
    </div>
  );
}
