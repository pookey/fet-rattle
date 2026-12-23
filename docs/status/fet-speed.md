# Faster fet-cl by source patches

The nine patches in `patches/fet-7.14.1/` make FET **2.07 times as fast** and leave its search exactly the same. Built as the app builds them
(`docs/status/fet-build.md`) they give **2.42**: 60 seconds become 25. The first five alone, as posted on FET's forum, give 1.55 and 1.87.
All figures: `oracle/bench/RESULTS.md`. Patches 0006 to 0009 came later. They bring over the data layout that made the Rattle trial fast
(`docs/status/rattle-speed.md`): a person's week, and each day, as bits.

## Patches 0006 to 0009
| Check, with all nine patches and FET 7.14.1 on x86-64 | Result |
|---|---|
| `bench.sh same`: the whole search, step by step, on all of FET's examples | 265 the same, 0 different, 2 left out as before |
| `bench.sh same` on 400 files of `random_cases.py` (seeds 21 and 22) and `oracle/cases` | 216 the same, 0 different, 241 left out |
| `bench.sh run check --candidate patched patched-clang-pgo-lto`: every output file of the 262 solved golden cases | 524 of 524 runs the same |
| `all_timings.sh`: the timed runs of 86 and 16 files, two sets of seeds | every output file the same |
| "New search", refitted, against "New search" before, with other seeds | 285 files the same, 0 different, 39 too slow to compare |

- **What the checks found.** The first version of 0008 gave another search on one example (`Spain/3-school/primaria`): in a slot with a "not allowed" weight below 100%, it
  went on to the min days check, and so drew random numbers, where FET stops at an activity that can't be moved. The 9 quick cases had not shown it.
- **Planted bugs**: all 6 aimed at the new code are noticed by `same` (bits of immovable activities not removed, the mistake above, only the first hour of a long activity
  looked at, any two activities taken to share a teacher, rooms forgotten when a slot is dropped, an old day's bits kept).
- **0007's list of conditions** has 138. Each was switched off in turn where a test file needs it: 78 of 124 changed a search. For the other 46 no file
  reaches a point where that check decides something, and 14 have no file. So the whole list was also compared with each check's own condition in `randomSwap`, by a
  script and by reading: none is missing. Tests alone would not show a mistake there.
- **One file is slower than stock** with the Clang build: the exams file `test_13_03_26`, by 5%. With stock's options the first five patches make it 1.28 times as fast, so it is probably the build.

The rest of this file is about patches 0001 to 0005 alone, measured before.

## Patches 0001 to 0005
Stock `fet-cl` 7.14.0 runs about **1.55 times as fast** with these five, with stock's compiler options.
The figures below are for 7.14.0. The search code is the same in 7.14.1, which the patches are now for: `docs/status/fet-7.14.1.md`.

### Speed
`oracle/bench/bench.sh run time --candidate patched` on a 4-CPU cloud container (Xeon 2.1 GHz), 2026-12-22. CPU time of the whole program,
each run paired with stock's on the same CPU, two CPUs in use. A figure of 1.5 means that stock takes 1.5 times as long.

| Cases | Speedup | 95% interval | Stock | Patched | Peak memory |
|---|---|---|---|---|---|
| quick: 9 cases, 2 seeds, 3 repeats | 1.58 | 1.53 to 1.62 | 934 CPU s | 600 CPU s | 45 to 49 MB |
| long: 7 cases, 1 seed, 3 repeats | 1.55 | 1.53 to 1.56 | 944 CPU s | 617 CPU s | 35 to 39 MB |

The gain depends on the timetable. The least is 1.23 (Egypt, Dakahlia) and 1.24 (exams, Benahmed8), the most 1.86 (terms example) and 2.13 (farabi432).

### Checks that the results are the same
| Check | Result |
|---|---|
| `bench.sh run check --candidate patched --timelimit 900`: every output file of every solved golden case | 262 of 262 the same |
| `bench.sh run time`, above, also with a second seed set | every output file the same |
| `bench.sh same --seconds 1`: the whole search, step by step, on all of FET's examples | 265 the same, 0 different, 2 left out |
| `bench.sh same oracle/work/random oracle/cases --seconds 0.4 --limit 6 --seed 77`, after making 300 files with `random_cases.py` (seeds 11 and 12) | 174 the same, 0 different, 183 left out |

`same` compares a hash of all times, rooms, random-number states and call counts at each step, so it also covers searches that don't finish. The 2 examples
left out: FET refuses `Brazil/3/ACHILES-MANHA`, and doesn't complete one step of `Brazil/2/EEBLJ-Diurno` in 60 s. Most random files are left out because
they are impossible.

- **Coverage** (gcov): the examples and hand-made cases run 489 of the 535 changed lines that can run, and 509 with 231 more such random files, all of which gave the same search too. The other 26 were read
  against the original, not run: 19 only change the type of a list or skip an unplaced activity, 6 are in room choice, 1 is a student constraint
  on mornings (`SBG_MORNING_INTERVAL_MAX_DAYS`).
- **Planted bugs**, to see that `same` notices them, on the random files, `oracle/cases` and the Greek examples: leaving out one rare constraint
  (`TCH_MAX_HOURS_ALL_AFTERNOONS`) gives 1 file that differs. Not noting which days changed for students (0003) gives 36.

## What is not the same
- The patches leave out some of the `assert`s that stock FET keeps in release builds (`patches/fet-7.14.1/README.md`). If FET had a bug that one of those would
  catch, stock would stop and the patched program would go on.
- With a time limit, the patched program gets further before it stops, so what it has by then differs. That is the point of it.

## Where the time goes
- In stock, choosing rooms took 20 to 83% in four profiled cases. The rest is spread thinly over about a hundred checks in `randomSwap`, for every time slot.
- What is left can't be shortened much without changing the search: ordering the slots (7 to 19%) and drawing random numbers (2 to 7%) have to happen
  in the same way and number. (0008 later found cheaper ways to do both.) After 0009 the rest is spread out: the clash check 6 to 16%, putting an activity into the
  tables and taking it out 8 to 11%, then rooms and random numbers.

## Ideas that would change the search
Since tried: `docs/status/fet-search.md`. Idea 1 is done in part already in 7.14.0, which stops at a slot without conflicts.
Each gives other timetables for the same seeds, so they need many seeds per case and the time to a full timetable as the measure, not the time per step.
1. **Stop early.** FET evaluates every slot of an activity even after it has found one without conflicts. Skipping the rest saves their checks, but also
   the random numbers these draw. Likely the largest gain per step.
2. **Several seeds at once**, taking the first timetable found. The search time varies a lot from seed to seed (liceo-scientifico: 18 s and 95 s), so this can beat any of the above on a
   machine with idle CPUs, and it needs no change to FET: the web app's worker could start several `fet-cl`. Worth trying first.
3. **A cheaper random generator and slot order.** At most the 10 to 25% above.
4. **Other limits** on recursion depth and number of calls. The effect can go either way and would need tuning on many files.

## For the next agent
- Build tuning (compiler options, profile-guided builds) is separate work, and combines with these patches: apply them first, since a profile depends on the source.
- The app applies every patch in the folder (`app/Dockerfile`). Its About page quotes some of them (`app/test/about.test.ts` checks the quotes), and takes its speeds from
  `oracle/bench/all_timings.sh` through `oracle/bench/about_figures.py`.
- After changing a patch or moving to a newer FET: `bench.sh build stock patched stock-trace patched-trace`, then the first, third and fourth checks above.
