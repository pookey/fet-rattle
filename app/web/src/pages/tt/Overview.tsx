import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookMarked, Building2, CalendarClock, Clock, GraduationCap, Play, Shapes, Users } from "lucide-react";
import { Link } from "react-router";
import { api, type Job, type TimetableInfo } from "../../api";
import { MODE_NAMES, Stat, timeAgo } from "../../components/ui";
import { useTimetableIds } from "../../useTimetable";
import { OutcomeBadge } from "./Generate";

export function Overview({ info }: { info: TimetableInfo }) {
  const { org, tt } = useTimetableIds();
  const s = info.summary;
  const jobs = useQuery({ queryKey: ["jobs", org, tt], queryFn: () => api.get<Job[]>(`/orgs/${org}/timetables/${tt}/jobs`) });
  const last = jobs.data?.[0];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Activities" value={s.activities} icon={<Shapes className="size-5" />} />
        <Stat label="Teachers" value={s.teachers} icon={<Users className="size-5" />} />
        <Stat label="Students sets" value={s.studentsSets} icon={<GraduationCap className="size-5" />} />
        <Stat label="Subjects" value={s.subjects} icon={<BookMarked className="size-5" />} />
        <Stat label="Rooms" value={s.rooms} icon={<Building2 className="size-5" />} />
        <Stat label="Days × hours" value={`${s.days} × ${s.hours}`} icon={<Clock className="size-5" />} />
        <Stat label="Time constraints" value={s.timeConstraints} icon={<CalendarClock className="size-5" />} />
        <Stat label="Space constraints" value={s.spaceConstraints} icon={<Building2 className="size-5" />} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-semibold">About this timetable</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="muted">Mode</dt>
            <dd>{MODE_NAMES[s.mode] ?? s.mode}</dd>
            <dt className="muted">Years</dt>
            <dd>{s.years}</dd>
            <dt className="muted">Buildings</dt>
            <dd>{s.buildings}</dd>
            <dt className="muted">Imported</dt>
            <dd>{timeAgo(info.createdAt)}</dd>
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
