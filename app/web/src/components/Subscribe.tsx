// Lessons in people's own calendars: the address of a feed (src/calendar/feed.ts), with a button for each kind of calendar.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { CalendarPlus, Check, Copy, ExternalLink } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Calendar, DatedModel } from "../../../src/calendar/calendar";
import { feedNeeds, feedPath, needsText } from "../../../src/calendar/feed";
import type { WeekView } from "../../../src/print/week";
import { Alert, Modal } from "./ui";

/** For whoever runs the timetable: whether staff can add their lessons to their calendars, and if not, what is missing and where to
 * give it. The published page shows it only to signed-in editors. */
export function CalendarHint({ calendar, mode, link }: { calendar: Calendar | null; mode: DatedModel["mode"]; link: (text: string) => ReactNode }) {
  const needs = feedNeeds(calendar, mode);
  if (needs === null) return <p className="muted text-xs">Staff can't add these lessons to their own calendars: block planning has no dates.</p>;
  if (!needs.length) return <p className="muted text-xs">Staff can add their own lessons to Google Calendar, Outlook or their phone with "Add to my calendar" on the published page. Those calendars stop too if you stop publishing.</p>;
  return (
    <Alert tone="warning" title={`"Add to my calendar" isn't on the published page yet`}>
      {calendar ? `This timetable still needs ${needsText(needs)}.` : "This timetable has no term dates yet."} {link("Open Term dates")} to give {calendar && needs.length === 1 && needs[0] !== "terms" ? "it" : "them"}. Staff can then add their lessons to Google Calendar, Outlook or their phone.
    </Alert>
  );
}

export function Subscribe({ feedKey, view, of }: { feedKey: string; view: WeekView; of: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = window.location.origin + feedPath(feedKey, view, of);
  const webcal = url.replace(/^https?:/, "webcal:");
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        <CalendarPlus className="size-4" /> Add to my calendar
      </button>
      <Modal open={open} onOpenChange={setOpen} title={`Lessons of ${of} in your calendar`} description="Your calendar fetches the lessons by itself, with their dates and rooms, and follows later changes to the timetable.">
        <div className="space-y-4 text-sm">
          {/^(localhost|127\.|\[::1\])/.test(window.location.hostname) && (
            <Alert tone="warning">This app runs on your own computer, so Google and Outlook can't reach it.</Alert>
          )}
          <ul className="space-y-3">
            <li>
              {/* Google has no page about this address, but it opens its own question, "Add this calendar?". */}
              <a className="btn-secondary w-full" href={`https://www.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">
                Google Calendar <ExternalLink className="size-4" />
              </a>
            </li>
            <li>
              <a className="btn-secondary w-full" href={webcal}>
                iPhone, iPad or Mac <ExternalLink className="size-4" />
              </a>
            </li>
            <li>
              <p className="font-medium">Outlook and others</p>
              <p className="muted mt-1">Copy this address. In Outlook, open the calendar, choose Add calendar, then Subscribe from web, and paste it.</p>
              <div className="mt-2 flex gap-2">
                <input className="input" readOnly aria-label="Address of the calendar" value={url} onFocus={(e) => e.target.select()} />
                <button type="button" className="btn-secondary" onClick={copy}>
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </li>
          </ul>
          <p className="muted">Changes show when your calendar next fetches them. That can take a day in Google Calendar and Outlook.</p>
        </div>
      </Modal>
    </>
  );
}
