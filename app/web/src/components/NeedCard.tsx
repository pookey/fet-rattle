// One everyday need (src/needs/catalog.ts) with how to meet it: buttons that open the right constraint, filled in, or the page or
// form that does it. Used by the "Find a rule" page and the dialog that adds a constraint.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { ArrowRight, ChevronDown, Plus } from "lucide-react";
import { Link } from "react-router";
import { answersIn, forumLink, isPlace, isRule, isTool, type Need, type Rule, type Tool } from "../../../src/needs/catalog";
import { useTimetableIds } from "../useTimetable";
import { HelpLink } from "./HelpLink";

export function NeedCard({ need, mode, open, onToggle, onRule, onTool, canEdit, onLeave }: {
  need: Need;
  mode: string;
  open: boolean;
  onToggle: () => void;
  onRule: (r: Rule, n: Need) => void;
  /** Where the app's own forms can't open here, the card links to the page where they do. */
  onTool?: (t: Tool) => void;
  canEdit: boolean;
  onLeave?: () => void;
}) {
  const { org, tt } = useTimetableIds();
  const base = `/o/${org}/t/${tt}`;
  const panel = `need-${need.id}`;
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <span>{need.need}</span>
        <ChevronDown aria-hidden className={`size-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={panel} className="space-y-3 px-4 pb-4 text-sm">
          {need.cannot && <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">FET can't do exactly this</span>}
          <p>{need.how}</p>
          {need.care && (
            <p className="muted">
              <span className="font-medium">Watch out:</span> {need.care}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {answersIn(need, mode).map((a, i) => {
              if (isPlace(a))
                return (
                  <Link key={i} to={`${base}/${a.page}`} className="btn-secondary py-1.5" onClick={onLeave}>
                    {a.label} <ArrowRight className="size-4" />
                  </Link>
                );
              if (!canEdit) return null;
              if (isTool(a) && !onTool)
                return (
                  <Link key={i} to={`${base}/find-rule?need=${need.id}`} className="btn-secondary py-1.5" onClick={onLeave}>
                    {a.label} <ArrowRight className="size-4" />
                  </Link>
                );
              return (
                <button key={i} type="button" className="btn-secondary py-1.5" onClick={() => (isRule(a) ? onRule(a, need) : onTool!(a as Tool))}>
                  <Plus className="size-4" /> {a.label}
                </button>
              );
            })}
          </div>
          {need.help && (
            <p>
              <HelpLink to={need.help}>More about this in Help</HelpLink>
            </p>
          )}
          {need.forum && (
            <p className="muted text-xs">
              On FET's forum:{" "}
              {need.forum.map((t, i) => (
                <span key={t}>
                  {i > 0 && ", "}
                  <a className="underline" href={forumLink(t)} target="_blank" rel="noreferrer">
                    topic {t}
                  </a>
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
