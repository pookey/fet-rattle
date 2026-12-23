// The plain-language guide (src/help): it reads, its links lead somewhere, FET's edition is up to date and doesn't mention the app.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type Block, fetEdition, readGuide, searchGuide, type Span, spans } from "../src/help/guide.js";

const APP = path.resolve(import.meta.dirname, "..");
const guide = readGuide(readFileSync(path.join(APP, "src/help/questions.md"), "utf8"));
const all = guide.flatMap((g) => g.questions);
const ids = all.map((q) => q.id);
const inBlock = (b: Block): Span[] => (b.kind === "p" ? b.spans : b.items.flat());

describe("the guide", () => {
  it("gives every question its own id, an answer and the place in FET", () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const q of all) {
      expect(q.blocks.length, q.id).toBeGreaterThan(0);
      expect(q.inFet.length, q.id).toBeGreaterThan(0);
    }
  });

  it("links only to answers that exist, and leaves no Markdown unread", () => {
    for (const q of all)
      for (const s of [...q.blocks.flatMap(inBlock), ...q.inFet, ...(q.inApp ?? [])]) {
        if (s.to?.startsWith("#")) expect(ids, q.id).toContain(s.to.slice(1));
        else if (s.to) expect(s.to).toMatch(/^https:\/\//);
        expect(s.text, q.id).not.toMatch(/\*\*|\]\(|`/);
      }
  });

  it("mentions the app only in the lines for the app", () => {
    for (const q of all) for (const s of [...q.blocks.flatMap(inBlock), ...q.inFet]) expect(s.text, q.id).not.toMatch(/Timetabler/);
  });

  it("has every answer that the app's pages link to", () => {
    const web = path.join(APP, "web/src");
    const linked = readdirSync(web, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => [...readFileSync(path.join(web, f), "utf8").matchAll(/<HelpLink to="([^"]+)"|"\/help#([a-z0-9-]+)"/g)].map((m) => m[1] ?? m[2]));
    expect(linked.length).toBeGreaterThan(0);
    for (const id of linked) expect(ids).toContain(id);
  });

  it("is the same in FET's edition (npm run guide:fet)", () => {
    expect(readFileSync(path.join(APP, "../docs/guide/fet-questions.html"), "utf8")).toBe(fetEdition(guide));
  });
});

describe("reading the guide", () => {
  it("reads bold words and links", () => {
    expect(spans("a **b** [c](#d).")).toEqual([{ text: "a " }, { text: "b", bold: true }, { text: " " }, { text: "c", to: "#d" }, { text: "." }]);
  });

  it("refuses what it doesn't know, with the line", () => {
    expect(() => readGuide("## G\n\n### Without an id\n")).toThrow("line 3");
    expect(() => readGuide("## G\nstray\n")).toThrow("line 2");
    expect(() => readGuide("### Q {#q}\n")).toThrow("line 1");
  });

  it("finds the questions that hold every word", () => {
    const found = searchGuide(guide, "GYM rooms").flatMap((g) => g.questions.map((q) => q.id));
    expect(found).toContain("rooms-shared");
    expect(found).not.toContain("random");
    expect(searchGuide(guide, "  ")).toBe(guide);
    expect(searchGuide(guide, "xyzzy")).toEqual([]);
  });

  it("writes text safely into HTML", () => {
    const html = fetEdition(readGuide('## G\n### A & <b> {#q}\n1 < 2 & [x](https://a.b/?c="d")\nIn FET: here\nForum: 12\n'));
    expect(html).toContain('<h3 id="q">A &amp; &lt;b&gt;</h3>');
    expect(html).toContain('1 &lt; 2 &amp; <a href="https://a.b/?c=&quot;d&quot;">x</a>');
    expect(html).toContain("topic=12.0");
  });
});
