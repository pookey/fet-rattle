# W3b: the editing that W3 left out

Everything W3 marked "not supported yet" can now be edited. All in `app/`, apart from the oracle's mornings-afternoons part of
`resize` in `tools/schema/reference/driver.cpp`.

## What works
- **Split activities** ("lessons a week"). Adding one is `AddActivityForm::addActivity` with `Rules::addSplitActivityFast`
  (rules.cpp 11624). The parts get ids from the largest id plus one, all sharing the first id as their group. Each part has its own
  length and "active". If "at least this many days apart" is more than 0, FET's constraint min days between activities is added
  with FET's starting values (1 day, 95%, consecutive if on the same day). The limit is the spin box's: one day fewer than the week
  (real days in mornings-afternoons). FET's warning when there are more lessons than days is shown.
  Changing one is `ModifyActivityForm::ok` with `Rules::modifyActivity` (11888): teachers, subject, tags and students go to every
  part, each part keeps its own length and "active", and the number of parts can't change, as FET's help says.
  Not ported: FET's second question after adding (`SecondMinDaysDialog`, an extra constraint with min days minus one), which the
  person can add as a constraint; "min half days" in the mornings-afternoons mode; "students separately" (one activity per students
  set).
- **Virtual rooms.** "Make virtual" and "Change its real rooms" follow `RoomsForm::makeEditVirtual` and
  `RoomMakeEditVirtualForm::ok`: at least two sets, none empty, of real rooms other than itself, with FET's refusals. "Make real"
  follows `RoomsForm::makeReal`.
- **Sets of times** in constraints (the seven "occupies max sets of time slots from selection" types). One table where each time
  is in one set, as in FET's table of numbers (`getSpinBoxTimesTable`), with FET's refusals for fewer than two sets and an empty one.
- **Days and hours in the mornings-afternoons mode.** The real days follow the days (half as many) and the real hours follow the
  hours (twice as many). New ones are named as FET names them.
- History now names every kind of edit. Room, building, details, target and day-and-hour edits used to show as "Imported".

## Checks, with real results (cloud container, Docker Compose, 2026-12-22)
- `npm test`: 101 passed (new tests in `test/edit.test.ts` for each refusal).
- `npm run check:edits` (new). On every FET example and hand-made case, each edit is made through the app, and also by hand to
  the XML of FET's own rewrite, as the original's functions leave it. FET then reads and writes that XML. Result:
  **1,000 of 1,000 byte for byte the same**: 324 split activities added, 302 changed, 166 rooms made virtual, 7 made real,
  201 constraints with sets of times added.
- `npm run check:dayhour`, now including the mornings-afternoons mode: **3,218 of 3,218 changes give FET's file** (1,124 of them
  in that mode). 6 more are refused by the app where FET writes a file that it can't open again (a min real days repaired to 0 with
  one day: FET's reader then says "Minimum_Days_Per_Week is incorrect"). The app keeps only what opens, so it refuses with that
  message. This is the original's behaviour, recorded here.
- Planted bugs, all caught:
  - by `check:edits`: total duration one short (324 failures), part lengths in reverse order (55), sets of real rooms reversed (166);
  - by `check:dayhour`: as in `W7a.md`.
- `npm run check:w3` (browser) also adds a split activity, a constraint with two sets of times, and makes a room virtual and real
  again. It passed, with axe on each dialog. `tools/check_shortcuts.sh` passes.

## Missing
- The parts listed as not ported above.
- A friendlier message for the 6 changes above. The app shows FET's reader's message.
