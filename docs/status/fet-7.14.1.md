# Moving to FET 7.14.1

FET 7.14.1 came out on 2026-12-22. Everything here now uses it, except the Rattle crates and folder listed under "Still on 7.14.0".

## What changed in FET
- **The search is the same**: `generate.cpp` and `generate.h` are byte for byte those of 7.14.0. So are the constraints, the file format apart from the version
  number, and the examples.
- **New checks before the search** (`checkRelationshipBetweenMinMaxHoursDailyRealDays` and `checkRelationshipBetweenActivityTagMinMaxHoursDailyRealDays` in
  `generate_pre.cpp`): a teacher or subgroup whose min hours daily is above its max is refused with a reason, also per real day and per activity tag. 7.14.0 searched in vain.
- In FET's window: max hours daily for students can now be added in the Mornings-Afternoons mode, a constraint's students set can be changed where it couldn't
  before, and a Help button no longer crashes. The app doesn't copy those windows: it takes the modes from the engine's source, which allowed this already.

## Changed here
- `app/`: the engine's version and hash, the version written into `.fet` files, and the "newer version" message (from 7.14.2 on).
- `patches/fet-7.14.1` and `patches/fet-7.14.1-search`: renamed. Apart from the version in their headers, the patches are the same.
- `tools/schema` run again on the new source: only the version number in its output changed. The same goes for `rattle/web_pages` and `rattle/web_remove`'s tables.
- `oracle/golden`: hashes and kept files from 7.14.1, made with the new `bench.sh run record`. The 60 cases that ran out of time stopped on the clock and can't be repeated,
  so they keep 7.14.0's files, marked `recorded_with`. 7.14.1 still starts on all of them.
- `rattle/xml_fet`, `xml_write`, `export_*`: the version number.

## Checked (cloud container, x86-64, 2026-12-22)
| Check | Result |
|---|---|
| `bench.sh run record --old 7.14.0 --new 7.14.1 --write` | 16,427 output files of the 264 solved or refused cases: the same but for the version number |
| `bench.sh same --seconds 1`: the search with the speed patches against stock's, step by step | 265 the same, 0 different, 2 left out as before |
| `bench.sh run check --candidate patched-clang-pgo-lto --timelimit 900`: the app's default engine | 262 of 262 solved golden cases the same |
| `bench.sh search check --builds search --set tuning` | 14 solved, 0 wrong |
| `check:w1 --skip-resolve`: reading and writing | 324 files byte for byte as FET 7.14.1 writes them, 114,038 descriptions equal |
| `tools/schema/verify.py` | 16,824 of 17,152 the same; on 256 the original aborts, 72 differ (below) |
| Three made-up files with min above max hours daily (students, teacher, activity tag) | refused by 7.14.1; two with the new message, the students' one first with an older one |
| `npm test`, `npm run typecheck` | 140 passed; clean |
| `e2e/w4.ts` and `e2e/public.ts` in the built image | passed: all three engines generate, Original FET and Faster FET alike; About page without accessibility faults |
| `check:w4 --ids 'cases__*'`: the 57 hand-made golden cases through the app | 56 solved and 1 refused, as recorded |
| The teacher file above, through the app | the Generate page shows FET's new message |
| `bazel build` of `xml_fet`, `xml_write`, `export_text`, `export_html`, `export_html_tables`, `export_html_stats`, `export_cli` | proved and built |
| `oracle/export/compare.py` on the 168 golden cases solved in under a second | 9,744 of 9,744 files as FET 7.14.1 writes them |

The 72: damaged files with an hour that doesn't exist. This run used the app's `readwrite` image, a release build, where FET reads past the end of a list. The image of
`tools/schema/reference` stops there instead, and 256 + 72 are the 328 it stopped on in `docs/status/1a.md`. The code concerned did not change.

## Still on 7.14.0
`rattle/precompute*`, `rattle/generate_*`, `rattle/valid` and `oracle/trial` belong to the work on the port that is under way. It has to add the new checks to `precompute`;
until then the port searches, or says "not supported yet", where 7.14.1 refuses. `oracle/cases` keep `version="7.14.0"` in their files, which FET 7.14.1 reads without a message.

## The next release of FET
1. Compare the sources. Change the version (`git grep -l` it), the hash in `app/Dockerfile`, and the three "newer version" tests (`read.ts`, `model.py`, `version.rt`).
2. Run `tools/schema/extract.py`, `dayhour.py`, `rattle_tables.py` and the two table scripts in `rattle/web_*/tools`, and look at what changed.
3. Build `stock` and run `bench.sh run record` without `--write`. If more than the version number differs, the search changed: make the golden results again (`docs/status/1b.md`).
4. Run the checks above, and update the About page (`docs/status/about-page.md`).

## Not run
The re-solve half of `check:w1`, `check:w4` on FET's own examples, the timings, and anything on arm64. The app's Dockerfile builds there as before, but this was not tried.
