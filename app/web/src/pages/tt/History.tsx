// Every revision of a timetable: who made it and what changed, compared with the one before; any of them can be restored, as a new
// revision, so nothing is lost.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Where } from "../../../../src/edit/planning";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { useState } from "react";
import { api, type Revision, type SectionDiff } from "../../api";
import { Alert, Spinner, timeAgo } from "../../components/ui";
import { useCanEdit } from "../../edit";
import { IMPORT_LABELS } from "../../../../src/edit/importcsv-format";
import { useTimetableIds, useTimetableInfo } from "../../useTimetable";

const WHAT: Record<string, string> = { subject: "subject", tag: "activity tag", teacher: "teacher", students: "year" };

/** An edit in words. */
export function describeEdit(e: Revision["edit"]): string {
  const s = (k: string) => String(e[k] ?? "");
  switch (e.op) {
    case "general":
      return "Changed the institution's name and comments";
    case "add":
      return `Added ${WHAT[s("what")] ?? s("what")} ${s("name")}`;
    case "addGroup":
      return `Added group ${s("name")} to ${s("year")}`;
    case "addSubgroup":
      return `Added subgroup ${s("name")} to ${s("group")}`;
    case "rename":
      return `Renamed ${s("name")} to ${s("newName")}`;
    case "remove":
      return `Removed ${WHAT[s("what")] ?? s("what")} ${s("name")}`;
    case "removeStudents":
      return s("subgroup") ? `Removed subgroup ${s("subgroup")} from ${s("group")}` : s("group") ? `Removed group ${s("group")} from ${s("year")}` : `Removed year ${s("year")}`;
    case "addActivity":
      return e.split && (e.split as { parts: unknown[] }).parts.length > 1 ? `Added an activity of ${(e.split as { parts: unknown[] }).parts.length} lessons a week` : "Added an activity";
    case "changeActivity":
      return `Changed activity ${s("id")}`;
    case "removeActivity":
      return `Removed activity ${s("id")}`;
    case "addConstraint":
      return `Added a ${e.space ? "space" : "time"} constraint`;
    case "teacherTimes":
      return `Changed the unavailable times of ${s("teacher")}`;
    case "keepApart":
      return `Kept ${(e.teachers as string[]).join(" and ")} from working at the same time`;
    case "oneShift":
      return `Gave ${(e.teachers as string[]).length === 1 ? (e.teachers as string[])[0] : `${(e.teachers as string[]).length} teachers`} one shift a day at most`;
    case "allWishes":
      return e.active ? "Turned on every teacher's wishes" : "Turned off every teacher's wishes";
    case "teacherOptions": {
      const n = (e.ids as unknown[]).length;
      const who = e.options as string[];
      return who.length ? `Listed ${who.length} possible teachers for ${n === 1 ? "an activity" : `${n} activities`}` : `Took away the possible teachers of ${n === 1 ? "an activity" : `${n} activities`}`;
    }
    case "shareTeachers":
      return `Shared out the teachers of ${(e.given as unknown[]).length === 1 ? "one activity" : `${(e.given as unknown[]).length} activities`}`;
    case "addConstraintForEach":
      return `Added a ${e.space ? "space" : "time"} constraint for each of ${(e.names as string[]).length}`;
    case "changeConstraint":
      return `Changed a ${e.space ? "space" : "time"} constraint`;
    case "removeConstraint":
      return `Removed a ${e.space ? "space" : "time"} constraint`;
    case "details":
      return `Changed the details of ${WHAT[s("what")] ?? s("what")} ${s("name")}`;
    case "tagPrintable":
      return `Made activity tag ${s("name")} ${e.printable ? "printable" : "not printable"}`;
    case "teacherTarget":
      return `Set ${s("name")}'s target to ${s("target")} hours`;
    case "teacherSubjects":
      return `Changed the subjects ${s("name")} can teach`;
    case "studentsNumber":
      return `Set the number of students of ${s("name")} to ${s("number")}`;
    case "addBuilding":
      return `Added building ${s("name")}`;
    case "renameBuilding":
      return `Renamed building ${s("name")} to ${s("newName")}`;
    case "removeBuilding":
      return `Removed building ${s("name")}`;
    case "addRoom":
      return `Added room ${s("name")}`;
    case "changeRoom":
      return s("name") === s("newName") ? `Changed room ${s("name")}` : `Changed room ${s("name")}, now ${s("newName")}`;
    case "removeRoom":
      return `Removed room ${s("name")}`;
    case "roomVirtual":
      return `Set the real rooms of virtual room ${s("name")}`;
    case "roomReal":
      return `Made ${s("name")} a real room`;
    case "timeNames":
      return "Changed the days and hours";
    case "lock": {
      const what = e.time && e.space ? "time and room" : e.time ? "time" : "room";
      return `Locked or unlocked the ${what} of activity ${String((e.lesson as { id?: number } | undefined)?.id ?? "")}`;
    }
    case "move":
      return e.to ? `Moved activity ${s("id")} and locked it there` : `Unlocked the time of activity ${s("id")}`;
    case "pupils":
      return `Changed the pupils of ${s("year")} (${s("pupils")} now)`;
    case "keepTimetable":
      return `Kept the timetable generated from revision ${s("revision")}, every activity locked in its place`;
    case "restore":
      return `Restored revision ${s("number")}`;
    case "initialOrder": {
      const c = e.change as { action: string; at?: number; ids?: number[]; up?: boolean; active?: boolean };
      const n = (c.at ?? 0) + 1;
      if (c.action === "add") return `Added a generation order item: activities ${c.ids?.join(", ")}`;
      if (c.action === "change") return `Changed generation order item ${n}: activities ${c.ids?.join(", ")}`;
      if (c.action === "remove") return `Removed generation order item ${n}`;
      if (c.action === "move") return `Moved generation order item ${n} ${c.up ? "up" : "down"}`;
      if (c.action === "active") return `Made generation order item ${n} ${c.active ? "active" : "inactive"}`;
      return `Changed the comments of generation order item ${n}`;
    }
    case "spread":
      return `Spread the split lessons over the week (all parts on different days at ${s("weight")}%${e.two ? `, 2 parts 2 days apart at ${s("weight2")}%` : ""}${e.three ? `, 3 parts not on 3 days in a row at ${s("weight3")}%` : ""})`;
    case "removeRedundant":
      return "Removed the redundant min days constraints, by making their weight 0%";
    case "divideYear": {
      const n = (e.categories as string[][] | undefined)?.length ?? 0;
      return n ? `Divided year ${s("year")} into groups by ${n === 1 ? "one category" : `${n} categories`}` : `Took the groups out of year ${s("year")}`;
    }
    case "lockMany":
    case "unlockMany": {
      const w = e.which as { kind: string; days?: number[]; tag?: string };
      const what = e.time && e.space ? "times and rooms" : e.time ? "times" : "rooms";
      const of = w.kind === "days" ? ` on ${w.days?.length === 1 ? "one day" : `${w.days?.length} days`}` : w.kind === "tag" ? ` with the tag ${w.tag}` : "";
      if (w.kind === "filter") return `${e.op === "lockMany" ? "Locked" : "Unlocked"} the ${what} of the lessons an advanced filter picks`;
      if (w.kind === "endOfDay") return `${e.op === "lockMany" ? "Locked" : "Unlocked"} the ${what} of the last lessons of the students' days`;
      return `${e.op === "lockMany" ? "Locked" : "Unlocked"} the ${what} of the lessons${of || " of the whole timetable"}`;
    }
    case "planning": {
      const p = e.plan as { action: string; where?: Where; a?: Where; b?: Where; teacher?: string; other?: string };
      const w = (x?: Where) => (x ? (x.teacher ?? [x.students, x.subject].filter(Boolean).join(" ")) : "");
      switch (p.action) {
        case "delete":
          return `Activity planning: deleted the activities of ${w(p.where)}`;
        case "changeTeacher":
          return `Activity planning: gave the activities of ${w(p.where)} the teacher ${p.teacher}`;
        case "swapTeachers":
          return `Activity planning: swapped the teachers of ${w(p.a)} and ${w(p.b)}`;
        case "swapStudents":
          return `Activity planning: swapped the students of ${w(p.a)} and ${w(p.b)}`;
        case "swapTeacher":
          return `Activity planning: swapped the activities of the teachers ${p.teacher} and ${p.other}`;
        default:
          return "Activity planning: deleted all the activities";
      }
    }
    case "importCsv":
      return `Imported ${IMPORT_LABELS[e.kind as keyof typeof IMPORT_LABELS] ?? "data"} from ${s("file") || "a CSV file"}`;
    case "unlockAll":
      return `Unlocked every lesson's ${e.time && e.space ? "time and room" : e.time ? "time" : "room"}`;
    default:
      if (e.kind === "copy") return `Copied from ${s("name")}, revision ${s("revision")}${e.unlocked ? ", with every lesson unlocked" : ""}`;
      return e.kind === "example" ? "Imported from FET's examples" : `Imported ${String(e.fileName ?? "")}`.trim();
  }
}

