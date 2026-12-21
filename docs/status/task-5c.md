# Task 5c: the generator, family by family
Paths: `rattle/generate*` (rename `generate_trial` to `generate` when it stops being a trial), `rattle/precompute*`, `oracle/trial`, `docs/status/5c.md`. VM name: `proofs`.
Take each constraint family the whole way, from a `.fet` file to a certified timetable, before starting the next:
1. First the five families of 5b: their `randomSwap` blocks and helpers, reading dump version 3, then the same timetable, moves and random state as the original.
2. Join them: `precompute` straight into `generate` in one program, with no dump between them. Keep the dump as a second input for finding differences.
3. Then the other families, most used in the 267 examples first, as 5b ordered them: precompute, generate, compare.
4. Build the trace of one line per call of `randomSwap`, and the script that finds the first line that differs, before the first family that needs it.
Same rules as 5a and 5b. Count the checked accesses. Write a status note after each family; a usage limit can stop you at any time. Stop and report after about eight hours of work.
