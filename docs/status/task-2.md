# Task 2: proof pilot
Paths: `rattle/rng`, `rattle/valid`, `docs/status/2.md`.

Part 1, `rng`: the original's MRG32k3a (`timetable_defs.cpp`: `initializeMRG32k3a` with six seeds, `uiMRG32k3a`, `intMRG32k3a`).
- `specs/`: the recurrence, written as in L'Ecuyer's paper, over integers and not as a copy of the code.
- Prove: seeds are validated (an error, not a panic); the state's invariant is kept; each draw equals the specification; a draw for `k` is in `0..k`; no overflow; total.
- Test against `oracle/rngref/vectors.txt`.

Part 2, a thin slice of `valid`: a small input type with dense indices (days, hours, activities with duration, teachers and student subgroups, rooms,
not-available times) and a timetable that gives each activity an optional start slot and room.
- `specs/`: `Valid input timetable`: every placed activity fits within its day, no teacher, subgroup or room is used twice in one slot, and none is used when not available.
- `certify`: total, returns `Ok(Certified)` or the first conflict. Prove that `Ok` implies `Valid`, and that a conflict implies not `Valid`, so that it is neither too lax nor too strict.
- `Certified` can only be made by `certify`, so a function that takes one can rely on it.

Then report: hours and build runs per proved function, time for a full build, what was hard, which parts of the language to avoid, and an honest
estimate for proving each constraint family in `valid`, and for level 1 on `generate.cpp`'s style of code (matrices, deep recursion, many indices).

## Order of work
1. Now, with no compiler: read the guides that `CLAUDE.md` lists, then draft `specs/`, the code and the contracts for both parts. The specifications matter most, since they are what people will review.
   `docs/design/model.md` has the original's entities. Don't use the VM yet: the compiler is being built there and needs all of it.
2. `hc wait rattle-fetch` returns when the compiler is ready and Rattle's own sample program has been proved. If it exits with an error, report it and stop.
3. Prove `//smoke:smoke` first, to show that our module works, then part 1, then part 2. Finish part 1 before starting on part 2's proofs.
4. If one goal takes more than about two hours, write down what you tried, move on, and report it. Where proofs turn out to be hard is a result of this pilot, not a failure of it.
