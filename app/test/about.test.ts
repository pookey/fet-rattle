// The About page quotes the patches: every quoted line must be in the patch, in the same order.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXCERPTS, type Excerpt } from "../web/src/pages/about-fet/excerpts.js";
import { CHANGES } from "../web/src/pages/about-fet/changes.js";
import { CHECKS, FEATURES, FIXES, OTHER, SAME, TOOLS } from "../web/src/pages/about-fet/pick.js";
import { IN_THE_APP } from "../web/src/pages/about-fet/status.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SEARCH = "patches/fet-7.14.1-search/";

describe("the About page's code", () => {
  it("says that the new search is in the app only if its patches are here", () => {
    expect(existsSync(path.join(ROOT, SEARCH))).toBe(IN_THE_APP.newSearch);
  });

  it("says that the check for impossible timetables is in the app only if it is", () => {
    expect(existsSync(path.join(ROOT, "app/src/engine/possible.ts"))).toBe(IN_THE_APP.impossibleCheck);
  });

  for (const [name, x] of Object.entries(EXCERPTS) as [string, Excerpt][]) {
    if (x.patch.startsWith(SEARCH) && !IN_THE_APP.newSearch) continue; // not here yet; the test above fails once they are
    it(`${name} is quoted from ${path.basename(x.patch)}`, () => {
      const patch = "\n" + readFileSync(path.join(ROOT, x.patch), "utf8");
      let from = 0;
      for (const piece of x.code.split("\n…\n")) {
        const at = patch.indexOf("\n" + piece + "\n", from);
        expect(at, piece).toBeGreaterThanOrEqual(0);
        from = at + piece.length + 1;
      }
    });
  }
});

describe("the About page's list to pick from", () => {
  const page = readFileSync(path.join(ROOT, "app/web/src/pages/About.tsx"), "utf8");
  for (const p of [...FIXES, ...FEATURES, ...SAME, ...OTHER, ...CHECKS, ...TOOLS]) {
    it(`${p.title}: its files, size and links are right`, () => {
      for (const f of [...(p.patch ? [p.patch] : []), ...(p.files ?? [])]) expect(existsSync(path.join(ROOT, f)), f).toBe(true);
      if (p.more) expect(page).toContain(`id="${p.more}"`);
      if (!p.patch) return;
      const lines = readFileSync(path.join(ROOT, p.patch), "utf8").split("\n");
      expect([lines.filter((l) => /^\+(?!\+\+ )/.test(l)).length, lines.filter((l) => /^-(?!-- )/.test(l)).length]).toEqual(p.size);
      expect(p.needs.startsWith("Works alone")).toBe(p.patch.includes("-fixes/") || p.patch.includes("-features/") || p.patch.includes("-single/") ? !p.patch.includes("search-2") : p.patch.includes("/0001-"));
    });
  }

  it("lists its changes with the newest first", () => {
    const dates = CHANGES.map((c) => c.date);
    expect(dates).toEqual([...new Set(dates)].sort().reverse());
    for (const c of CHANGES.flatMap((x) => x.what)) if (c.to) expect(page).toContain(`id="${c.to}"`);
  });

  it("links only to entries that exist", () => {
    const ids = [...FIXES, ...FEATURES, ...SAME, ...OTHER, ...CHECKS, ...TOOLS].map((p) => p.id);
    expect(new Set(ids).size, "two entries with one id").toBe(ids.length);
    for (const [, id] of page.matchAll(/#(pick-[a-z0-9-]+)/g)) expect(ids).toContain(id);
  });
});
