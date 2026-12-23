// Publishing a generation: owners make a link anyone can open without signing in, copy it, or stop it. A new link each time,
// so stopping really stops the old one. Everyone else sees whether this generation is the published one.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Globe, Link2Off } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { feedReady } from "../../../../src/calendar/feed";
import { api } from "../../api";
import { Alert } from "../../components/ui";
import { useTimetableIds, useTimetableInfo } from "../../useTimetable";

export function Publish({ jobId }: { jobId: string }) {
  const { org, tt } = useTimetableIds();
  const info = useTimetableInfo().data;
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const done = () => qc.invalidateQueries({ queryKey: ["timetable", org, tt] });
  const publish = useMutation({ mutationFn: () => api.post(`/orgs/${org}/timetables/${tt}/publish`, { job: jobId }), onSuccess: done });
  const stop = useMutation({ mutationFn: () => api.del(`/orgs/${org}/timetables/${tt}/publish`), onSuccess: done });
  if (!info) return null;
  const owner = info.role === "owner";
  const thisOne = info.publishedJobId === jobId && info.publishedLink;
  const url = info.publishedLink ? `${window.location.origin}/p/${info.publishedLink}` : "";
  if (!owner && !thisOne) return null;
  return (
    <div className="card flex flex-wrap items-center gap-3 p-3 text-sm print:hidden">
      <Globe className="size-4 shrink-0 text-accent-600 dark:text-accent-100" />
      {thisOne ? (
        <>
          <span className="min-w-0 flex-1">
            This timetable is published.{" "}
            <a className="font-medium break-all text-accent-700 underline dark:text-accent-100" href={url} target="_blank" rel="noreferrer">
              {url}
            </a>
          </span>
          <button
            className="btn-secondary py-1.5"
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
          </button>
          {owner && (
            <button className="btn-ghost py-1.5" onClick={() => stop.mutate()} disabled={stop.isPending}>
              <Link2Off className="size-4" /> Stop publishing
            </button>
          )}
          <span className="muted w-full pl-7 text-xs">
            {feedReady(info.calendar) ? (
              "Staff can add their own lessons to Google Calendar, Outlook or their phone from that page. Those calendars stop too if you stop publishing."
            ) : (
              <>
                To let staff add their lessons to their own calendars, give the terms and the school's time zone in{" "}
                <Link className="underline" to={`/o/${org}/t/${tt}/dates`}>
                  Term dates
                </Link>
                .
              </>
            )}
          </span>
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1">
            {info.publishedLink ? "Another generation is published. Publish this one instead? The old link stops working. Calendars that people have added follow the new one." : "Publish this timetable: anyone with the link can see it, without signing in. Pupils' names are never shown."}
          </span>
          <button className="btn-primary py-1.5" onClick={() => publish.mutate()} disabled={publish.isPending}>
            Publish
          </button>
        </>
      )}
      {(publish.error || stop.error) && (
        <div className="w-full">
          <Alert tone="error">{((publish.error || stop.error) as Error).message}</Alert>
        </div>
      )}
    </div>
  );
}
