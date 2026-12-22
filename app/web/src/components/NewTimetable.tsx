// Starting a timetable from nothing: its name, the school's name, and the week's days and hours. As FET's File > New does,
// with the two basic constraints, in the Official mode. Everything else is added afterwards on the timetable's pages.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import { Alert, Modal, Spinner } from "./ui";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function NamesList({ legend, names, onChange, make, max }: { legend: string; names: string[]; onChange: (l: string[]) => void; make: (i: number) => string; max: number }) {
  return (
    <fieldset>
      <legend className="label flex w-full items-center justify-between">
        <span>
          {legend} <span className="muted font-normal">({names.length})</span>
        </span>
        <span className="flex gap-1">
          <button type="button" className="btn-ghost p-1" aria-label={`One ${legend.toLowerCase().replace(/s$/, "")} fewer`} disabled={names.length <= 1} onClick={() => onChange(names.slice(0, -1))}>
            <Minus className="size-4" />
          </button>
          <button type="button" className="btn-ghost p-1" aria-label={`One more ${legend.toLowerCase().replace(/s$/, "")}`} disabled={names.length >= max} onClick={() => onChange([...names, make(names.length)])}>
            <Plus className="size-4" />
          </button>
        </span>
      </legend>
      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
        {names.map((n, i) => (
          <input key={i} className="input py-1.5" aria-label={`${legend.replace(/s$/, "")} ${i + 1}`} value={n} onChange={(e) => onChange(names.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
      </div>
    </fieldset>
  );
}

export function NewTimetable({ org, open, onOpenChange, onDone }: { org: string; open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: { id: string }) => void }) {
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [days, setDays] = useState(WEEKDAYS.slice(0, 5));
  const [hours, setHours] = useState(Array.from({ length: 6 }, (_, i) => `Period ${i + 1}`));
  const create = useMutation({ mutationFn: () => api.post<{ id: string }>(`/orgs/${org}/timetables/new`, { name, institution, days, hours }), onSuccess: onDone });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="New timetable" description="Start from an empty week. You can add teachers, classes, subjects and lessons next." wide>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="new-name">
              Timetable's name
            </label>
            <input id="new-name" required maxLength={200} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Next year" autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="new-institution">
              School's name <span className="muted font-normal">(optional)</span>
            </label>
            <input id="new-institution" maxLength={200} className="input" value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="A made-up school" />
          </div>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <NamesList legend="Days" names={days} onChange={setDays} make={(i) => WEEKDAYS[i] ?? `Day ${i + 1}`} max={1000} />
          <NamesList legend="Hours" names={hours} onChange={setHours} make={(i) => `Period ${i + 1}`} max={1440} />
        </div>
        <p className="muted text-xs">Hours are the periods of a day, in order. Their names can be times, such as 09:00.</p>
        {create.error && <Alert tone="error">{(create.error as Error).message}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button className="btn-primary" disabled={create.isPending}>
            {create.isPending && <Spinner className="size-4 text-white" />} Create timetable
          </button>
        </div>
      </form>
    </Modal>
  );
}
