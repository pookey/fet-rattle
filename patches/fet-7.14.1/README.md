# Speed patches for FET 7.14.1

Nine patches that make FET's generator faster and leave its search exactly the same: for the same seeds it makes the same choices, draws the
same random numbers and gives the same timetable. How that was checked, and the measured speed: `docs/status/fet-speed.md`.

They are derived from FET by Liviu Lalescu, Volker Dirr and contributors, and are AGPL-3.0 like FET. The result is not the official FET.
They touch only `generate.cpp`, `generate.h` and (0008) `timetable_defs.cpp` in `src/engine/`, and add `generate_checks.h` and `generate_bits.h` there.
Each needs the ones before it.

    cd fet-7.14.1 && for p in PATH/TO/patches/fet-7.14.1/*.patch; do patch -p1 -F0 < "$p"; done

| Patch | What was slow | What it does |
|---|---|---|
| 0001 | About a hundred checks per time slot each loop over all the activity's subgroups and teachers, and most of those have no such constraint | Works out once which have it, in the same order (`generate_checks.h`). For the basic clash check, one subgroup stands for all that have the same activities |
| 0002 | For each slot, `chooseRoom` builds a list of conflicts for every allowed room, then sorts them all to take the best | Keeps only the best rooms so far. Tests membership in an array instead of a list, and reuses its buffers |
| 0003 | Hours and gaps of a teacher or subgroup are counted again for the whole week after each change | Counts again only the days that changed |
| 0004 | Small lists allocated in the innermost loops, repeated hash lookups, and sorting of slots that are impossible anyway | Lists that live on the stack, pointers to rows, and impossible slots put last before sorting |
| 0005 | Loops whose result can't matter | Leaves them early: a teacher's empty day, a limit that isn't exceeded, a set of activities already looked at |
| 0006 | To find out that a slot is impossible or free, `randomSwap` reads the timetable of every teacher and subgroup of the activity, slot by slot. Hours and gaps are counted with a loop over the day | Keeps each person's week as bits, one per slot, and each day as one word. One pass over the activity's people then tells, for all slots at once, where nobody is busy and where an activity that can't be moved is in the way. Hours and gaps are counted from the word (`generate_bits.h`) |
| 0007 | A slot passes by about a hundred checks, though most activities have few of them | Works out once which of eight parts of `randomSwap` an activity needs, and jumps over the others. Looks up once, before the slots are tried, where the activities with min days are |
| 0008 | Random numbers take two divisions each. All possible slots are sorted, also where only the first is used | The same numbers without divisions. From level 5 on it only looks for the best slot, and above that it counts instead of comparing. If nothing after the min days can draw a random number for an activity, a slot is left as soon as it can't be used |
| 0009 | With a limit on the activities per teacher in a room, two sets of teachers are compared for every activity in the room | One bit per teacher |

FET keeps its `assert`s in release builds. The patches drop those that cost the most (searches of a list for what can't be there, repeated
hash lookups, comparisons in the innermost loops). All others stay.

## Moving to a newer FET
Apply the patches in order. `-F0` makes `patch` refuse a hunk whose surroundings changed, so nothing is applied in the wrong place.
A new constraint in FET usually needs nothing, because its own loops are unpatched until someone adds them to `generate_checks.h`. It must
call `tchGetNHoursGaps` and `sbgGetNHoursGaps` right after `getTchTimetable` and `getSbgTimetable`, as all code does now (0003 relies on it).
If FET changes the condition
that a check tests at the top of its loop, change the same condition in `computeListsToCheck()`. Then run both checks in `docs/status/fet-speed.md` again.
**0007 needs more care: a new check placed inside one of its eight parts is skipped for activities that have none of the listed ones.** Add its condition to
`computeChecksOfActivities()`, in the part where the check stands. Each condition there is that of one check in `randomSwap`, in the same order.
0006 relies on every change of a placed activity going through `moveActivity()`, or being followed by the start of a new step in `generate()`, as in FET now.
0008 relies on the constants of `MRG32k3a`.
If in doubt, leave a patch and all after it out: FET works the same without them.
