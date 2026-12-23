# Meeting finder: when chosen teachers are all free

Asked for on FET's forum ("A list of possible free hours for a group of teachers"), and by Ian on 2026-12-23.

## What works

- A "Find a time to meet" page (web/src/pages/tt/Meeting.tsx). Tick teachers, or add everyone who teaches a subject or a class,
  and choose how many periods the meeting lasts. It works on any generation with a timetable, or on the timetable in the file.
- It lists the times when all are free, first those that bring in the fewest people on a day without lessons, then those the fewest
  marked "would rather not". When no time suits everyone it lists those the fewest would miss, and why. The list can be copied.
- The week shows how many are free at each time. Choosing a time shows who is free, where it falls in their day, or what they teach.
- The teachers, length and timetable are in the page's address, so it can be shared with colleagues who can open the timetable.
- src/edit/meeting.ts does the work. Lessons moved since the generation count where they were moved to, as on the Timetable page.
  Unavailable times and breaks are the latest revision's while its days and hours are the same, or else the generation's own.
- A break counts as free and is marked. Lessons without a time (an incomplete timetable) give a warning.

## Checks (real results)

- `npx vitest run test/meeting.test.ts`: 11 tests passed. The whole suite: 351 passed.
- `FET_CL=/path/to/fet-cl npm run check:meeting -- --timelimit 4`: against FET's own "Teachers' Free Periods" page, on FET's
  examples, all 130 that FET solved in 4 seconds agree (5,731 periods, and 2,600 random groups of teachers). Another 129 weren't solved
  in that time and 8 have no teachers or aren't read, so those weren't compared.
- `npm run check:meeting-browser` against the running app: the page's numbers against the generation's placements, counted
  separately, for two teachers, two periods, a teacher made unavailable afterwards, a subject's teachers and all teachers; the
  copied list; 6 axe checks. Passed. The API and worker were run with node here and an unpatched fet-cl, not through compose.
- Planted bugs, 14 of 14 refused by the tests. Two were missed at first (only the first period checked against unavailable times,
  and days off not put last), so the tests were extended.

## For FET itself

FET already works out who is free in each period (solution.cpp) and writes one page naming them all, which Liviu Lalescu pointed to
in that forum thread. A dialog that filters it to a group of teachers would be a small addition. Not written or offered.

## Missing

- Rooms to meet in, meetings kept free in the next generation, and saved groups of teachers.
