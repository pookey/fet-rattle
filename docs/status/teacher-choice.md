# Choosing teachers: lessons with several possible teachers

Asked for on FET's forum (topics 5926 and 6026). FET needs every teacher decided before it starts. In the app a lesson can list several
possible teachers, and the app picks one of them.

## What works

- The activity form: "Only one of them takes it, and the app chooses who". All lessons of a split activity share one list and one teacher.
- "Choose teachers" in the menu: every lesson with a choice, who has it, each teacher's hours against their target, and what doesn't fit.
  The lessons can be shared out there, looked at first, changed by hand, or left to generating.
- Generating (a tick box, on by default when there are such lessons): the worker shares the lessons out, FET places them, and if FET fails
  the lessons it got stuck on go to somebody else and it runs again. All goes share the one time limit (half, a quarter, a quarter; one
  go only under 20 s). The result shows who was chosen, and "Keep this timetable" puts them in the data.
- A teacher changed to somebody off the list was set by hand, and is left alone.
- The grid, the printed weeks, the meeting finder, comparing, the CSV files and the published link show the chosen teachers.

## How (src/edit/teacherchoice.ts, src/engine/choosing.ts)

- The list is a line in the activity's comments, so it survives a `.fet` file and FET keeps it. The chosen teacher is the activity's
  ordinary teacher, so everything else, FET included, needs no change.
- Sharing out is greedy, then simulated annealing from a seed (the same seed gives the same result, except in the preview, which has a
  time limit). It checks by matching that each teacher's and class's lessons fit their free times, breaks, preferred slots and days,
  most hours daily, most days per week and same starting times. Then come target hours, and an even share where there is no target.
- It is a search, and can miss. FET still checks every rule, so a miss is a failed generation, never a wrong timetable.

## Checks (real results)

- `npx vitest run`: 459 passed, 30 of them in `test/teacherchoice.test.ts`.
- `npm run check:choose-teachers-browser`, with FET: passed, 16 accessibility checks.
- The trial, `scripts/share-trial.ts --limit 10`: 25 of FET's example schools that FET solves with their own teachers. Every subject with
  two or more teachers was opened to up to six of them, far more than a school would, so this is a hard test. Placed in full:

  | How teachers were chosen | Schools placed, of 25 |
  | --- | --- |
  | Hours shared evenly, without looking at anyone's times | 12 |
  | The app, first go | 17 |
  | The app, with up to two more goes | 19 |

  The six that failed were tried again with 60 s: one was placed at its first go, five still failed. So the misses come from the sharing
  out, not from time. One of the six (KalengaPSY2017T1d) was placed by the even share in 10 s and by the app only with the longer limit.
  FET ran four at a time on a shared machine, so results near the limit can differ from run to run. An earlier trial of 12 schools gave
  11, which was kinder than this larger one.
- Several goes through the real worker (shc-prelim-08, 40 s limit): one seed was placed at the first go in 12 s; another used all three
  goes, stopped at 46 s in all, and kept the go with the most placed (698 of 714).
- Planted bugs, in a copy: 23 tried. 16 were refused at once and 7 were missed (breaks, over target, lessons already had, days, same
  time with fixed and with chosen lessons, class fit). The tests were strengthened and now refuse all 23. A 24th, the published link and
  calendar feeds ignoring the chosen teacher, is refused by `test/feed.test.ts`.

## Limits

- Exactly one teacher is chosen for each lesson: not two of four, nor one fixed and one chosen.
- In mornings-afternoons mode, most hours daily and most days per week are not looked at when sharing out. FET still checks them.
- Constraints under 100%, and those about gaps, buildings and rooms, are not looked at when sharing out.
- FET prints the list where it prints an activity's comments.

## For FET itself

Not written or offered. Choosing teachers inside FET's search would touch most of it: FET's author said on the forum that it could be a
very large task. The sharing out is separate from the search, so it could be a tool in FET's Activity planning dialog, which already has
qualified subjects and target hours. It would have to be rewritten in C++.
