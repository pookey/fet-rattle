# Task 5a: generator trial
Paths: `rattle/table`, `rattle/generate_trial`, `oracle/trial`, `docs/status/5a.md`. VM name: `proofs`. Leave `rattle/valid` as it is.

Question to answer: what does it cost to port `randomSwap` and what surrounds it in plain Rattle at level 1, and is the result fast enough? A clear "too much" is a good answer.
1. `table`: tables of two and three dimensions with proved `get` and `set`, as you suggested. Design them so that both the generator and `valid` can use them.
2. `generate_trial`: the real control flow of `generate` and `randomSwap` (`generate.cpp`): order of activities, recursion with its levels and limits, tabu list, choice of slot with the same
   ties and random draws, moving and restoring. Constraints: basic clashes, not-available times, minimum days between activities, then one of the hard ones, teachers' maximum gaps per week.
   `#![never_panics]`, no unproved code. Split the function by constraint. Where a bound is costly to prove, use a checked access that returns an internal error, and count how many there are.
3. Input: dense data dumped from the original after `generate_pre` by a small patched build in a container (`oracle/trial`), for a few examples that use only these constraints, or made-up ones. No `.fet` reading.
4. Measure: the same timetable as the original for the same seeds; time against the original for the same work, both with one thread and nothing else running, with `o3 = True`; agent time and proof lines for each part.
5. Pass the result to a check like `valid`'s, to try the design of `certify` after `generate`.
Then estimate the whole of phase 5 and name the main risks. If there are cheaper ways to the same guarantee, such as a different split between proved and checked bounds, compare them in numbers.
Stop and report after about eight hours of work even if it isn't finished.
