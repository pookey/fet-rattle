# Other ways to solve timetables than FET's search

Research, 2026-12-22. Nothing here is used by the app. The code is in `oracle/cpsat/`, the results in `oracle/cpsat/results/`.
Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.

## Recommendation
1. **Add a general constraint solver (OR-Tools CP-SAT) beside FET, not in its place.** First to say that a timetable is impossible and why.
   It does this in seconds, and FET often can't do it at all.
2. **Then let it race FET for a timetable.** On the same four processors, two runs of FET plus the solver solved 40 of 56 hard files, against 38
   for four runs of FET, in 30% less time. FET won 29 of those 40 and the solver 11.
3. **Don't replace FET, and drop the hybrid.** Alone, the solver finished 17 of the 56. The hybrid was no better than FET.

Measure 2 again once FET's own search is faster (separate work): the solver's lead on some files may go, its proofs won't.

## What was built
- `solve.py`: a `.fet` file as a CP-SAT model, about 90 of FET's constraint types. Rules of 100% hold exactly; the others are left out, or with `--objective`
  broken as little as possible in FET's own measure. Anything not modelled gives "unsupported", never a silent skip.
- `explain.py`: cuts an impossible file down to a few constraints and lessons that already clash.
- `hybrid.py`: FET starts, then the solver repairs its fullest partial timetable piece by piece (fix-and-optimize, as in the winner of ITC 2019).
- `check.py` (FET itself confirms a timetable), `accepts.py`, `smaller.py`, `compare.py`, `impossible.py`: tests and measurements.

## Coverage
Of FET's 267 examples, 167 are in the modes Official and Terms. The 92 in Mornings-Afternoons and 8 in Block planning are unsupported, and so are about 10
types of constraint, such as minimum resting hours. In the comparison no constraint is dropped quietly: files with an unsupported one are left out for every method.
Rules under 100% are left out by the solver while it searches; FET takes them into account. See "Optional rules" below.

## Finding a timetable
56 files: every supported example that stock FET took 10 s or more for, or didn't solve in 60 s. Each method had four processors (cloud machine, 10 to 20% noise)
and 60 s; the solver alone had 20 s on the 37 files that FET had solved and 60 s on the others. FET is the app's fast build. FET confirmed every timetable of the solver.

| Method | Solved | Proved impossible |
| --- | --- | --- |
| FET, four runs with different seeds | 38 | 0 |
| Hybrid | 37 (36 by its FET runs, 1 by repair) | 0 |
| Solver alone | 17 (15 of them sooner than FET) | 1 |
| FET, two runs, and the solver with two processors | 40 | 1 |

- The last row was run on the 43 files that some method had solved or proved; the 13 others count as unsolved. On the 40 solved files its total was 599 s, against 861 s
  for FET, with 60 s counted for a file not solved. It was over 20% quicker on 18 files and slower on 7 (worst: 22 s became 44 s, 4.6 s became 15 s), because FET has half the processors.
- Large differences: Collegiate_Junior_School2 2 to 7 s in three runs (FET 26 to 58 s); terms-example-6 6 to 7 s and GSSS-FET-v1 2 to 4 s in three runs (FET: not in 60 s, one run).
  The solver fails on most of the large or tightly packed files that FET solves.
- The hybrid's one win (Liceo-2010, 25 s against 43 s) didn't repeat with two other seeds, and it lost two files there that FET solved.
- One run of FET instead of four solved 29 of the 38. This favours the four, as the 38 are those that they had solved.

**Optional rules.** The race takes the first timetable, and the solver's breaks more optional rules: 391 against FET's 137 for Collegiate, 47 against 6 for MHS_Covid_Final.
With `--objective` and 20 s in all it evens out (FET's figure in brackets): MHS_Covid_Final 1.9 (5.7), Collegiate 125 (137), shc-prelim-08 62 (105),
Arabic_Saudi_3 45 (39), 2008-09-difficult 36 (21). FET doesn't go on to improve a finished timetable; the solver can.

## Proving that there is none
`impossible.py` made 23 impossible files from examples that FET solves: a teacher with n lessons on n different days but only n - 1 days there, or two or three teachers
who need h hours with one class and share only h - 1.

| | Impossible, and says so | No answer |
| --- | --- | --- |
| FET, four runs, 20 s | 16, at once | 7 |
| Solver | 23, slowest 4.4 s | 0 |

- FET's refusals come from checks before the search. Its search never concludes that there is no timetable. In several files the change also left one lesson without any slot, which is
  what FET then reported, so those are easier than intended.
- The solver's reason took 0.8 s in the middle, 19 s at most.
- One of FET's own examples, EEBLJ-Diurno, is impossible: three lessons of one set are locked on the same day, and FET allows two at any weight. FET searches on without
  an answer. The solver proves it in under 1 s and names the four constraints in 2 s. Read by hand and correct.

## Faults found on the way
- Taking lessons away in `explain.py` made minimum rules fail by themselves, so some reasons were wrong (never the proofs). `smaller.py` now tests this.
- That test found a second fault: a rule under 100% became compulsory for several classes with the same timetable, which could have called a possible file impossible. Fixed. The hybrid
  was run again on the four comparison files it touched.
- An earlier misread tag had made two files look impossible. **So a claim of "impossible" from this prototype isn't proof to rely on without the checks below.**

## Checks, with real results
    P=python3 (with ortools 9.15), run from the root, with FET's examples unpacked in upstream/
    P oracle/cpsat/smaller.py --part 0/4 --seconds 100   (and 1/4, 2/4, 3/4)     74 files, 447 tests, 0 wrong
    P oracle/cpsat/compare.py --fet FET-CL --out OUT.jsonl --methods fet race      the table above
    P oracle/cpsat/impossible.py --fet FET-CL --out OUT.jsonl --files 8 --limit 20      23 of 23
    accepts.py on FET's timetables of 144 solved examples      124 accepted, 0 refused, 3 out of time, 17 unsupported
These are tests. Nothing here is proved, and no bugs were planted on purpose; the two faults above were real ones that the tests caught.

## What adopting it would take
1. **"Impossible, because ..." beside FET** (days, not weeks). A small Python process next to `fet-cl` in the worker's container, with OR-Tools (about 170 MB with its dependencies,
   Apache 2.0 licence). It says nothing for files it doesn't support. FET keeps running, and the app shows the reason as a list of the clashing rules and lessons, which a person can check.
   Before it is trusted: run the two tests above in CI, and check each reason independently, for instance with a small proved Rattle function.
2. **Racing FET** needs also: FET's confirmation of every timetable (`check.py`), a few seconds of improving optional rules, and a choice of how to split the processors.
3. **Every rule**: the Mornings-Afternoons and Block planning modes and the last constraint types. Comparable to the work done here, for modes the app also has to support.
4. Upkeep: a second description of FET's rules that has to follow FET. The reverse check (`accepts.py`) notices when they part.

## Not done
- Other solvers (MaxSAT, commercial integer programming), larger time limits, and other machines.
- Race results are from one seed, and FET's own runs vary a lot between seeds.
