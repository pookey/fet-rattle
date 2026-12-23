import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api, type FetModel, type Job, type TimetableInfo } from "./api";

export interface ModelResponse {
  revision: number;
  model: FetModel;
  descriptions: { time: string[]; space: string[] };
}

export function useTimetableIds() {
  const { org, tt } = useParams();
  return { org: org!, tt: tt! };
}

export function useTimetableInfo() {
  const { org, tt } = useTimetableIds();
  return useQuery({ queryKey: ["timetable", org, tt], queryFn: () => api.get<TimetableInfo>(`/orgs/${org}/timetables/${tt}`) });
}

export function useModel() {
  const { org, tt } = useTimetableIds();
  const info = useTimetableInfo();
  const rev = info.data?.headRevision;
  return useQuery({
    queryKey: ["model", org, tt, rev],
    queryFn: () => api.get<ModelResponse>(`/orgs/${org}/timetables/${tt}/model?rev=${rev}`),
    enabled: rev !== undefined,
    staleTime: Infinity,
  });
}

/** The model of one revision, such as the one a generation ran on. Revisions never change, so it is fetched once. */
export function useModelAt(rev: number | undefined) {
  const { org, tt } = useTimetableIds();
  return useQuery({
    queryKey: ["model", org, tt, rev],
    queryFn: () => api.get<ModelResponse>(`/orgs/${org}/timetables/${tt}/model?rev=${rev}`),
    enabled: rev !== undefined,
    staleTime: Infinity,
  });
}

/** The data a generation's timetable was made from: its revision, with the teachers the app chose for it, if it chose any. */
export function useJobModel(job: Job | undefined) {
  const { org, tt } = useTimetableIds();
  const plain = useModelAt(job && !job.result?.teachers ? job.revision : undefined);
  const chosen = useQuery({
    queryKey: ["model", org, tt, "job", job?.id],
    queryFn: () => api.get<ModelResponse>(`/orgs/${org}/timetables/${tt}/model?job=${job!.id}`),
    enabled: !!job?.result?.teachers,
    staleTime: Infinity,
  });
  return job?.result?.teachers ? chosen : plain;
}

/** One line about an activity, as FET's lists show it: subject, teachers, students, duration. */
export function activityLine(a: { id: number; subject: string; teachers: string[]; students: string[]; duration: number; tags?: string[] }) {
  const parts = [a.subject, a.teachers.join(", ") || "no teacher", a.students.join(", ") || "no students"];
  if (a.tags?.length) parts.push(a.tags.join(", "));
  return `${parts.join(" · ")} · ${a.duration} ${a.duration === 1 ? "period" : "periods"}`;
}

/** A colour for a name, stable across sessions: the same subject always has the same colour. */
export function hueOf(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return Math.abs(h) % 360;
}
