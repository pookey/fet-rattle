# The About page

`/about` tells FET's developers what this project changed in FET, with excerpts from the patches, the measurements, the checks and the
downsides. Anyone can read it without signing in.

- `app/web/src/pages/About.tsx` has the text. `about-fet/parts.tsx` has the chart and diagrams. `about-fet/excerpts.ts` has the code, copied from the patches.
- **`about-fet/status.ts` says which parts are in the app.** Change `newSearch` when `patches/fet-7.14.0-search` is merged, and `impossibleCheck`
  when `docs/status/impossible.md` is. The page's words and links follow.
- The figures come from `oracle/bench/RESULTS.md` and `docs/status/` (`fet-speed`, `fet-build`, `fet-search`, `solver-research`, `impossible`).
  Nothing checks them automatically, so change the page when those change.
- Links to the code need `FET_SOURCE_URL`. Without it, the page shows paths instead.

## Checked
- `test/about.test.ts`: every quoted line is in its patch, in order. It also fails if a flag in `status.ts` does not match what the repository has.
- `e2e/public.ts`: opens signed out and signed in, no accessibility faults (axe) in light and dark. No sideways scrolling at 390 pixels.
- Read against FET 7.14.0's `generate.cpp`: the levels, the call limit, the use of `triedRemovals`, and the limit of two activities a day. `oracle/cpsat/explain.py` was run again on EEBLJ-Diurno.

FET's developers haven't reviewed the page.
