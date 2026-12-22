// One lesson of a generated timetable: what it is and when, its locks (FET's "Lock" buttons of the timetable views), and moving it
// to another time without dragging (src/edit/lock.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { Lock, LockOpen, Undo2 } from "lucide-react";
import { useState } from "react";
import type { FetModel, Placement } from "../../api";
import { Alert, Modal, Spinner } from "../../components/ui";
import { useEdit } from "../../edit";

const at = (m: FetModel, day: number | null, hour: number | null) =>
  day === null || hour === null ? "not placed" : `${m.days[day]?.name ?? day}, ${m.hours[hour]?.name ?? hour}`;

export function LessonDialog({ open, onOpenChange, model, head, placement, generated, moved, locks, blocked }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** The data the timetable was generated from, and the latest. */
  model: FetModel;
  head: FetModel;
  /** Where the lesson is shown, and where the timetable put it. */
  placement: Placement;
  generated: Placement;
  moved: boolean;
  locks?: { times: { day: number; hour: number }[]; room: boolean };
  blocked: (id: number, day: number, hour: number) => string | null;
}) {
  const send = useEdit();
  const a = model.activities.find((x) => x.id === placement.activityId)!;
  const inHead = head.activities.find((x) => x.id === a.id);
  const [day, setDay] = useState(placement.day ?? 0);
  const [hour, setHour] = useState(placement.hour ?? 0);
  const timeLocked = (locks?.times.length ?? 0) > 0;
  const placed = generated.day !== null && generated.hour !== null;
  const lesson = placed ? { id: a.id, day: generated.day!, hour: generated.hour!, room: generated.room, realRooms: generated.realRooms } : null;
  const why = blocked(a.id, day, hour);
  const done = { onSuccess: () => onOpenChange(false) };
  const title = [a.subject, a.students.join(", ")].filter(Boolean).join(" · ") || `Activity ${a.id}`;
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} description={`Activity ${a.id}${a.teachers.length ? `, with ${a.teachers.join(", ")}` : ""}`}>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
          <dt className="muted">Generated at</dt>
          <dd>{at(model, generated.day, generated.hour)}</dd>
          {moved && (
            <>
              <dt className="muted">Moved to</dt>
              <dd>{at(head, placement.day, placement.hour)}, until you generate again</dd>
            </>
          )}
          <dt className="muted">Room</dt>
          <dd>{generated.room ? [generated.room, ...(generated.realRooms.length ? [`(${generated.realRooms.join(", ")})`] : [])].join(" ") : "none"}</dd>
          <dt className="muted">Locked</dt>
          <dd>{[timeLocked && "its time", locks?.room && "its room"].filter(Boolean).join(" and ") || "no"}</dd>
        </dl>
        {!inHead ? (
          <Alert tone="info">This activity has been removed since the timetable was generated.</Alert>
        ) : (
          <>
            {moved ? (
              <button type="button" className="btn-secondary" onClick={() => send.mutate({ op: "move", id: a.id, to: null }, done)}>
                <Undo2 className="size-4" /> Put it back and unlock its time
              </button>
            ) : (
              lesson && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary" onClick={() => send.mutate({ op: "lock", lesson, time: true, space: false }, done)}>
                    {timeLocked ? <LockOpen className="size-4" /> : <Lock className="size-4" />} {timeLocked ? "Unlock its time" : "Lock its time"}
                  </button>
                  {lesson.room && (
                    <button type="button" className="btn-secondary" onClick={() => send.mutate({ op: "lock", lesson, time: false, space: true }, done)}>
                      {locks?.room ? <LockOpen className="size-4" /> : <Lock className="size-4" />} {locks?.room ? "Unlock its room" : "Lock its room"}
                    </button>
                  )}
                </div>
              )
            )}
            <p className="muted text-xs">A locked lesson keeps its place the next time you generate. You can also drag a lesson to another time.</p>
            <fieldset className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <legend className="font-medium">Move it to</legend>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col text-xs">
                  Day
                  <select className="input mt-1 w-auto" value={day} onChange={(e) => setDay(Number(e.target.value))}>
                    {head.days.map((d, i) => (
                      <option key={i} value={i}>
                        {d.longName || d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col text-xs">
                  Hour
                  <select className="input mt-1 w-auto" value={hour} onChange={(e) => setHour(Number(e.target.value))}>
                    {head.hours.map((h, i) => (
                      <option key={i} value={i}>
                        {h.longName || h.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn-primary" disabled={!!why || send.isPending} onClick={() => send.mutate({ op: "move", id: a.id, to: { day, hour } }, done)}>
                  {send.isPending && <Spinner className="size-4 text-white" />} Move and lock
                </button>
              </div>
              {why && <p className="text-xs text-rose-700 dark:text-rose-300">{why}.</p>}
            </fieldset>
          </>
        )}
        {send.error && <Alert tone="error" title="FET doesn't allow this">{(send.error as Error).message}</Alert>}
      </div>
    </Modal>
  );
}
