# Patches that go on plain FET, one by one

FET's developers may want one change and not the whole series, so `patches/fet-7.14.1-single` has each change by itself where that is possible, and
`patches/fet-7.14.1-fixes` has a correction of a mistake in FET. The About page lists them (`docs/status/about-page.md`).

Everything below: 2026-12-23, a shared 4-processor cloud container (x86-64), GCC 15.3, Qt 6.12, FET's own build options.

## The same timetables
| Check of 0001 and the six speed patches of `-single`, each alone on FET 7.14.1 | Result, for each of the seven |
|---|---|
| The whole search, step by step, on all of FET's examples, 0.7 s of search each | 265 the same, 0 different, 2 left out as before (`docs/status/fet-speed.md`) |
| The same on 160 files of `random_cases.py` (seed 41) and `oracle/cases`, 0.4 s each | 122 the same, 0 different, 95 left out, most of them impossible |

Each compiles with `-Wall -Wextra` without warnings, also with Qt 5.15, except 0001 (the copy on FET's forum does).
The series was also built after each patch from 0001 to 0009.

## Speed
Time of the search alone for the same steps, 2.5 s of the original's search on each of the 16 files of `quick` and `long`, 3 rounds on 3 processors, the middle one of each file,
geometric mean. One file is too short to count. The original against itself: 1.00, and 0.92 to 1.13 on single files, so differences of about 2% in the mean say nothing.

| One patch alone | Speed | | The series up to | Speed |
|---|---|---|---|---|
| 0001 check only who has each constraint | 1.11 | | 0005 | 1.54 |
| fewer allocations | 1.10 | | 0006 | 1.67 |
| choose rooms | 1.09 | | 0007 | 1.96 |
| count hours and gaps | 1.06 | | 0008 | 2.01 |
| shorter loops | 1.03 | | 0009 | 2.07 |
| teachers in common | 1.02, and 1.5 on `test_Benahmed8` | | | |
| random numbers | 1.01 | | | |

On a quiet server the series gave 1.55 up to 0005 and 2.07 for all (`oracle/bench/RESULTS.md`), so these agree. The gains of the first five multiply to 1.45.
"Teachers in common" on 14 exam files: 1.04, nearly all of it from two of them.

## The new search
`search-1`, and both, on plain FET, against FET 7.14.1. `search_compare.py compare`, 20 of the 57 `held-out` files (drawn at random), 3 seeds, at most 60 s, 4 runs at a time:

| Build | Speed, processor time per timetable found | 95% interval | Solved | Soft conflicts |
|---|---|---|---|---|
| FET 7.14.1 | 1 | | 24 of 60 | 1.00 |
| `search-1` | 3.4 | 2.7 to 4.5 | 48 of 60 | 1.05 |
| `search-1` and `search-2` | 9.5 | 7.2 to 14.1 | 54 of 60 | 1.04 |

- A file that a build never solves counts as half solved, and FET solved 9 of the 20 in none of its three runs, so the true gain on those may be larger.
- `search-1` was slower on one file: Insight_Learning_Centre2, 1 of 3 solved instead of 2. Both together solved it 3 times.
- **It is the same search as in the app's New search**: on 88 of FET's examples (every third one, 0.3 s each) the same steps as with the nine speed patches below it, 0 different. So the checks
  of timetables in `docs/status/fet-search.md` hold for these too. `search_compare.py check` on 32 more timetables, 8 files with 2 seeds and both builds: 0 wrong.

## The correction
`patches/fet-7.14.1-fixes/README.md`: 29 and 4 of 200 seeds crashed on the two test files, 0 with the patch. The app's engines all have the mistake, since they make FET's timetables.

## Commands
    oracle/bench/bench.sh build stock-trace single-shorter-loops-trace
    oracle/bench/bench.sh same --patched single-shorter-loops-trace --seconds 0.7
    oracle/bench/bench.sh build stock single-search-1-stop-evaluating-a-slot-that-cannot-be-chosen
    oracle/bench/bench.sh search compare --builds stock single-search-1-stop-evaluating-a-slot-that-cannot-be-chosen --seeds 3 --limit 60

The measurements here ran the same scripts and builds outside Docker. The new build names in `build.sh` were only checked for syntax, not run in its image.

## Not done
- FET's window, Windows and macOS. The timings on a quiet machine.
- Two of these patches on top of each other: use the series.
