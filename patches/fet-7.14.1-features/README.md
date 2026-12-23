# Additions for FET 7.14.1

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0 like FET. The result is not the official FET. The app doesn't use these: they change
FET's windows, and the app has its own pages.

    cd fet-7.14.1 && patch -p1 -F0 < PATH/TO/patches/fet-7.14.1-features/NAME.patch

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
