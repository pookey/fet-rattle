// Who has each timetable open, for "who is here". Kept in this process's memory: one API process serves every page today
// (compose.yaml). With more than one, this would move to the database or a shared store (W7).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export interface Here {
  personId: string;
  name: string;
}

const open = new Map<string, Map<number, Here>>();
let next = 1;

/** Notes that someone opened a timetable; the returned function notes that they left. */
export function arrive(timetableId: string, who: Here): () => void {
  const id = next++;
  let m = open.get(timetableId);
  if (!m) open.set(timetableId, (m = new Map()));
  m.set(id, who);
  return () => {
    m.delete(id);
    if (m.size === 0) open.delete(timetableId);
  };
}

/** Everyone who has it open, once each however many tabs they have, by name. */
export function hereNow(timetableId: string): Here[] {
  const byPerson = new Map<string, Here>();
  for (const h of open.get(timetableId)?.values() ?? []) byPerson.set(h.personId, h);
  const out: Here[] = [];
  for (const h of byPerson.values()) out.push(h);
  out.sort((a, b) => a.name.localeCompare(b.name) || a.personId.localeCompare(b.personId));
  return out;
}
