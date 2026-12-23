// The plain-language guide: questions.md read into groups, questions and blocks. The app's Help page shows the lines for the app,
// and scripts/guide-fet.ts writes an edition for FET with the lines for FET instead. The text avoids the app's own features outside
// the "In Timetabler:" lines, so that FET can use it.
//
// The Markdown is a small part of the usual one: "## " a group, "### Question {#id}", paragraphs, "- " and "1. " lists, **bold** and
// [words](address). An answer ends with "In FET:", "In Timetabler:" and "Forum:" (topic numbers) lines. Anything else is refused.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

export type Span = { text: string; bold?: boolean; to?: string };
export type Block = { kind: "p"; spans: Span[] } | { kind: "ul" | "ol"; items: Span[][] };
export interface Question {
  id: string;
  title: string;
  blocks: Block[];
  inFet: Span[];
  /** Missing where the app has nothing to add. */
  inApp?: Span[];
  forum: number[];
}
export interface Group {
  title: string;
  questions: Question[];
}

export const forumLink = (topic: number) => `https://lalescu.ro/liviu/fet/forum/index.php?topic=${topic}.0`;

export function spans(text: string): Span[] {
  const out: Span[] = [];
  let from = 0;
  for (const m of text.matchAll(/\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push(m[1] !== undefined ? { text: m[1], bold: true } : { text: m[2], to: m[3] });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}

export function readGuide(markdown: string): Group[] {
  const groups: Group[] = [];
  let q: Question | undefined;
  const fail = (n: number, why: string): never => {
    throw new Error(`questions.md, line ${n + 1}: ${why}`);
  };
  markdown.split(/\r?\n/).forEach((line, n) => {
    if (!line.trim()) return;
    let m: RegExpExecArray | null;
    if ((m = /^## (.+)$/.exec(line))) {
      groups.push({ title: m[1], questions: [] });
      q = undefined;
    } else if ((m = /^### (.+) \{#([a-z0-9-]+)\}$/.exec(line))) {
      const g = groups.at(-1) ?? fail(n, "a question before the first group");
      q = { id: m[2], title: m[1], blocks: [], inFet: [], forum: [] };
      g.questions.push(q);
    } else if (/^#/.test(line)) {
      fail(n, "a heading must be a group, or a question with its {#id}");
    } else if (!q) {
      fail(n, "text outside a question");
    } else if ((m = /^In FET: (.+)$/.exec(line))) {
      q.inFet = spans(m[1]);
    } else if ((m = /^In Timetabler: (.+)$/.exec(line))) {
      q.inApp = spans(m[1]);
    } else if ((m = /^Forum: (\d+(?:, \d+)*)$/.exec(line))) {
      q.forum = m[1].split(", ").map(Number);
    } else if ((m = /^(-|\d+\.) (.+)$/.exec(line))) {
      const kind = m[1] === "-" ? "ul" : "ol";
      const last = q.blocks.at(-1);
      if (last?.kind === kind) last.items.push(spans(m[2]));
      else q.blocks.push({ kind, items: [spans(m[2])] });
    } else {
      q.blocks.push({ kind: "p", spans: spans(line) });
    }
  });
  return groups;
}

const plain = (s: Span[]) => s.map((x) => x.text).join("");

/** The questions that hold every word searched for, in the title or the answer. */
export function searchGuide(groups: Group[], search: string): Group[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  const holds = (q: Question) => {
    const text = [q.title, ...q.blocks.map((b) => (b.kind === "p" ? plain(b.spans) : b.items.map(plain).join(" "))), plain(q.inFet), plain(q.inApp ?? [])].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  };
  return groups.map((g) => ({ ...g, questions: g.questions.filter(holds) })).filter((g) => g.questions.length);
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const html = (s: Span[]) => s.map((x) => (x.bold ? `<strong>${escape(x.text)}</strong>` : x.to ? `<a href="${escape(x.to)}">${escape(x.text)}</a>` : escape(x.text))).join("");

/** The edition for FET: one page of plain HTML with no scripts, that mentions FET's menus and not the app. */
export function fetEdition(groups: Group[]): string {
  const out = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>FET: common questions in plain words</title>",
    "<style>",
    "body { font-family: sans-serif; line-height: 1.5; max-width: 45em; margin: 2em auto; padding: 0 1em; }",
    "h2 { margin-top: 2.5em; } h3 { margin-top: 2em; }",
    ".where { border-left: 3px solid #888; padding-left: 0.8em; }",
    ".more { font-size: 0.85em; }",
    "</style>",
    "</head>",
    "<body>",
    "<!-- Written by app/scripts/guide-fet.ts from app/src/help/questions.md: change that file, not this one. -->",
    "<h1>FET: common questions in plain words</h1>",
    "<p>Answers to the questions that come up most often on FET's forum, checked against FET 7.14.1. This is not an official FET document. It may be used under the GNU Affero General Public License, version 3 or later, as FET itself.</p>",
    "<ul>",
    ...groups.map((g) => `<li>${escape(g.title)}\n<ul>\n${g.questions.map((q) => `<li><a href="#${q.id}">${escape(q.title)}</a></li>`).join("\n")}\n</ul>\n</li>`),
    "</ul>",
  ];
  for (const g of groups) {
    out.push(`<h2>${escape(g.title)}</h2>`);
    for (const q of g.questions) {
      out.push(`<h3 id="${q.id}">${escape(q.title)}</h3>`);
      for (const b of q.blocks) out.push(b.kind === "p" ? `<p>${html(b.spans)}</p>` : `<${b.kind}>\n${b.items.map((i) => `<li>${html(i)}</li>`).join("\n")}\n</${b.kind}>`);
      out.push(`<p class="where"><strong>In FET:</strong> ${html(q.inFet)}</p>`);
      if (q.forum.length) out.push(`<p class="more">On the forum: ${q.forum.map((t) => `<a href="${forumLink(t)}">topic ${t}</a>`).join(", ")}</p>`);
    }
  }
  out.push("</body>", "</html>", "");
  return out.join("\n");
}
