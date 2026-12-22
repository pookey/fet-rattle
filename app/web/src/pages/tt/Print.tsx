// Every week of a generation, one kind at a time, ready to print a page each: /o/ORG/t/TT/print?job=JOB&view=teachers.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { api, type Job } from "../../api";
import { AllWeeks, namesOf, PrintButton, useLightWhilePrinting, ViewTabs, type PrintView } from "../../components/AllWeeks";
import { Alert, Spinner } from "../../components/ui";
import { useModel, useModelAt, useTimetableIds, useTimetableInfo } from "../../useTimetable";
import { placementsOfFile } from "./Grid";

export function PrintPage() {
  useLightWhilePrinting();
  const { org, tt } = useTimetableIds();
  const [params, setParams] = useSearchParams();
  const source = params.get("job") ?? "file";
  const jobId = source !== "file" ? source : undefined;
  const info = useTimetableInfo();
  const head = useModel();
  const job = useQuery({ queryKey: ["job", org, jobId], queryFn: () => api.get<Job>(`/orgs/${org}/jobs/${jobId}`), enabled: !!jobId });
  const atJob = useModelAt(jobId ? job.data?.revision : undefined);
  const model = jobId ? atJob.data?.model : head.data?.model;
  const placements = jobId ? (job.data?.result?.placements ?? []) : head.data ? placementsOfFile(head.data.model) : [];
  if (!model || (jobId && !job.data)) {
    return (
      <div className="grid h-screen place-items-center">
        {job.error ? <Alert tone="error">{(job.error as Error).message}</Alert> : <Spinner />}
      </div>
    );
  }
  const views = (["teachers", "students", "rooms"] as PrintView[]).filter((v) => namesOf(model, v).length > 0);
  const view = views.includes(params.get("view") as PrintView) ? (params.get("view") as PrintView) : (views[0] ?? "teachers");
  return (
    <main className="mx-auto max-w-6xl space-y-4 px-4 py-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link className="btn-ghost" to={`/o/${org}/t/${tt}/view${jobId ? `?job=${jobId}` : ""}`}>
          <ChevronLeft className="size-4" /> Back
        </Link>
        <h1 className="text-lg font-semibold">Print {info.data?.name}</h1>
        <ViewTabs views={views} view={view} onChange={(v) => setParams({ ...(jobId ? { job: jobId } : {}), view: v }, { replace: true })} />
        <div className="flex-1" />
        <PrintButton />
      </div>
      <p className="muted text-sm print:hidden">Each week prints on its own page. Landscape suits a five-day week best.</p>
      {placements.length ? <AllWeeks model={model} placements={placements} view={view} names={namesOf(model, view)} /> : <Alert tone="info">There's no timetable to print yet.</Alert>}
    </main>
  );
}
