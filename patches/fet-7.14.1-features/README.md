# Additions for FET 7.14.1

Things that people asked for on FET's forum, as patches. Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0 like FET. The result is not
the official FET. They change only the graphical program: no timetable changes. The app doesn't use them.

    cd fet-7.14.1 && patch -p1 -F0 < PATH/TO/patches/fet-7.14.1-features/NAME.patch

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
