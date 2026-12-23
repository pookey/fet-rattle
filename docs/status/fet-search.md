# A smarter search for fet-cl

The two patches in `patches/fet-7.14.1-search/` find a timetable about **6.7 times as fast** as the engine the app runs today, and solve
many examples that it doesn't solve in the same time. Measured again on a quiet machine, with speed patches 0006 to 0009 in both: 6.4 times, and about 17 times stock
(`oracle/bench/RESULTS.md`). In the app they are the engine "New search", which the user can choose; the default stays the one with the same results as stock (`app/README.md`, "Engines"). They give other timetables than stock FET for the same seeds.

## How FET searches, and what was wasted
FET is not brute force. It places activities one by one, the hardest first. If no slot is free it takes one and moves the activities in the way,
each of which may move others, as a tree of up to 14 levels. If that fails, it forces the activity in, throws out those in the way, and remembers that.
- Below level 5 only the best slot is used, but every slot was worked out in full (patch 0001).
- "Best" meant the fewest activities displaced, however hard those are to place again. FET learned from dead ends only at the top of the tree (0002).
- The tree was wide: most of the effort went into alternatives near the top that fail for the same reason (0002).

## Results
4-CPU cloud container, 2026-12-22, 4 runs at a time. Time is CPU time per timetable found, including runs that gave up (`search_compare.py --help`).
The settings were chosen on 14 other schools (`tuning`). All seeds are new.

| Schools not used for tuning | Compared with | Speedup | 95% interval | Solved | Soft conflicts |
|---|---|---|---|---|---|
| 57 schools, 5 seeds, limit 100 s: 0001 alone | speed patches | 2.3 | 2.1 to 2.7 | 263 of 281, was 225 of 282 | 1% more |
| 57 schools, 5 seeds, limit 100 s: **both** | speed patches | **7.9** | 7.0 to 9.6 | 275 of 281, was 225 of 282 | 4% more |
| 15 of them, 4 seeds, limit 60 s: **both** | **the app's engine**, both with `clang-pgo-lto` | **6.7** | 5.6 to 8.2 | 60 of 60, was 58 of 60 | 2% more |

- The first two rows ran the prototype with the same settings, and were stopped 11 runs before the end of the fifth seed. Several cases are
  other files of a school that is also in the tuning set.
- **Hard examples**: of 60 that stock did not solve in 60 s when the golden results were recorded, 0001 alone solves 17 in 40 s (one seed).
  Of the 50 hardest (43 of those 60, and 7 others), both patches solve 34 in 100 s (one seed each). 16 remain unsolved; some may have no solution.
- **It isn't always faster.** Of the 57, one was clearly slower than with 0001 alone (`Hama/2019/High-school`, 63 s and 45 s), and `GSSS-FET-v1` gained nothing (2 of 5
  solved by every build). `terms-example-3` was a little slower than the app's engine (23 s and 18 s).
- **Soft conflicts** (constraints below 100%) come out about the same: over 42 schools, more in 18, fewer in 12, equal in 12.

## Checks that the timetables are right
`bench.sh search check` solves a case and has the result checked twice: a separate script looks for double-booked teachers, subgroups and rooms, and FET
with its stock search has to accept the timetable with every time and room fixed.
- 303 timetables, all right: the 201 other solved golden cases, 54 of `held-out`, 14 of `tuning`, 34 of `hard`. The last three sets ran an earlier version of that script.
- Planted mistake: in each timetable where a teacher has lessons at two times, one is moved onto the other. Both checks refused it every time.
- The patches behave exactly as the prototype that was measured: same timetable and random-number state in 60 of 60 runs. 8 more were too slow to compare.

## Tried
On the 14 tuning schools with 4 to 8 seeds, so differences under about 25% mean little. Speedup is against 0001 alone unless it says otherwise.

| Idea | Result |
|---|---|
| Prefer slots whose activities are easy to place again | 1.7 to 2.0: the largest single gain |
| Hardest displaced activity first | 1.5 |
| Narrower tree: one slot from level 3 instead of 5 | 1.6. From level 8: 0.6 |
| Fewer calls per tree: 1, 0.5 or 0.2 per activity instead of 2 | 1.2 to 1.35, but fewer solved. 5 per activity: 0.6 |
| Skip slots that displace more than 4 activities | 1.3 |
| Other rules for which activities to throw out at the top level | 0.5 to 0.75. FET's own rule is the best |
| Counting top-level removals in the cost as well | fewer hard examples solved: 20 instead of 26 of 50 |
| Best combinations of the above | within 25% of each other: tuning further won't give much |

**Several seeds at once**, keeping the first timetable: worked out from the measured times, not run. With these patches, 2 at once take 1/1.7 of the time
and 4 at once 1/2.8, for 1.2 and 1.4 times the CPU time. It needs idle CPUs and no change to FET.

## Recommendation
1. Let people use "New search" in the app for a while, then consider making it the default (`DEFAULT_ENGINE` in `app/src/engine/engines.ts`). Tests that compare
   with the golden results must stay on stock's search.
2. Let the worker start 2 to 4 seeds at once if the machine has idle CPUs.
3. Measure on the Mac before quoting a figure: this container is noisy.

## Commands
    oracle/bench/bench.sh build patched search
    oracle/bench/bench.sh search compare --builds patched search          # held-out, 5 seeds: over an hour
    oracle/bench/bench.sh search check --builds search --seeds 1

## Missing
- Only `fet-cl` was tried, not FET's window with its several generations at once. The new state is in the `Generate` object, one per generation.
- Restarting a run that is stuck wasn't tried. The spread of times suggests a gain on the hardest files.
- FET 7.14.1 came out on 2026-12-22. The patches haven't been tried on it.

## In the app (cloud container, 2026-12-22)
The app offers this as "New search", beside "Original FET" and "Faster FET" (the default). Checked in the built image with the worker
held to 1 CPU and 900 MB: `npx tsx e2e/w4.ts` generates with each engine. For the same seeds Original FET and Faster FET gave the same
timetable and New search another one. FET's largest example file (5,433 activities) with a 30-second limit ended as "timed out" with its best timetable kept;
the worker reached at least 790 of its 900 MB there, counting the files in `/tmp` and the check for impossible timetables.
