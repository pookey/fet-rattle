# The About page

`/about` tells FET's developers what this project changed in FET, with excerpts from the patches, the measurements, the checks and the
downsides. Anyone can read it without signing in.

- `app/web/src/pages/About.tsx` has the text. `about-fet/parts.tsx` has the chart and diagrams. `about-fet/excerpts.ts` has the code, copied from the patches.
- **`about-fet/pick.ts` is the list from which FET's developers can pick**: each change, idea or tool by itself, with its gain, needs, size and risk. Anything new
  that could be useful to FET goes there first. Its patches: `patches/fet-7.14.1`, `-single` (each goes on plain FET) `-fixes` (mistakes in FET) and `-features` (additions).
- **`about-fet/changes.ts` is the page's list of changes.** Add a line with every change to the page that a returning reader would want to know of. The first date is shown at the top.
- Only mistakes in FET that a run has shown go on the page. Other oddities are in the status files `5p` to `5t`.
- **`about-fet/status.ts` says which parts are in the app.** Change `newSearch` when `patches/fet-7.14.1-search` is merged, and `impossibleCheck`
  when `docs/status/impossible.md` is. The page's words and links follow.
- The figures come from `oracle/bench/RESULTS.md` and `docs/status/` (`fet-speed`, `fet-single`, `fet-build`, `fet-search`, `solver-research`, `impossible`).
  Nothing checks them automatically, so change the page when those change.
- Links to the code need `FET_SOURCE_URL`. Without it, the page shows paths instead.

## Checked
- `test/about.test.ts`: every quoted line is in its patch, in order. The list's patches and files exist, and the sizes and links are right. It also fails if a flag in `status.ts` does not match what the repository has.
- `e2e/public.ts`: opens signed out and signed in, no accessibility faults (axe) in light and dark. No sideways scrolling at 390 pixels.
- Read against FET 7.14.0's `generate.cpp`: the levels, the call limit, the use of `triedRemovals`, and the limit of two activities a day. `oracle/cpsat/explain.py` was run again on EEBLJ-Diurno.

- 2026-12-23: read again, with the Features page, against everything merged up to PR 74. All fifteen patches that go together were built as one (the README of `fet-7.14.1-features`).

FET's developers haven't reviewed the page.
