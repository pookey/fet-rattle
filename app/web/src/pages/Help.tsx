// The questions that come up most often about FET, answered in plain words (src/help/questions.md). Each has its own address,
// /help#id, which opens it: the app's pages link to them through HelpLink.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { ChevronDown, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { type Block, forumLink, type Question, readGuide, searchGuide, type Span } from "../../../src/help/guide";
import questions from "../../../src/help/questions.md?raw";
import { PublicPage } from "../components/PublicPage";

const GUIDE = readGuide(questions);
const LINK = "text-accent-700 underline underline-offset-2 dark:text-accent-100";

const Text = ({ spans }: { spans: Span[] }) =>
  spans.map((s, i) =>
    s.bold ? (
      <strong key={i} className="font-semibold">
        {s.text}
      </strong>
    ) : s.to ? (
      <a key={i} className={LINK} href={s.to}>
        {s.text}
      </a>
    ) : (
      s.text
    ),
  );

function Part({ block }: { block: Block }) {
  if (block.kind === "p")
    return (
      <p>
        <Text spans={block.spans} />
      </p>
    );
  const List = block.kind;
  return (
    <List className={`space-y-1.5 pl-5 ${List === "ul" ? "list-disc" : "list-decimal"}`}>
      {block.items.map((s, i) => (
        <li key={i}>
          <Text spans={s} />
        </li>
      ))}
    </List>
  );
}

function Answer({ q, open, onToggle }: { q: Question; open: boolean; onToggle: (open: boolean) => void }) {
  return (
    <details id={q.id} open={open} onToggle={(e) => onToggle(e.currentTarget.open)} className="group card scroll-mt-20">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-3.5 [&::-webkit-details-marker]:hidden">
        <h3 className="font-medium">{q.title}</h3>
        <ChevronDown aria-hidden className="size-4 shrink-0 opacity-60 transition-transform group-open:rotate-180" />
      </summary>
      <div className="max-w-3xl space-y-3 px-5 pb-5 text-sm leading-relaxed">
        {q.blocks.map((b, i) => (
          <Part key={i} block={b} />
        ))}
        <dl className="space-y-2 rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/50">
          {q.inApp && (
            <div>
              <dt className="font-semibold">In Timetabler</dt>
              <dd>
                <Text spans={q.inApp} />
              </dd>
            </div>
          )}
          <div>
            <dt className="font-semibold">In the FET program</dt>
            <dd>
              <Text spans={q.inFet} />
            </dd>
          </div>
        </dl>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          <a className="underline underline-offset-2" href={`#${q.id}`}>
            Link to this answer
          </a>
          {q.forum.length > 0 && <> · Asked on FET's forum: </>}
          {q.forum.map((t, i) => (
            <span key={t}>
              {i > 0 && ", "}
              <a className="underline underline-offset-2" href={forumLink(t)}>
                topic {t}
              </a>
            </span>
          ))}
        </p>
      </div>
    </details>
  );
}

export function Help() {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string, on: boolean) => setOpen((was) => (was.has(id) === on ? was : new Set(on ? [...was, id] : [...was].filter((x) => x !== id))));
  // The address's #id opens that answer, on arrival and when a link inside the page is followed.
  const [goTo, setGoTo] = useState<{ id: string } | null>(null);
  useEffect(() => {
    const go = () => {
      const id = window.location.hash.slice(1);
      if (!GUIDE.some((g) => g.questions.some((q) => q.id === id))) return;
      setSearch("");
      toggle(id, true);
      setGoTo({ id });
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);
  useEffect(() => {
    if (goTo) document.getElementById(goTo.id)?.scrollIntoView();
  }, [goTo]);
  const groups = searchGuide(GUIDE, search);
  const found = groups.reduce((n, g) => n + g.questions.length, 0);
  return (
    <PublicPage title="Help" lead="The questions people ask most about making a timetable with FET, answered in plain words. FET is the engine behind Timetabler, so the answers hold for both.">
      <div className="relative max-w-xl">
        <Search aria-hidden className="pointer-events-none absolute top-3 left-3 size-4 text-slate-400" />
        <input type="search" className="input py-2.5 pl-9" placeholder="Search, for example: rooms" aria-label="Search the questions" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
        {search.trim() ? (found ? `${found} ${found === 1 ? "answer" : "answers"} found.` : "No answers found. Try fewer or other words.") : ""}
      </p>
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="mt-8">
          <h2 className="text-xl font-semibold">{g.title}</h2>
          <div className="mt-3 space-y-2">
            {g.questions.map((q) => (
              <Answer key={q.id} q={q} open={open.has(q.id)} onToggle={(on) => toggle(q.id, on)} />
            ))}
          </div>
        </section>
      ))}
      <p className="mt-10 text-sm text-slate-600 dark:text-slate-300">
        Not answered here? Ask on{" "}
        <a className={LINK} href="https://lalescu.ro/liviu/fet/forum/">
          FET's forum
        </a>
        , where its authors and other schools help. These answers were checked against FET 7.14.1. They are ours, not an official FET document.
      </p>
    </PublicPage>
  );
}
