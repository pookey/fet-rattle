// "Find a rule": say what you need in your own words, and get the constraint that does it, filled in. The needs are in
// src/needs/catalog.ts and the search in src/needs/search.ts; both run in the browser, so nothing typed here is sent anywhere.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { needsIn, TOPICS, type Need, type Rule, type Tool } from "../../../../src/needs/catalog";
import { findNeeds, needIndex } from "../../../../src/needs/search";
import { HelpLink } from "../../components/HelpLink";
import { NeedCard } from "../../components/NeedCard";
import { Alert, Spinner } from "../../components/ui";
import { ConstraintDialog, useCanEdit, type Preset } from "../../edit";
import { presetOf } from "../../needs";
import { useModel } from "../../useTimetable";
import { ShiftsDialog } from "./Shifts";

export function FindRulePage() {
  const model = useModel();
  const can = useCanEdit();
  const [params, setParams] = useSearchParams();
  const asked = params.get("need");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [open, setOpen] = useState<string | null>(asked);
  const [rule, setRule] = useState<Preset | null>(null);
  const [tool, setTool] = useState<Tool["tool"] | null>(null);
  const [done, setDone] = useState(false);
  const m = model.data?.model;
  const needs = useMemo(() => (m ? needsIn(m.mode) : []), [m?.mode]);
  const index = useMemo(() => needIndex(needs), [needs]);
  const found = q.trim() ? findNeeds(index, q) : null;
  // A link to one need opens it and brings it into view.
  useEffect(() => {
    if (m && asked) document.getElementById(`need-${asked}`)?.scrollIntoView({ block: "center" });
  }, [!!m, asked]);
  if (model.error) return <Alert tone="error">{(model.error as Error).message}</Alert>;
  if (!m) return <Spinner />;
  const card = (n: Need) => (
    <NeedCard
      key={n.id}
      need={n}
      mode={m.mode}
      canEdit={can}
      open={open === n.id}
      onToggle={() => {
        const next = open === n.id ? null : n.id;
        setOpen(next);
        setParams(next ? { need: next } : {}, { replace: true });
      }}
      onRule={(r: Rule, need: Need) => (setDone(false), setRule(presetOf(r, need, m)))}
      onTool={(t: Tool) => (setDone(false), setTool(t.tool))}
    />
  );
  const list = "card divide-y divide-slate-100 overflow-hidden dark:divide-slate-800";
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">What do you need?</h2>
        <p className="muted mt-1 text-sm">Describe it in your own words. You get the rule that does it, already filled in as far as it can be.</p>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <input className="input pl-9" value={q} onChange={(e) => (setQ(e.target.value), setOpen(null), setDone(false))} placeholder="Such as: a couple who can't work the same shift" aria-label="What do you need?" />
        </div>
      </div>
      {done && (
        <Alert tone="success" title="Added">
          It counts from the next time you generate. You can change or remove it in the list of constraints. <HelpLink to="impossible">What if there is no timetable after that?</HelpLink>
        </Alert>
      )}
      <p className="sr-only" role="status">
        {found ? (found.length ? `${found.length} found` : "Nothing close to that") : ""}
      </p>
      {found ? (
        found.length ? (
          <ul className={list}>{found.map(card)}</ul>
        ) : (
          <div className="card p-6 text-sm">
            <p className="font-medium">Nothing here is close to that.</p>
            <p className="muted mt-1">
              Try other words, or clear the box to see all {needs.length} needs. FET has many more rules, listed by name when you add one to the{" "}
              <Link className="underline" to="../data/time-constraints" relative="path">
                time constraints
              </Link>{" "}
              or the{" "}
              <Link className="underline" to="../data/space-constraints" relative="path">
                space constraints
              </Link>
              .
            </p>
          </div>
        )
      ) : (
        TOPICS.map((t) => (
          <section key={t} aria-label={t}>
            <h3 className="mb-2 text-sm font-semibold">{t}</h3>
            <ul className={list}>{needs.filter((n) => n.topic === t).map(card)}</ul>
          </section>
        ))
      )}
      {rule && <ConstraintDialog open onOpenChange={(o) => !o && setRule(null)} onDone={() => setDone(true)} model={m} space={false} preset={rule} />}
      {tool && <ShiftsDialog tool={tool} model={m} onClose={() => setTool(null)} onDone={() => setDone(true)} />}
    </div>
  );
}
