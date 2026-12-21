import { clsx } from "clsx";
import { Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, type ConstraintTypeInfo, type FetModel } from "../../api";
import { Spinner } from "../../components/ui";
import { hueOf, useModel, type ModelResponse } from "../../useTimetable";

interface Column<T> {
  label: string;
  value: (row: T) => ReactNode;
  /** Text for searching and sorting. */
  text?: (row: T) => string;
  className?: string;
}

function DataTable<T>({ rows, columns, empty, title, note }: { rows: T[]; columns: Column<T>[]; empty: string; title: string; note?: ReactNode }) {
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(300);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = useMemo(
    () => (words.length ? rows.filter((r) => { const hay = columns.map((c) => (c.text ? c.text(r) : String(c.value(r) ?? ""))).join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); }) : rows),
    [rows, q],
  );
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="muted text-xs">
            {filtered.length === rows.length ? `${rows.length.toLocaleString()} in all` : `${filtered.length.toLocaleString()} of ${rows.length.toLocaleString()}`}
            {note ? <> · {note}</> : null}
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <input className="input pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${title.toLowerCase()}`} />
        </div>
      </div>
      {!rows.length ? (
        <p className="muted px-4 py-10 text-center text-sm">{empty}</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto" tabIndex={0} role="region" aria-label={title}>
          <table className="table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.label} className={c.className}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((r, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.label} className={c.className}>
                      {c.value(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length > limit && (
            <div className="p-3 text-center">
              <button className="btn-secondary" onClick={() => setLimit(limit + 1000)}>
                Show more ({(filtered.length - limit).toLocaleString()} left)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const Chips = ({ items, tone }: { items: string[]; tone?: boolean }) => (
  <div className="flex flex-wrap gap-1">
    {items.map((t) => (
      <span key={t} className={clsx("badge", tone ? "" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200")} style={tone ? { background: `oklch(0.94 0.05 ${hueOf(t)})`, color: `oklch(0.35 0.09 ${hueOf(t)})` } : undefined}>
        {t}
      </span>
    ))}
  </div>
);

const Bool = ({ v }: { v: boolean }) => <span className={clsx("badge", v ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-100" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")}>{v ? "Yes" : "No"}</span>;

export function DataPage() {
  const { section } = useParams();
  const model = useModel();
  const schema = useQuery({ queryKey: ["schema"], queryFn: () => api.get<ConstraintTypeInfo[]>("/schema"), staleTime: Infinity });
  if (!model.data) return <div className="grid place-items-center py-20">{model.isLoading ? <Spinner /> : null}</div>;
  return <Section section={section!} data={model.data} types={schema.data ?? []} />;
}

function Section({ section, data, types }: { section: string; data: ModelResponse; types: ConstraintTypeInfo[] }) {
  const m: FetModel = data.model;
  const basics = [{ label: "Name", value: (r: { name: string }) => <span className="font-medium">{r.name}</span>, text: (r: { name: string }) => r.name }];
  const long = { label: "Long name", value: (r: { longName: string }) => r.longName };
  const code = { label: "Code", value: (r: { code: string }) => r.code };
  const comments = { label: "Comments", value: (r: { comments: string }) => <span className="muted">{r.comments}</span> };
  switch (section) {
    case "time":
      return (
        <div className="grid gap-6 md:grid-cols-2">
          <DataTable title="Days" rows={m.days} empty="No days" columns={[{ label: "#", value: (_r) => "", className: "hidden" }, ...basics, long]} note={m.mode === "Mornings_Afternoons" ? "each day is half a day" : undefined} />
          <DataTable title="Hours" rows={m.hours} empty="No hours" columns={[...basics, long]} />
        </div>
      );
    case "subjects":
      return <DataTable title="Subjects" rows={m.subjects} empty="No subjects" columns={[{ ...basics[0], value: (r) => <Chips items={[r.name]} tone /> }, long, code, comments]} />;
    case "tags":
      return <DataTable title="Activity tags" rows={m.activityTags} empty="No activity tags" columns={[...basics, long, code, { label: "Printable", value: (r) => <Bool v={r.printable} /> }, comments]} />;
    case "teachers":
      return (
        <DataTable
          title="Teachers"
          rows={m.teachers}
          empty="No teachers"
          columns={[...basics, long, code, { label: "Target hours", value: (r) => r.target || "" }, { label: "Qualified subjects", value: (r) => <Chips items={r.qualified} />, text: (r) => r.qualified.join(" ") }, comments]}
        />
      );
    case "students": {
      const kinds = ["Year", "Group", "Subgroup"];
      return (
        <DataTable
          title="Students: years, groups and subgroups"
          rows={m.studentsSets}
          empty="No students"
          columns={[
            { label: "Kind", value: (r) => <span className="badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{kinds[r.level]}</span>, text: (r) => kinds[r.level] },
            ...basics,
            long,
            { label: "Students", value: (r) => r.number },
            { label: m.studentsSets.some((s) => s.level === 0) ? "Made of" : "", value: (r) => <Chips items={r.below} />, text: (r) => r.below.join(" ") },
            comments,
          ]}
        />
      );
    }
    case "rooms":
      return (
        <div className="space-y-6">
          <DataTable
            title="Rooms"
            rows={m.rooms}
            empty="No rooms"
            columns={[...basics, long, { label: "Building", value: (r) => r.building }, { label: "Capacity", value: (r) => (r.capacity === 30000 ? "any" : r.capacity) }, { label: "Virtual", value: (r) => (r.virtual ? <span title={r.sets.map((s) => s.join(" or ")).join("; ")}>{r.sets.length} sets of real rooms</span> : "") }, comments]}
          />
          <DataTable title="Buildings" rows={m.buildings} empty="No buildings" columns={[...basics, long, code, comments]} />
        </div>
      );
    case "activities":
      return (
        <DataTable
          title="Activities"
          rows={m.activities}
          empty="No activities"
          columns={[
            { label: "Id", value: (r) => <span className="tabular-nums">{r.id}</span>, text: (r) => String(r.id) },
            { label: "Subject", value: (r) => <Chips items={[r.subject]} tone />, text: (r) => r.subject },
            { label: "Teachers", value: (r) => r.teachers.join(", ") },
            { label: "Students", value: (r) => r.students.join(", ") },
            { label: "Tags", value: (r) => <Chips items={r.tags} />, text: (r) => r.tags.join(" ") },
            { label: "Duration", value: (r) => (r.duration === r.totalDuration ? r.duration : `${r.duration} of ${r.totalDuration}`), text: () => "" },
            { label: "Active", value: (r) => <Bool v={r.active} />, text: (r) => (r.active ? "" : "inactive") },
          ]}
        />
      );
    case "time-constraints":
    case "space-constraints": {
      const space = section === "space-constraints";
      const list = space ? m.spaceConstraints : m.timeConstraints;
      const desc = space ? data.descriptions.space : data.descriptions.time;
      const byName = new Map(types.map((t) => [t.name, t]));
      const rows = list.map((c, i) => ({ c, d: desc[i], t: byName.get(c.type) }));
      return (
        <DataTable
          title={space ? "Space constraints" : "Time constraints"}
          rows={rows}
          empty="No constraints"
          columns={[
            { label: "Kind", value: (r) => <span className="font-medium">{r.t?.label ?? r.c.type}</span>, text: (r) => r.t?.label ?? r.c.type },
            { label: "Weight", value: (r) => <span className="tabular-nums">{r.c.weight}%</span>, text: () => "" },
            { label: "As FET describes it", value: (r) => <span className="muted">{r.d}</span>, text: (r) => r.d },
            { label: "Active", value: (r) => <Bool v={r.c.active} />, text: () => "" },
          ]}
        />
      );
    }
  }
  return null;
}
