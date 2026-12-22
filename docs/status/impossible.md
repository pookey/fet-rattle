# "Impossible, and here's why" in the app

FET's search never concludes that a timetable is impossible. The worker now runs a constraint solver beside it, and the Generate page names the few rules and
lessons that clash. The research behind it: `docs/status/solver-research.md`. Try it: `app/samples/README.md`.

## How it works
1. `app/src/engine/possible.ts` starts `oracle/cpsat/why.py` 3 seconds after FET. Easy timetables are done by then.
2. It looks for a proof for a quarter of the time limit (at least 8 s, at most 30 s), then cuts the file down to a small reason (at most about 60 s).
3. FET gets the reason alone, for 3 s. If FET can place it, the finding is dropped and logged ("disagreed").
4. The page shows the finding while FET goes on. If FET finds a timetable anyway, the finding is dropped and logged. If FET runs out of time first, the check gets the rest of its own time.

It gives up at 450 MB (`FET_CHECK_MEMORY_MB`), and Linux ends it before FET if the container runs out. "Not supported yet" is shown with what isn't covered: the Mornings-Afternoons and
Block planning modes and a few types of rule. An empty `FET_CHECK` turns it off. The finding is kept in the job's result, so there is no database change.

## Checked, with real results
| Check | Result |
| --- | --- |
| `check_why.py --prove 5`, 206 examples that FET solves | never "impossible": 127 no proof, 79 not supported |
| The same, 23 examples spoiled so that they are impossible | 19 explained, 4 no proof in 5 s, no reason that FET disagreed with |
| Planted: a true reason with one of its four rules left out | FET placed all four, so each would be dropped |
| `npm test` | 125 passed, 14 of them for this |
| `npm run check:possible-browser` in the built image, one processor, 900 MB, no network | passed: the reason after 9 s and 8 s, solved after removing one rule, no accessibility faults |
| `npm run check:w4-browser`, same limits | passed |
| Large examples, same limits and a 512 MB `/tmp` | at most 619 MB in all. Econ-Timisoara (1,166 lessons): the check gave up on memory and FET went on |
| EEBLJ-Diurno, FET's own impossible example, same limits | explained after 15 s |

## What is missing
- The proof itself isn't proved, only tested. Trying the reason on FET catches a wrong reason, unless FET also fails to place it in 3 s.
- On one processor FET runs at about half speed while the check runs. A run that would only just have finished in time may not.
- No proof doesn't mean that the timetable is possible, and the page says so.
- Only the most common rules have a plain sentence (`app/src/translator/plainly.ts`). The others use FET's own description.
- The image grows by about 240 MB.
- Not run: the arm64 image. The solver's arm64 packages are pinned like the others.
