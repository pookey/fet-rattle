# Find a rule: from a need in everyday words to the right constraint

Asked for on FET's forum in many forms ("Help setting constraints for married teachers"), and by the user on 2026-12-23.

## What works

- **A "Find a rule" page** (`web/src/pages/tt/FindRule.tsx`). Say what you need, or browse 68 needs by topic. Each says how to meet it, what often goes
  wrong, and has buttons that open the right constraint filled in, or the page of the app that does it. Needs that FET can't meet say so and give the closest.
- **The same needs in the "Add" dialog** of the time and space constraints, above FET's own names.
- **A form for couples** (`src/edit/shifts.ts`, `web/src/pages/tt/Shifts.tsx`): of the chosen teachers, only one works in each shift, or on each day. It writes FET's
  "activities max activity tags from a set in selected time slots" for every shift, with a tag for each teacher. A second form keeps a teacher to one shift a day.
  Doing it again replaces what was written before.
- The search runs in the browser. It uses no outside service and sends nothing anywhere.
- The needs are data in `src/needs/catalog.ts`; `src/needs/search.ts` is the search. Some needs link to the Help page, and its "no school would want" answer links here.
- Also changed: adding a constraint with no activities, tags or rooms chosen is refused in the form, and a form's error goes away once something is changed.

## Checks (real results)

- **Does it find the need?** `test/needs-queries.json` holds 132 real thread titles from FET's forum, labelled by hand by the search's author. The fair figure
  is the first score on the 62 that were collected after the tuning: a fitting need came first for 29, in the first three for 42, and in the first six for 51.
  A few ways of saying things were added after that. It now scores 35, 49 and 57 on those, and 41, 58 and 62 on the 70 used for tuning.
- **Does the rule do what the need says?** `FET_CL=/path/to/fet-cl npm run check:needs` (about 30 seconds) runs FET 7.14.1 on a small made-up school, 12 seeds with each rule and
  12 without, filled in as the app does it. A separate check of the need's sentence counts how often it is broken. All 80 cases, for 61 needs, passed: never
  broken with the rule, every run solved, and broken at least once without it. For needs with a limit, timetables also reach it, so the rule isn't too strict.
- `npx vitest run test/needs.test.ts test/shifts.test.ts`: 36 tests passed.
- `npm run check:find-rule-browser` against the running app, with 12 axe checks: passed. `several`, `wishes`, `w3` and `public` still pass. The API and worker were run
  with node and an unpatched fet-cl, not through compose.
- Planted bugs. Refused by `check:needs`: two tags allowed in a shift instead of one, a shift compared with itself, one day too many for a day off, a day off counted in half
  days, "mornings" meaning all times. Refused by the tests: not replacing the earlier constraints, a misspelt constraint, a time outside the week, losing the synonyms of "teacher".
  The half days were missed at first, since that rule was only too strict, so the check on reaching the limit was added.

## Not checked by FET

- Seven needs have no case: `teacher-rather-not` (soft, see U20), `couple-together`, `every-other-week` and `either-rule` (FET can't do them), `teacher-chosen`, `meeting` and `two-rooms`.
- Where a need has several buttons, mostly one was run. The variants for one teacher or for all differ only in whom they are for.

## For FET itself

On /about, for its developers to pick: the list of needs, and `patches/fet-7.14.1-fixes/max-activity-tags-description.patch` (a constraint described by another one's name). Nothing was sent.

## Missing

- English only. The search doesn't understand "not": it finds "on the same day" and "not on the same day" together.
- The couples' form is for teachers, not classes. Lessons added later need it set up again. It refuses beside a constraint on activity tag changes, which its tags would switch off.
- Needs of the terms and block planning modes, and most of FET's 357 constraints, are only in the "Add" dialog under FET's names.
