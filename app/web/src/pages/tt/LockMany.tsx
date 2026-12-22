// Locking or unlocking many lessons at once: all, those on some days, or those with an activity tag. FET's Timetable > Advanced
// lock/unlock menu (src/edit/lock.ts lockMany and unlockMany), with the lessons that end each students' day. FET's advanced filter
// is not offered yet.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { clsx } from "clsx";
import { useEffect, useState } from "react";
import type { FetModel, Placement } from "../../api";
import { EditDialog } from "../../edit";

type Which = "all" | "days" | "tag" | "endOfDay";

export function LockManyDialog({ open, onOpenChange, model, placements, anyLocked }: { open: boolean; onOpenChange: (o: boolean) => void; model: FetModel; placements: Placement[]; anyLocked: boolean }) {
  const [unlock, setUnlock] = useState(false);
  const [which, setWhich] = useState<Which>("all");
  const [days, setDays] = useState<number[]>([]);
  const [tag, setTag] = useState("");
  const [time, setTime] = useState(true);
  const [space, setSpace] = useState(true);
  useEffect(() => {
    if (open) {
      setUnlock(false);
      setWhich("all");
      setDays([]);
      setTag(model.activityTags[0]?.name ?? "");
      setTime(true);
      setSpace(true);
    }
  }, [open]);
  const choice = (v: Which, label: string, hint: string) => (
    <label className={clsx("flex cursor-pointer gap-2 rounded-lg border px-3 py-2 text-sm", which === v ? "border-accent-500 bg-accent-50 dark:bg-accent-500/10" : "border-slate-200 dark:border-slate-700")}>
      <input type="radio" name="which" checked={which === v} onChange={() => setWhich(v)} className="mt-1" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-slate-600 dark:text-slate-300">{hint}</span>
      </span>
    </label>
  );
  const verb = unlock ? "Unlock" : "Lock";
  return (
    <EditDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Lock or unlock lessons"
      description="Locked lessons stay where they are when you generate again, and the rest is fitted around them. Permanently locked lessons are never unlocked here. You can undo this from the history."
      submit={`${verb} lessons`}
      edit={() => {
        if (!time && !space) return "Choose times, rooms or both";
        if (which === "days" && !days.length) return "Please select at least one day!";
        if (which === "tag" && !tag) return "This timetable has no activity tags";
        const w = which === "all" ? { kind: "all" as const } : which === "days" ? { kind: "days" as const, days } : which === "tag" ? { kind: "tag" as const, tag } : { kind: "endOfDay" as const };
        const lessons = placements.filter((p) => p.day !== null && p.hour !== null).map((p) => ({ id: p.activityId, day: p.day!, hour: p.hour!, room: p.room, realRooms: p.realRooms }));
        if (unlock) return which === "all" ? { op: "unlockAll", time, space } : which === "endOfDay" ? { op: "unlockMany", which: w, time, space, lessons } : { op: "unlockMany", which: w, time, space };
        return { op: "lockMany", lessons, which: w, time, space };
      }}
    >
      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" role="radiogroup" aria-label="Lock or unlock">
        {[false, true].map((u) => (
          <button key={String(u)} type="button" role="radio" aria-checked={unlock === u} disabled={u && !anyLocked} title={u && !anyLocked ? "No lessons are locked" : undefined} onClick={() => setUnlock(u)} className={clsx("rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50", unlock === u ? "bg-accent-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>
            {u ? "Unlock" : "Lock"}
          </button>
        ))}
      </div>
      <fieldset className="space-y-2">
        <legend className="label">Which lessons</legend>
        {choice("all", "Every lesson", unlock ? "Every locked lesson, whether or not this timetable placed it." : "Every lesson where this timetable placed it.")}
        {choice("days", "Lessons on some days", unlock ? "Lessons locked on the days you choose." : "Lessons this timetable placed on the days you choose.")}
        {which === "days" && (
          <div className="flex flex-wrap gap-2 pl-8">
            {model.days.map((d, i) => (
              <label key={i} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={days.includes(i)} onChange={(e) => setDays(e.target.checked ? [...days, i].sort((a, b) => a - b) : days.filter((x) => x !== i))} />
                {d.name}
              </label>
            ))}
          </div>
        )}
        {choice("endOfDay", "Last lessons of the students' days", unlock ? "For each class and day, the last lesson this timetable placed, if it is locked." : "For each class and day, the last lesson this timetable placed.")}
        {model.activityTags.length > 0 && choice("tag", "Lessons with an activity tag", unlock ? "Locked lessons whose activity has the tag." : "Lessons this timetable placed whose activity has the tag.")}
        {which === "tag" && (
          <div className="pl-8">
            <select className="input w-auto" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Activity tag">
              {model.activityTags.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend className="label">{verb} their</legend>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={time} onChange={(e) => setTime(e.target.checked)} /> Times
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={space} onChange={(e) => setSpace(e.target.checked)} /> Rooms
          </label>
        </div>
      </fieldset>
    </EditDialog>
  );
}
