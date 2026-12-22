# Timetables that are impossible on purpose

Two small made-up schools, to see how the app explains why a timetable is impossible. FET alone searches both until the time runs out.

| File | Why it is impossible |
| --- | --- |
| `impossible-two-teachers.fet` | Ms Ash (French) and Mr Birch (Music) each teach class 9A three times a week, six lessons in all. Both are only there at the same five times. |
| `impossible-locked-lessons.fet` | Three Maths lessons of class 9B are fixed on Friday at 9:00, 10:00 and 11:00. FET puts at most two lessons of a set on one day. |

## Try it
1. On **Timetables**, import one of the files.
2. Open **Generate** and press **Start generating**. Within about 20 seconds, while FET still runs, "This timetable is impossible as it stands" appears, with the rules and the
   activities that clash. Press **Stop**.
3. Remove a rule that it names: under **Time constraints**, delete Mr Birch's "not available" constraint, or one of the three fixed starting times.
4. Generate again: FET now finds a timetable in a second or two.

`npm run check:possible-browser` does these steps in a browser.
Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
