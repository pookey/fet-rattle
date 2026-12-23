# Corrections for FET 7.14.1

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0 like FET. The result is not the official FET. The app and the other patches don't use
these: their timetables have to stay the same as FET's.

    cd fet-7.14.1 && patch -p1 -F0 < PATH/TO/patches/fet-7.14.1-fixes/NAME.patch

## `two-consecutive-mornings-afternoons`
**What happens:** in the Mornings-Afternoons mode, with the constraints "teachers max two consecutive mornings/afternoons" and activities that have two or more teachers, FET
sometimes places a teacher on three consecutive mornings or afternoons. When the timetable is complete, the check in `timeconstraint.cpp` finds it, and FET stops at
`assert(0)` (line 55166 for mornings, 55719 for afternoons).

**Why:** in `Generate::randomSwap` (`generate.cpp`), `d_first` and `d_last` are set before the loop over the activity's teachers (lines 15552 and 15553), but changed inside it
(lines 15707 to 15712). So what was done for the first teacher can switch off a check for the second one. The patch sets them again for each teacher.

The seeds N, N+1, N+2, N+1, N+2, N+3 for N from 1 to 200:

| Made-up test file | FET 7.14.1 | With the patch |
|---|---|---|
| `two-consecutive-12-teachers.fet` | 29 crashed, 171 solved | 200 solved |
| `two-consecutive-6-teachers.fet` | 4 crashed, 196 solved | 200 solved |

An earlier test, with other builds (Qt 5.15), saw 37 and 5 crashes in 200 runs, and also none with the patch.

One run that crashes, with the first file:

    fet-cl --inputfile=two-consecutive-12-teachers.fet --randomseeds10=85 --randomseeds11=86 --randomseeds12=87 --randomseeds20=86 --randomseeds21=87 --randomseeds22=88

Files that use these constraints and have activities with several teachers can get another timetable for the same seed. Only the command-line program on Linux was tested.

## `max-activity-tags-description`
**What happens:** the detailed description of the constraint "activities max activity tags from set in selected time slots" starts with the name of another constraint,
"Activities occupy max time slots from selection". The short description in the list is right.

**Why:** in `getDetailedDescription` (`timeconstraint.cpp`, lines 82992 and 83020) the name is the one of `ConstraintActivitiesOccupyMaxTimeSlotsFromSelection`. The patch puts in
the constraint's own name, in the plain and the rich text. Found by reading the source; the new text needs translating in FET's language files.
