# Can a Rattle engine be faster than FET in C++?

Yes, on what was tested: 2 to 38 times as fast as the app's engine with the same search, 2.6 to 3 times over all
schools together, and 1.6 to 36 times as fast as that engine without the parts that the experiment lacks.
The gain comes from another data layout, not from the language: a C++ engine with this layout should gain as much. What the full port would
gain isn't known, because most constraint types aren't covered.

This was an experiment. Since then it has become the port's generator, with all constraint types that the port has: `docs/status/5f.md`, which also has newer
times. What follows describes the experiment as it was.

## What was compared
Every program gets the same school and the same random seeds, and makes the same number of rounds. The results (the placed slots and rooms and
the count of calls) must be the same, or `compare.py` marks them. No comparison had a difference. Best of 2 or 3 runs, on one processor.

- `app`: the app's engine: FET 7.14.0 with the speed patches, Clang, profile and link-time optimisation.
- `app-cut`: the same without the blocks of `randomSwap` that the experiment hasn't got. This is the fair opponent.
- `search-cut`: `app-cut` with the smarter search, `patches/fet-7.14.0-search`.
- `port`: today's port, `generate_trial`.
- `speed_search`, built by `bazel build` with its proofs. It can make both searches.

| Total time in ms | app | app-cut | port | speed_search | app-cut / speed_search | median of schools |
|---|---|---|---|---|---|---|
| 12 made-up schools | 5588 | 4739 | 4506 | 1962 | 2.4 | 4.1 |
| 15 of FET's examples | 11351 | 9033 | 10568 | 3779 | 2.4 | 2.6 |
| 12 made-up schools with rooms | 15514 | 13529 | not covered | 5945 | 2.3 | 3.4 |

| Smarter search, total time in ms | search-cut | speed_search | ratio | median of schools |
|---|---|---|---|---|
| 12 made-up schools | 1338 | 250 | 5.3 | 5.4 |
| 15 of FET's examples | 4154 | 1723 | 2.4 | 2.8 |
| 12 made-up schools with rooms | 1649 | 427 | 3.9 | 4.7 |

- Every school was faster. The smallest gain over `app-cut` was 1.6 times, and over `search-cut` 1.5 times.
- `best-cut`, the fastest C++ I could build (no assertions, for the machine's own processor), took 2.2 times (made-up schools) and 2.4 times
  (FET's examples) as long as `speed_search`, so most of `app-cut`'s time isn't checks.
- The port as it is designed now wouldn't win: it takes 0.95 to 1.2 times as long as `app-cut`.
- `twin.cpp` is the port's design in C++. It took 0.83 of the time of the Rattle port, so the language costs about a fifth, and design decides.
- The gains add up: the smarter search in `speed_search` does the made-up schools in 250 ms, against 5588 for the app's engine.
  The two make other timetables, though, so that one isn't the same work.

## What made it faster
1. A person's day is one word with a bit for each hour. Hours and gaps are counted without a loop, and trying a slot writes nothing.
2. Before the slots are tried, one pass over the people of an activity gives, for all slots, where they are busy and with what can't move.
3. The moves alone keep the timetables up to date. They aren't made again in each round.
4. Subgroups that can't show a new clash are left out, which matters most on real schools.
5. Where only the best slot will be used, a slot is given up as soon as it can't be that, if no random number depends on it (1.7 times on
   real schools). The C++ programs here don't have this.

## Several searches at once
With 24 seeds for each school and the smarter search, counted in calls: the first of 2 searches finishes 1.2 to 2.7 times as soon as one alone,
the first of 4, 1.4 to 6.8 times, and the first of 8, 1.6 to 14 times (`seeds.py`). It needs that many processors. The app can do it today with
several FET processes, so this is no reason for Rattle. One search split over threads wasn't tried: each step depends on the one before.
Memory at the peak was about 4 MB against 30 MB for FET, measured early on.

## What is proved
`bazel build //speed_search //speed_search/program` passes, without shortcuts: no index is outside its table, nothing overflows, and it never
panics. The contracts are about sizes (`specs/Lib.antt`). Not proved: that a timetable is right, that the search is FET's, or that it ends
(`#![never_panics]`, not `#![total]`; the number of rounds and tries is limited). Only the comparisons test those.
Where a bound would need products of unknown sizes, the code checks it as it runs and stops with an error, `Stop::Internal`. It never happened.

`valid/plant_bugs.py` planted 32 bugs, each a wrong bound, a missing check or a wrong index. The build refused all 32.

## Not covered, not checked
- Only basic clashes, times not available, minimum days between activities, teachers' gaps, preferred times, and rooms that always hold.
  At most 63 days and 63 hours. Everything else gives "not supported yet". That includes activities with one allowed slot,
  which the original never moves, and the ties of version 5 of the input. Each further constraint type costs time in both languages, and those
  that don't fit in a day's word could reduce the gain. The app's engine takes 15 to 26% longer because of the blocks that aren't used here.
- All times are from a shared x86-64 cloud machine, where one run varies by 10 to 20%. Rattle makes programs for x86-64 with AVX2 only, so on
  an Apple M4 it would run emulated, against a native FET. That wasn't measured, and could use up much of the gain.
- `search`, the smarter search as the app runs it, wasn't timed, only `search-cut`.
- The crate has about 2,500 lines, more than the guideline of 1,000. Split it if it becomes a part of the port.

## For the next agent
- Build the generator on this layout, not on `generate_trial`'s. Add constraint types one at a time, and time each one against `app-cut`.
- Before you port much more, decide which you want: the same layout as a C++ patch gives the speed sooner and on every processor. Rattle adds the
  proof that it can't crash.
- Proofs stay automatic if every write to a field of a struct with an invariant is in a small method of its own that promises the same sizes, and
  if the data that never changes is in a separate struct (`fixed.rt`).
- Don't edit a crate while Bazel builds it: the build then fails with "contracts are out of date".
- `int(0.7 * n)` isn't `n * 7 / 10`: 62, not 63, for 90. Compute it in floats, as the original does.

## Commands
```
docker run ... fet-bench:7.14.0 oracle/bench/rattle/build_ref.sh WORK app-cut TRAINING_FOLDER     # the header lists the variants
oracle/bench/rattle/dump_one.sh ...                                                              # one school's dump and expected result
python3 oracle/bench/rattle/compare.py 3 60 LIST cut=fet:FET_CL new=rattle:PROGRAM                # `learning:` for the smarter search
python3 oracle/bench/rattle/seeds.py PROGRAM 24 learning DUMP...
cd rattle && bazel build //speed_search //speed_search/program && python3 valid/plant_bugs.py speed_search   # the last in a copy only
```
