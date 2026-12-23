# Additions for FET 7.14.1

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0 like FET. The result is not the official FET. The app doesn't use these: it has
its own pages, and prints from them.

    cd fet-7.14.1 && patch -p1 -F0 < PATH/TO/patches/fet-7.14.1-features/NAME.patch

The four go on FET together, in both orders that we tried (by name, and the reverse). Each was built and tested by itself. On 2026-12-23 all four, both patches of `fet-7.14.1-fixes` and the nine of
`fet-7.14.1` were also applied to one copy (the nine first), and it built without warnings with CMake and Qt 6.12. Its command-line program gave the same timetables
as FET on 10 examples, all that both solved in 6 seconds out of 17, and didn't crash in 26 runs of `two-consecutive-12-teachers.fet`. The windows weren't tried in that build.

## `fill-in-dates`
**Why:** a user asked in the forum how to plan a year in which no two weeks are the same
([topic 6855](https://lalescu.ro/liviu/fet/forum/index.php?topic=6855.0)). The advice was to have one FET day for each date, up to 1,000, and to type each date
as the day's name or long name. This button does the typing.

**What it does:** "Fill in dates", in the window for the days of the week (`DaysForm`), asks for a first and a last date, the weekdays, and the days off (one date, or a
holiday's first and last date, on each line). The days in the list are replaced by the dates that remain.

- Name: `2027-01-05`, always unique, as FET needs. Long name: the date with its weekday, as FET's language writes it.
- Mornings-Afternoons mode: each date is a real day with two days, `2027-01-05 M` and `2027-01-05 A`, so 500 dates at most.
- Block planning mode: the button is off, since the days are teachers there.
- Terms mode: the number of dates has to be the number of terms times the days per term. FET says so when generating, as it does now.
- A line of the days off that isn't a date is refused, so a typing mistake isn't passed over.
- Cancel in either window changes nothing. OK in the window for the days is unchanged: it asks before it removes or repairs constraints.

**Mind:** constraints belong to a day's place, not its name. A teacher not available on day 1 is not available on the first date only, not on every Monday. Fill in the
dates first.

**Where:** a new dialog, `src/interface/filldayswithdatesform.{h,cpp}`, written without a `.ui` file; `DaysForm::fillInDates`; one button in `daysform_template.ui`; and
both lists of source files. No change in `src/engine`. About 15 new texts to translate.

**Checked** on Linux on 2026-12-23: it applies to FET 7.14.1 with `-F0`, and compiles without warnings with FET's CMake build (Qt 6.12, GCC) and with `src.pro` (Qt 5.15).
`check-fill-in-dates.cpp` opened the real window in both builds, pressed the buttons, and passed all 50 checks in each: the four modes, seven kinds of
wrong input, Cancel, exactly 1,000 days, and one. FET's command-line program then generated a timetable from a saved file, with the dates in its pages.
Not tested: Windows and Mac, other languages than English and French, and right-to-left ones.

## `common-free-periods-of-teachers`
Asked for in [a list of possible free hours for a group of teachers](https://lalescu.ro/liviu/fet/forum/index.php?topic=3063.0). FET writes a page that names every
free teacher in each period, which has to be searched by eye. This adds *Timetable > View teachers > Common free periods*: select teachers and the duration of a meeting,
and the table shows at which times all of them are free, or how many are. Choosing a time names those who aren't free, and says for the others whether it is a gap, a free day,
or before or after their activities.

- It uses the lists that FET already works out for that page (`Solution::getTeachersTimetable`), so it agrees with it. A break shows as `-X-`, as in the timetables.
- The dialog is modal, so the timetable can't change while it is open.
- In the Mornings-Afternoons mode, days are FET's half days, as on the page.
- The descriptions of the periods use the page's own texts, which FET's translations already have. The dialog's other texts are new, so they are in English until translated.
- `src.pro` and `CMakeLists.txt` list the new files.

Checked: `docs/status/fet-free-periods.md`.

## `printed-timetables-fill-the-page`
**Why:** printed from a browser, FET's HTML timetables come out small, in a corner of the page.

**What it does:** `TimetableExport::getCssString` writes one more block, `@media print`, in the stylesheet (or in the head of each page, with that setting):

- Each timetable is as wide as the page and at least as high as the page less `8em`, which leaves room for the names above it. One that needs more still takes it.
- A timetable keeps its size if it has comments above it, or its own legend below it. Those need the space, and would go on a second page.
- The line at the foot of the table stays low, and the "back to the top" links aren't printed.

Nothing changes on the screen, in the other files, or in FET's own Print window, which doesn't use a browser.

**Mind:** FET's stylesheet says how to take out the page breaks to get several timetables on a page. Whoever does that has to delete this block too. A comment above it says so, which
is the one new text to translate. The block uses `:has()`. A browser without it (Firefox before 121, Safari before 15.4, Chrome before 105) prints the size as before.

**Checked** on Linux on 2026-12-23, with FET's command-line program built with Qt 5.15. It applies with `-F0`, also together with `fill-in-dates`, and compiles without warnings.
FET generated 13 files, 12 of its own examples and a made-up school, with its default settings, with every name, code, comment and legend on, and with the
stylesheet in the pages. Two more made-up files had comments of 3 and 8 lines. The examples include exams, terms, block planning, mornings-afternoons and names in Arabic.

- **Other output:** without the new block and the time, all 2,288 files compared are the same as those of the original FET. A 14th file, `MSA.fet`, was left out:
  it isn't solved in the 40 seconds given, so two runs stop at different places.
- **Pages**, printed before and after with 10 mm margins, upright and sideways:

| Browser | Printouts compared | More pages | Fewer pages | Pages before | Pages after |
|---|---|---|---|---|---|
| Chromium, A4 and Letter | 2,536 | 0 | 132 | 21,378 | 20,979 |
| WebKitGTK, A4 | 346 | 0 | 46 | 4,205 | 4,095 |
| Firefox 153, A4 | 38 | 0 | 7 | 628 | 584 |

WebKitGTK has Safari's engine, but isn't Safari. We looked at a few pages of each by eye, and counted the pages of the others.
Our first try stretched every timetable. Legends and long comments then went on a page of their own, and one file went from 76 pages to 147.
Not tested: Safari, Windows, Mac, a right-to-left layout, and paper.

## `share-out-teachers`
Asked for in [topic 5926](https://lalescu.ro/liviu/fet/forum/index.php?topic=5926.0): let FET decide which of several teachers takes an activity. This does it before
the search. "Share out teachers", in the Activity planning window, gives each active activity without teachers one of those who are qualified for its subject.

- The qualified subjects and target hours are the ones in the teachers dialog, which the search doesn't use. The file format is unchanged.
- A split activity gets one teacher for all its components. If they have different subjects, the teacher is qualified for all of them.
- With the tick, activities with one teacher are shared out again too, if that teacher is qualified. Activities with more teachers, or one who isn't qualified, are left alone.
- It looks at not available times, breaks, preferred slots, starting times and days, most hours daily, most days per week and same starting time, all at 100%, and tries
  to have enough days for split activities. Then it keeps to the target hours, and shares evenly between those without a target.
- In the Mornings-Afternoons mode, most hours daily and days per week are left to the generation, because they count half days in some constraints. In the Block planning
  mode, where the days are teachers, the button is off.
- It is a heuristic, so the timetable can still be impossible, and it doesn't prove that no better sharing out exists.
- "Another solution" uses another seed. It has its own random numbers and leaves those of the generation alone.

**Where:** `src/interface/shareteachers.{h,cpp}` (the method, without windows), `shareteachersform.{h,cpp}` (the dialog), one button in `activityplanningform`, and
both lists of source files. No change in `src/engine`.

Checked: `docs/status/teacher-choice.md`, "For FET itself". `check-share-teachers.cpp` presses the buttons of the real window.
