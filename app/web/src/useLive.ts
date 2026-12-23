// Follows an open timetable over server-sent events (GET .../events): refreshes what changed when someone else edits or a
// generation moves on, and says who else has it open. EventSource reconnects by itself after a dropped connection.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { TimetableInfo } from "./api";

export interface Here {
  personId: string;
  name: string;
}

interface LiveState {
  head: { number: number; edit: { op: string } & Record<string, unknown>; authorId: string | null; author: string | null };
  jobs: { id: string; state: string; outcome: string | null; progress: unknown }[];
  publishedLink: string | null;
  calendarVersion: number;
}

export interface Change {
  key: number;
  author: string;
  edit: LiveState["head"]["edit"];
}

export function useLive(org: string, tt: string, me: string) {
  const qc = useQueryClient();
  const [here, setHere] = useState<Here[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  const last = useRef<LiveState | null>(null);
  useEffect(() => {
    const es = new EventSource(`/api/v1/orgs/${org}/timetables/${tt}/events`);
    es.addEventListener("here", (e) => setHere(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("state", (e) => {
      const now: LiveState = JSON.parse((e as MessageEvent).data);
      const before = last.current;
      last.current = now;
      const info = qc.getQueryData<TimetableInfo>(["timetable", org, tt]);
      if ((info && info.headRevision !== now.head.number) || (info && info.publishedLink !== now.publishedLink) || (info && info.calendarVersion !== now.calendarVersion)) {
        qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
        qc.invalidateQueries({ queryKey: ["revisions", org, tt] });
        qc.invalidateQueries({ queryKey: ["timetables", org] });
      }
      if (before && now.head.number > before.head.number && now.head.authorId && now.head.authorId !== me) {
        const change = { key: now.head.number, author: now.head.author ?? "Someone", edit: now.head.edit };
        setChanges((l) => [...l.slice(-2), change]);
        setTimeout(() => setChanges((l) => l.filter((c) => c.key !== change.key)), 8000);
      }
      if (!before) return;
      const was = new Map(before.jobs.map((j) => [j.id, JSON.stringify(j)]));
      let any = before.jobs.length !== now.jobs.length;
      for (const j of now.jobs) {
        if (was.get(j.id) === JSON.stringify(j)) continue;
        any = true;
        qc.invalidateQueries({ queryKey: ["job", org, j.id] });
        qc.invalidateQueries({ queryKey: ["job-files", org, j.id] });
      }
      if (any) qc.invalidateQueries({ queryKey: ["jobs", org, tt] });
    });
    return () => es.close();
  }, [org, tt, me, qc]);
  return { others: here.filter((h) => h.personId !== me), changes };
}
