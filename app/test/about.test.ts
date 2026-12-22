// The About page quotes the patches: every quoted line must be in the patch, in the same order.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXCERPTS, type Excerpt } from "../web/src/pages/about-fet/excerpts.js";
import { IN_THE_APP } from "../web/src/pages/about-fet/status.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SEARCH = "patches/fet-7.14.0-search/";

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
