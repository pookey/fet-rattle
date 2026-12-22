import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Pencil, BookMarked, Building2, CalendarClock, Clock, GraduationCap, Play, Shapes, Users } from "lucide-react";
import { Link } from "react-router";
import { api, type Job, type TimetableInfo } from "../../api";
import { MODE_NAMES, Stat, timeAgo } from "../../components/ui";
import { useEffect, useState } from "react";
import { EditDialog, TextField, useCanEdit } from "../../edit";
import { useModel, useTimetableIds } from "../../useTimetable";
import { OutcomeBadge } from "./Generate";

/** For a timetable that isn't ready to generate yet: what to add, in the order FET needs it, with what is done ticked. Hidden once
 * every step has something. */
function GettingStarted({ s, placed }: { s: TimetableInfo["summary"]; placed: boolean }) {
  const steps = [
    { done: s.days > 0 && s.hours > 0, to: "data/time", title: "Days and hours", text: `${s.days} days of ${s.hours} hours. Change them or their names.` },
    { done: s.subjects > 0, to: "data/subjects", title: "Subjects", text: "What is taught, such as Maths or Art." },
    { done: s.teachers > 0, to: "data/teachers", title: "Teachers", text: "Who teaches." },
    { done: s.studentsSets > 0, to: "data/students", title: "Students", text: "Years, and their classes or groups. Or add pupils one by one and let the app work out the groups." },
    { done: s.rooms > 0, to: "data/rooms", title: "Rooms", text: "Optional: without rooms, lessons get a time but no room.", optional: true },
    { done: s.activities > 0, to: "data/activities", title: "Activities", text: "Each subject with its teachers and students, and how many lessons a week." },
    { done: placed, to: "generate", title: "Generate", text: "FET places every lesson so that all the rules hold." },
  ];
  if (steps.slice(0, 6).every((x) => x.done || x.optional)) return null;
  const next = steps.find((x) => !x.done && !x.optional) ?? steps[steps.length - 1];
  return (
    <section className="card p-5" aria-labelledby="start-title">
      <h2 id="start-title" className="font-semibold">
        Getting started
      </h2>
      <p className="muted mt-1 text-sm">Add these in order. Next: {next.title.toLowerCase()}.</p>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((x, i) => (
          <li key={x.to}>
            <Link to={x.to} className={`flex h-full gap-3 rounded-lg border p-3 transition-colors hover:border-accent-300 dark:hover:border-accent-500/50 ${x === next ? "border-accent-300 bg-accent-50/60 dark:border-accent-500/50 dark:bg-accent-500/10" : "border-slate-200 dark:border-slate-700"}`}>
              <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${x.done ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}>
                {x.done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  {x.title}
                  <span className="sr-only">{x.done ? " (done)" : x.optional ? " (optional)" : ""}</span>
                </span>
                <span className="block text-xs text-slate-600 dark:text-slate-300">{x.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Overview({ info }: { info: TimetableInfo }) {
  const { org, tt } = useTimetableIds();
  const s = info.summary;
  const jobs = useQuery({ queryKey: ["jobs", org, tt], queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`) });
  const last = jobs.data?.[0];
  const model = useModel();
  const can = useCanEdit();
  const [editing, setEditing] = useState(false);
  const [institution, setInstitution] = useState("");
  const [comments, setComments] = useState("");
  useEffect(() => {
    if (editing && model.data) {
      setInstitution(model.data.model.institution);
      setComments(model.data.model.comments);
    }
  }, [editing]);
  return (
    <div className="space-y-6">
      <EditDialog open={editing} onOpenChange={setEditing} title="About this timetable" edit={() => ({ op: "general", institution, comments })}>
        <TextField id="institution" label="Institution" value={institution} onChange={setInstitution} autoFocus />
        <TextField id="comments" label="Comments" value={comments} onChange={setComments} multiline />
      </EditDialog>
      {can && <GettingStarted s={s} placed={!!last || s.placedInFile > 0} />}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat to="data/activities" label="Activities" value={s.activities} icon={<Shapes className="size-5" />} />
        <Stat to="data/teachers" label="Teachers" value={s.teachers} icon={<Users className="size-5" />} />
        <Stat to="data/students" label="Students sets" value={s.studentsSets} icon={<GraduationCap className="size-5" />} />
        <Stat to="data/subjects" label="Subjects" value={s.subjects} icon={<BookMarked className="size-5" />} />
        <Stat to="data/rooms" label="Rooms" value={s.rooms} icon={<Building2 className="size-5" />} />
        <Stat to="data/time" label="Days × hours" value={`${s.days} × ${s.hours}`} icon={<Clock className="size-5" />} />
        <Stat to="data/time-constraints" label="Time constraints" value={s.timeConstraints} icon={<CalendarClock className="size-5" />} />
        <Stat to="data/space-constraints" label="Space constraints" value={s.spaceConstraints} icon={<Building2 className="size-5" />} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">About this timetable</h2>
            {can && (
              <button className="btn-ghost -mr-2 py-1 text-sm" onClick={() => setEditing(true)}>
                <Pencil className="size-3.5" /> Edit
              </button>
            )}
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="muted">Institution</dt>
            <dd>{model.data?.model.institution}</dd>
            <dt className="muted">Mode</dt>
            <dd>{MODE_NAMES[s.mode] ?? s.mode}</dd>
            <dt className="muted">Years</dt>
            <dd>{s.years}</dd>
            <dt className="muted">Buildings</dt>
            <dd>{s.buildings}</dd>
            <dt className="muted">Created</dt>
            <dd>{timeAgo(info.createdAt)}</dd>
            {model.data?.model.comments && (
              <>
                <dt className="muted">Comments</dt>
                <dd className="whitespace-pre-wrap">{model.data.model.comments}</dd>
              </>
            )}
          </dl>
        </div>
        <div className="card flex flex-col p-5">
          <h2 className="font-semibold">Generating</h2>
          {last ? (
            <div className="mt-3 flex items-center gap-3 text-sm">
              <OutcomeBadge job={last} />
              <span className="muted">started {timeAgo(last.createdAt)}</span>
            </div>
          ) : (
            <p className="muted mt-3 text-sm">
              {s.placedInFile > 0
                ? `The file already places ${s.placedInFile.toLocaleString()} of its ${s.activities.toLocaleString()} activities. Generate to make a new timetable that follows every rule.`
                : "No timetable has been generated yet. FET places every activity so that all the rules hold."}
            </p>
          )}
          <div className="mt-auto flex gap-2 pt-4">
            <Link className="btn-primary" to="generate">
              <Play className="size-4" /> Generate
            </Link>
            {(last?.state === "finished" || s.placedInFile > 0) && (
              <Link className="btn-secondary" to="view">
                See the timetable <ArrowRight className="size-4" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