function Changes({ from, to }: { from: number; to: number }) {
  const { org, tt } = useTimetableIds();
  const diff = useQuery({ queryKey: ["compare", org, tt, from, to], queryFn: () => api.get<SectionDiff[]>(`/orgs/${org}/timetables/${tt}/compare?from=${from}&to=${to}`), staleTime: Infinity });
  if (diff.isLoading) return <Spinner />;
  if (!diff.data?.length) return <p className="muted text-sm">No difference in the data.</p>;
  return (
    <div className="space-y-3">
      {diff.data.map((d) => (
        <div key={d.section}>
          <h4 className="text-sm font-semibold">{d.section}</h4>
          <ul className="mt-1 space-y-0.5 text-sm">
            {d.added.slice(0, 50).map((x, i) => (
              <li key={"a" + i} className="text-emerald-700 dark:text-emerald-300">
                + {x}
              </li>
            ))}
            {d.removed.slice(0, 50).map((x, i) => (
              <li key={"r" + i} className="text-rose-700 dark:text-rose-300">
                − {x}
              </li>
            ))}
            {d.changed.slice(0, 50).map((x, i) => (
              <li key={"c" + i} className="text-amber-800 dark:text-amber-200">
                ~ {x}
              </li>
            ))}
            {d.added.length + d.removed.length + d.changed.length > 150 && <li className="muted">and more</li>}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function HistoryPage() {
  const { org, tt } = useTimetableIds();
  const info = useTimetableInfo();
  const can = useCanEdit();
  const qc = useQueryClient();
  const [openAt, setOpenAt] = useState<number | null>(null);
  const list = useQuery({ queryKey: ["revisions", org, tt], queryFn: () => api.get<Revision[]>(`/orgs/${org}/timetables/${tt}/revisions`) });
  const restore = useMutation({
    mutationFn: (number: number) => api.post(`/orgs/${org}/timetables/${tt}/restore`, { number }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
      qc.invalidateQueries({ queryKey: ["revisions", org, tt] });
      qc.invalidateQueries({ queryKey: ["timetables", org] });
    },
  });
  if (list.isLoading) return <Spinner />;
  const head = info.data?.headRevision;
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <h2 className="font-semibold">History</h2>
        <p className="muted text-xs">Every change is kept. Restoring an earlier revision adds it again as the newest.</p>
      </div>
      {restore.error && (
        <div className="p-4">
          <Alert tone="error">{(restore.error as Error).message}</Alert>
        </div>
      )}
      <ol className="divide-y divide-slate-100 dark:divide-slate-800">
        {(list.data ?? []).map((r) => (
          <li key={r.number} className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-ghost -ml-2 p-1" onClick={() => setOpenAt(openAt === r.number ? null : r.number)} aria-expanded={openAt === r.number} aria-label={`What changed in revision ${r.number}`} disabled={r.number === 1}>
                {openAt === r.number ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              </button>
              <span className="badge bg-slate-100 text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-200">{r.number}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{describeEdit(r.edit)}</span>
              <span className="muted text-xs">
                {r.author ?? "someone"} · {timeAgo(r.createdAt)}
              </span>
              {r.number === head ? (
                <span className="badge bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">Current</span>
              ) : (
                can && (
                  <button className="btn-secondary py-1 text-xs" onClick={() => restore.mutate(r.number)} disabled={restore.isPending}>
                    <RotateCcw className="size-3.5" /> Restore
                  </button>
                )
              )}
            </div>
            {openAt === r.number && r.number > 1 && (
              <div className="mt-3 ml-9 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/40">
                <Changes from={r.number - 1} to={r.number} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
