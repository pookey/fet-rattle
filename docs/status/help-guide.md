# The plain-language guide

`/help` answers 30 questions that keep coming up on FET's forum, in plain words. Anyone can read it without signing in.

- **`app/src/help/questions.md` is the text.** Each answer has an id, a line for FET's menus, a line for the app, and the forum topics it comes from.
  `guide.ts` beside it reads it, and refuses Markdown it doesn't know.
- `app/web/src/pages/Help.tsx` shows it, with a search. `/help#ID` opens one answer. `components/HelpLink.tsx` links to one from the app's pages:
  from a failed generation, and from a constraint's weight. The app's header has a Help link.
- **`docs/guide/fet-questions.html` is an edition for FET:** the same answers with FET's menus and without the app. One page with no scripts.
  Write it again with `npm run guide:fet` after changing the text. It has not been sent to FET's authors.
- "Which constraint do I use for X" is the Find a rule page (`find-rule.md`).

## How the questions were chosen
The titles of 1,478 threads on the forum's "Get Help", "Tips and Tricks" and "Get Help on Your Input File" boards, then the first page of 343 of them: all
43 tips, the 190 newest and the 110 most read older ones. Rooms, split lessons, optional subjects, students sets, impossible timetables and min days came up most.

## Checked against FET 7.14.1
Menu names come from FET's own form files. These answers were checked by running `fet-cl` on small made-up schools:
- Five lessons of one split activity: with a min days constraint at 0% never more than 2 on a day (30 runs), without one 3 on a day in 3 of 30 runs.
- Seven lessons on five days at 100%: refused. As 2+2+1+1+1, or as 5 and 2: solved in 10 of 10.
- No room without a space constraint. A preferred room is used before a home room, and the home room when a 95% preferred room is never free.
  Home rooms are ignored for two classes or two teachers. Different home rooms for the class and its only teacher: refused.
- Two gym rooms: never more than two classes at once. A virtual room of the lab and any other room gives both. Its own capacity counts.
- At most 1 gap for all teachers and 9 for one, or the other way round: never more than 1 (25 runs each).
- "No allowed slot", too many hours for a subgroup, and min 2 hours daily for a teacher with one lesson: refused, with the messages the guide describes.
- A double lesson never crosses a break or the end of the day. Groups that share a subgroup are never taught at the same time (20 runs).
- The same seeds give the same timetable. A locked `data_and_timetable.fet` gives it again.

Read in the source or in FET's own help, not run: the chance of breaking a rule for each weight (`Generate::skipRandom`), duplicate min days constraints,
fortnightly lessons. The usual times, and the advice on memory and processors, are what FET's authors say on their site and forum.

## Checks of the page
- `test/guide.test.ts`: ids and links exist, FET's edition is up to date and doesn't name the app, and every `HelpLink` leads to an answer.
- `npm run check:help-browser` and `check:public`: passed, with axe in light and dark, all answers open, and at phone width.
- The links from a generation that ran out of time and from a constraint's weight were tried by hand in the running app.

## Missing
English only. FET's authors haven't reviewed it. When the app gains a feature that an answer touches, change its "In Timetabler:" line.
