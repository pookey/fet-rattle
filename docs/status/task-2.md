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
