// "Impossible, and here's why": the rules and activities that can't all hold at once, found by the check that runs beside FET
// (src/engine/possible.ts). Shown while FET is still running, and with the result.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { Link } from "react-router";
import type { Finding, Job } from "../../api";
import { Alert } from "../../components/ui";
import { useModelAt } from "../../useTimetable";
import { ActivityItem } from "./JobResult";

const SHOWN = 12;

export function Clash({ job, finding, running }: { job: Job; finding: Finding; running?: boolean }) {
  const model = useModelAt(job.revision);
  if (finding.outcome !== "impossible") return null;
  const rules = finding.rules ?? [];
  const ids = finding.activities ?? [];
  const acts = new Map((model.data?.model.activities ?? []).map((a) => [a.id, a]));
  const parts = [...new Set(rules.map((r) => r.part))];
  return (
    <section className="mt-4 space-y-3" aria-labelledby={`clash-${job.id}`}>
      <Alert tone="error" title="This timetable is impossible as it stands">
        {ids.length === 1 ? "The activity" : `The ${ids.length} activities`} below can't be placed under {rules.length === 1 ? "the rule" : `the ${rules.length} rules`} listed with {ids.length === 1 ? "it" : "them"}.
        {running && " FET is still trying, but you can stop it now."}
      </Alert>
      <div className="rounded-lg border border-slate-200 text-sm dark:border-slate-800">
        <h3 id={`clash-${job.id}`} className="border-b border-slate-200 px-4 py-2.5 font-semibold dark:border-slate-800">
          What clashes
        </h3>
        <div className="space-y-4 px-4 py-3">
          {rules.length > 0 && (
            <div>
              <p className="font-medium">{finding.smallest ? (rules.length === 1 ? "Change this rule:" : "Change at least one of these rules:") : "The clash is among these rules, though not all of them may matter:"}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5" aria-label="Rules that clash">
                {rules.slice(0, SHOWN).map((r) => (
                  <li key={`${r.part}-${r.index}`}>{r.text}</li>
                ))}
              </ul>
              {rules.length > SHOWN && <p className="muted mt-1 text-xs">And {rules.length - SHOWN} more.</p>}
            </div>
          )}
          <div>
            <p className="font-medium">{rules.length ? "Or change these activities:" : "These activities can't fit into the week, whatever the rules:"}</p>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Activities that clash">
              {ids.slice(0, SHOWN).map((id) => (
                <ActivityItem key={id} id={id} a={acts.get(id)} />
              ))}
            </ul>
            {ids.length > SHOWN && <p className="muted text-xs">And {ids.length - SHOWN} more.</p>}
          </div>
          <p className="muted text-xs">
            Nobody can be in two places at once, and a lesson can't run past the end of the day: that counts too. There may be other clashes, so generate again after a change. Open{" "}
            {parts.map((p) => (
              <span key={p}>
                <Link className="text-accent-700 underline dark:text-accent-100" to={`../data/${p}-constraints`} relative="path">
                  {p === "time" ? "Time constraints" : "Space constraints"}
                </Link>
                ,{" "}
              </span>
            ))}
            {parts.length > 0 && "or "}
            <Link className="text-accent-700 underline dark:text-accent-100" to="../data/activities" relative="path">
              Activities
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}

/** When there is no timetable and no clash to show: whether the check looked at all. */
export function CheckNote({ finding }: { finding: Finding }) {
  if (finding.outcome === "impossible") return null;
  return (
    <p className="muted text-xs">
      {finding.outcome === "unknown" && "The app also looked for a clash between the rules that would make this timetable impossible, and found none in the time it had. That doesn't prove that it is possible."}
      {finding.outcome === "unsupported" && `The app couldn't check whether this timetable is impossible. Not supported yet: ${finding.why}.`}
      {finding.outcome === "failed" && `The app couldn't check whether this timetable is impossible: ${finding.why}.`}
    </p>
  );
}
