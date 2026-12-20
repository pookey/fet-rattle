# Model and `.fet` files
What the port's `model` and `xml` crates must hold and do, whatever language details they choose. Line numbers are in
`upstream/fet-7.14.0/src/engine`, in `rules.cpp` unless another file is named. The constraint types are data:
`tools/schema/schema.json` and `tools/schema/reading.json`, explained in `tools/schema/README.md`.

Derived from FET 7.14.0 by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.

**How far this is checked.** `tools/schema/model.py` follows this document and the JSON. On 16,822 files it writes the same bytes, gives the same messages
with the same line and column, and describes every constraint with the same text as the original (`tools/schema/verify.py`; the numbers are
in `docs/status/1a.md`). Sections marked *from the source* aren't covered by that.

## Entities
Names are text and must be unique in their list. Order is kept everywhere: it decides the output and later the generator's ties.

| Entity | Fields, in the order written | Source |
|---|---|---|
| Timetable | mode (`Official`, `Mornings_Afternoons`, `Block_Planning`, `Terms`), institution name, comments, number of terms, days per term | write, 20725 |
| Day, hour, real day, real hour | name, long name | |
| Subject, building | name, long name, code, comments | `subject.cpp`, `building.cpp` |
| Activity tag | name, long name, code, printable (true unless given), comments | `activitytag.cpp` |
| Teacher | name, long name, code, mornings-afternoons behaviour, target number of hours, qualified subjects, comments | `teacher.cpp` |
| Year | name, long name, code, number of students, comments, categories (each a list of divisions), first category is permanent, separator (a space unless given), groups | `studentsset.cpp` |
| Group | name, long name, code, number of students, comments, subgroups | |
| Subgroup | the same without subgroups | |
| Activity | teachers, subject, activity tags, students sets, duration, total duration, id, group id, number of students, active, comments | `activity.cpp` |
| Room | name, long name, code, building (may be empty), capacity (30000 unless given), virtual, sets of real rooms, comments | `room.cpp` |
| Constraint | type, weight in percent, the type's fields, active, comments | `schema.json` |
| Group of activities in the initial order | activity ids, active, comments | `activity.cpp` |

- **Years, groups and subgroups are one name space.** A group can be in several years and a subgroup in several groups. It is then one object: a change in one place is a change
  in all. Hold groups and subgroups once each and refer to them by index.
- **Days are half days in the mornings-afternoons mode.** Two make a real day, and "real hours" are the morning's hours followed by the afternoon's.
  Real days and real hours exist only in that mode.
- **An activity's id** is positive or 0 in the file and unique, but constraints can refer only to ids from 1. The group id is 0, or the id of the first component of a split activity.
- **Split means total duration ≠ duration** (`Activity::isSplit`, `activity.cpp` 851), not a group id other than 0. Three example files have activities with
  a group id but equal durations. The component number is id - group id + 1, or 1 without a group (856).
- **Number of students** is either given, or computed as the sum over its students sets. Only a given one is written.
- **Behaviours:** Unrestricted, Exclusive, One/Two/Three/Four/Five day(s) exception (`One day exception`, `Two days exception`), or not set.
- **Limits** (`timetable_defs.h` 873-942): 1000 days, 1440 hours, 500000 activities, 30000 each of subgroups, rooms and buildings, capacity 30000, 1000 components.

## Numbers
**Whole numbers** (`QString::toInt`): spaces, tabs and line ends around it are ignored (not a no-break space), then an optional sign and digits 0 to 9. Anything else, or more than 32 bits, is 0.
So `5.0`, `1e1` and `1,000` are 0.

**Weights** (`customFETStrToDouble`, `timetable_defs.cpp` 330): parse as a double, format with `number`, and parse that again, so a weight always has at most 6 decimals.
- Accepts the same space around it, a sign, `5.`, `.5`, an exponent, and commas between groups of three digits: `1,000` is 1000, but `1,5` and `12,34` are invalid. Invalid text is 0.
- Infinity, NaN and numbers too large for a double become "too small" in the range check, which makes them 0.

**`CustomFETString::number`** (`timetable_defs.cpp` 286): 6 decimals, then trailing zeros and a trailing point removed.
- It rounds the exact value of the double. An exact tie goes away from zero: `0.0078125` gives `0.007813`. `12.3456785` isn't a tie, as its double is a little less, and gives `12.345678`.
- Zero never has a minus sign. No exponent, no grouping, a point in every locale.
- `numberPlusTwoDigitsPrecision` (308) is the same with 8 decimals. *From the source.*

*Suggestion for proofs:* a checked weight is always k millionths with k from 0 to 100,000,000, so it can be stored as that integer. `number` is then integer arithmetic, and
k / 1000000 in doubles gives the original's value. Only parsing needs care: rounding the decimal text directly would give another result for `12.3456785`.

## Reading: order and errors
`Rules::read` (15505) goes through the children of the root once, in file order. So a list can refer only to lists before it, and an element that
comes twice is read twice.

**The four kinds of outcome**
1. *Refused at the root:* a root that isn't `fet` or `FET`, or an XML error before it. Warning "File is incorrect...it cannot be opened".
2. *An error (`raiseError`):* reading stops, and the file is refused with the warning "Could not read file - XML parse error at line %1, column %2:\n%3". Errors of XML syntax and of content are the same here.
   The original's code carries on after an error, though nothing more is read, so **a later error replaces an earlier one** where checks follow. For example, a wrong number of divisions is
   replaced by "The specified number of categories is not equal...". `README.md` marks the constraint readers that do this (`go_on`).
3. *A message:* reading carries on. Each has a title, `FET warning` or `FET information`, and a text. Return them as a list.
4. *An unrecognised element* at any level is skipped with everything in it. At the end there is one message with all of them, each with its line and column (20633).

**Position:** the line counts from 1. The column is the number of UTF-16 units of that line that were read. A value's position is after its end tag; an unrecognised element's is after its start tag;
a check that follows the children has the position after the parent's end tag. `\r\n` and `\r` count as one line end.

**Root version** (15640-15790): `^(\d+)\.(\d+)\.(\d+)(.*)$`.

| Version | Effect |
|---|---|
| Doesn't match, or none | Warning; read as version 6 or later |
| Under 5 | Information about converting; otherwise like version 5 |
| 5 | Information, by the suffix: `-ma`, `-morocco`, `-algeria`, `-bp`, `-mathmake`, alone or followed by a digit, `-` or `_` |
| 6 or later | Nothing |
| Over 7.14.0 | Also information that the file is newer |

The suffix sets the mode before reading: the first three Mornings_Afternoons, `-bp` Block_Planning, `-mathmake` Terms, else Official. A `Mode` element replaces it. The first three also decide which constraint
elements count as `old` (README). Suffixes count only in version 5.

**Defaults** if a list is missing: "Default institution", "Default comments", 5 terms of 5 days, days D1 to D5 (Monday to Friday), hours H1 to H12 (08:00 to 19:00), and nothing else.

**XML that must work:** UTF-8 with or without a byte order mark, comments, processing instructions, CDATA, the five entities, character references, `\r\n` and `\r` as one line end. Everything after the root's
end tag is ignored, even if it is wrong. An element with text can't have child elements ("Expected character data."); text between elements is ignored.

*Differences to keep on purpose:* the original also expands entities that the document declares (up to 4096 characters) and reads other encodings. The port should refuse both with a clear
error, never read an external entity (the original gives empty text), and limit nesting. It needs six levels. Texts of XML syntax errors are Qt's; the port's can differ.
Qt's are "Premature end of document.", "Opening and ending tag mismatch.", "Entity 'foo' not declared.", "Invalid character reference.", "Sequence ']]>' not allowed in content.",
"Expected '>', but got ' '." and "Namespace prefix 'a' not declared".

## Reading: each list
| Element | Line | Rules |
|---|---|---|
| `Mode` | 15892 | Another text: error |
| `Number_of_Terms`, `Number_of_Days_Per_Term` | | 1 to 1000, else error. Read in every mode |
| `Days_List` | 15951 | `Number_of_Days` or old `Number` (1 to 1000); `Day` with `Name` and `Long_Name`, or old bare `Name`. The number is required and must be the number of names. Long names: none, or as many |
| `Real_Days_List` | 16077 | The same with `Number_of_Real_Days`, `Real_Day`, 0 to 500, no bare names |
| `Hours_List` | 16203 | The same with `Number_of_Hours`, `Hour`, 1 to 1440. With old `Number`, there can be one name more than the number: the end of the last hour, which is dropped |
| `Real_Hours_List` | 16345 | The same with `Number_of_Real_Hours`, `Real_Hour`, 0 to 2880, no bare names |
| `Subjects_List`, `Buildings_List` | 16496, 18005 | The four fields |
| `Activity_Tags_List` | 16635 | `Printable` is true only for `true` |
| `Subject_Tags_List` | 16569 | Old name for activity tags; `Name` and `Comments` only; an information |
| `Teachers_List` | 16716 | An unknown behaviour changes nothing. Before reading, it is Exclusive in a `-morocco` file, Unrestricted in `-algeria`, else not set. Qualified subjects must exist and not repeat |
| `Exception_Teachers_One_Day_List` to `_Five_Days_List` | 16868 | Old Morocco. The first also sets the mode, makes every Unrestricted or unset teacher Exclusive, and informs unless the file is `-morocco`. `Teacher` holds the name as text or in `Name` |
| `Students_List` | 17131 | See below |
| `Activities_List` | 17668 | See below |
| `Equipments_List` | 17999 | Skipped with a warning |
| `Rooms_List` | 18081 | `Type` and `Equipment` are skipped. A set's number of real rooms is required and must be right; so must a virtual room's number of sets. Real room names aren't checked here |
| `Time_Constraints_List`, `Space_Constraints_List` | 18261, 19881 | `reading.json`, and see below |
| `Timetable_Generation_Options_List` | 20500 | `GroupActivitiesInInitialOrder`: known ids, the number right, at least two, no repeats |

- In the lists of subjects, tags, teachers, buildings and rooms, a name that was already read is dropped with the warning "Duplicate subject %1 found - ignoring" (by kind).
  A second list of the same kind is an error, "Subjects_List is incorrect", if the first wasn't empty.
- Booleans: `Active` of a constraint or an option is false only for `false`. Of an activity it is true for `yes`, `true` or `1`, else false, with a warning if it isn't `no`, `false` or `0`.
- **Students.** A set joins the one above it when its `Name` is read; without one, a group or subgroup is lost.
  - A group whose name was read before in *another* year is that earlier group. The rest of this one isn't read, and subgroups that came before its name are forgotten. The same for subgroups.
  - Errors: the same name twice in one year or group, the same name at two levels, two years with one name, two `Name` elements, a negative number of students.
  - `Number_of_Divisions` and `Number_of_Categories` are required if there are divisions or categories, and must be right.
- **Activities.** `Weekly`, `Biweekly` and `Fortnightly` are skipped. `Subject_Tag` is `Activity_Tag`, and `Number_Of_Students` is `Number_of_Students`. An empty tag is dropped, but two empty tags count as a repeat. Without a total duration, it is the duration.
  - After the children, the first of these that holds is an error: id under 0; id already used; group id under 0 or missing; duration under 1; no subject; repeated teachers, then students sets, then tags;
    a given number of students under 0; an unknown name. The last lists them all, with the position of each.
- **After the last list** (20658), in the mornings-afternoons mode: if the number of real days isn't `days / 2`, they become every second day, from the first, without long names. If the number of real hours isn't `2 * hours`,
  they become each hour's name with ` AM`, then each with ` PM`.

## Reading constraints
**Weight.** A constraint starts with weight 0, or 100 for the two basic ones, so a constraint without a weight gets 0 and not 100. The old elements `Weight` and `Compulsory` set it (README).

**Duplicates** (`addTimeConstraint` 12722, `addSpaceConstraint` 13199) aren't added, with the information "Constraint\n%1\nnot added - must be a duplicate". The same as one before means:

| Type | Same |
|---|---|
| BasicCompulsoryTime, BasicCompulsorySpace, BreakTimes | always: only one |
| TeacherNotAvailableTimes, StudentsSetNotAvailableTimes | the teacher or students set. Not for RoomNotAvailableTimes |
| ActivityPreferredStartingTime, ActivityPreferredDay | activity, day, hour, weight, active. Not "permanently locked" |
| ActivityPreferredRoom | activity, room, set of real rooms, weight, active. Not "permanently locked" |
| MinDaysBetweenActivities, MinHalfDaysBetweenActivities | ids in the same order, minimum, "consecutive if same day", weight. Not active |

**The seven special readers**
- `TeacherNotAvailable` (21290), `StudentsSetNotAvailable` (22551), `Break` (32453), `RoomNotAvailable` (51695): version 4 constraints with one interval of one day. They have `Weight_Percentage`, `Active`, `Comments`, `Day`, `Start_Hour`, `End_Hour`
  and the name (`Teacher_Name` or `Teacher`, `Students`, `Room_Name` or `Room`). The weight starts at 100.
  - An unknown start hour is "Hour %1 is the last hour - impossible". An unknown end hour is the end of the day. An end at the first hour is "Hour %1 is the first hour - impossible".
  - A negative weight is the error "Weight percentage incorrect", except for rooms, where the original aborts.
  - Missing parts: "Field missing: Day", then `Start_Hour`, `End_Hour`, then the name.
  - If there is already a constraint of the new type (`...NotAvailableTimes`, `BreakTimes`) for that name, the slots that it lacks are added to it and nothing else of this one is kept. Otherwise it becomes a new one.
- `ActivityPreferredTime` (29221) and `ActivityPreferredStartingTime` (29418), which are the same: `Weight` (becomes 100), `Weight_Percentage`, `Compulsory`, `Active`, `Comments`, `Permanently_Locked`, `Activity_Id`, `Preferred_Day` or `Day`, `Preferred_Hour` or `Hour`.
  - With both: an information if `Permanently_Locked` was missing, then the id and the weight are checked.
  - Otherwise: an information, and it becomes `ActivityPreferredStartingTimes`. Without a day, that has every day at the given hour (which is -1 if there was none either, and isn't written); without an hour only, the given day at every hour.
    **Active and comments are lost, and neither the id nor the weight is checked.**
- `ActivityPreferredRoom` (52797): as above with `Room`, `Number_of_Real_Rooms` and `Real_Room`. A real room must not be virtual. The checks are, in order: the number of real rooms, the information about locking, the id, the room, the weight.

The exact texts are in those functions and in `tools/schema/model.py`.

## Writing
`Rules::write` (20725) and each `getXmlDescription`. Byte order mark, `\n` line ends, two spaces for each level, one element on a line, `</fet>` and a line end last.
`protect` (`timetable_defs.cpp` 166) replaces `&`, `"`, `>`, `<` and `'`. Nothing else is escaped, not even a carriage return.

Order: mode, institution, comments; in the terms mode the two numbers; days; real days; hours; real hours (both only in the mornings-afternoons mode); subjects, activity tags, teachers, students, activities, buildings, rooms, time constraints, space
constraints, generation options. Every list is written, even if it is empty. A teacher's behaviour is written only in the mornings-afternoons mode. The sets of real rooms are written only for a virtual room.
A year has a fixed comment line before `Number_of_Categories`. A constraint has its weight, its fields, `Active` and `Comments`.

Reading what was written and writing it again gives the same bytes, with three exceptions. The first changes the data; the original saves the other two but then refuses to open them.
- A carriage return in a text (from `&#13;`) is written as it is, so it is read back as a line feed.
- A converted preferred time with neither day nor hour: its slots have no hour, so "Preferred_Starting_Time is incorrect".
- `TwoSetsOfActivitiesOrdered` and `TwoSetsOfActivitiesSameSections` when the file that was read left out one of the sets: "Empty list of activity id-s...".

**Decision: the port differs from the original here, so that whatever it saves can be opened again.**
- A carriage return in a text becomes a line feed when it is first read, which is what the original ends up with after saving once.
- The other two are refused when first read, with an error that names the constraint. Edits that would make such data are refused in the same way.

So the model has an invariant, `Writable`, that reading and every edit keep, and the contract to prove is: for all rules that are `Writable`,
reading what was written gives the same rules, apart from the data that the mode doesn't use (below).

Data that the mode doesn't use is lost: the two numbers for terms, real days and hours, and behaviours.

## Where the original aborts
These files make the original stop at an assertion or crash. The port must give an error.

| Input | Why |
|---|---|
| Two days or two hours in one slot, in the 27 readers with `slots` | assertion in the reader |
| No `Interval_Start_Hour`, in the types where it starts at `hours`; no `Preferred_Day` in ActivityPreferredDay | reads outside the list of names when writing |
| A basic constraint with a weight under 100 | assertion when writing (`timeconstraint.cpp` 9401, `spaceconstraint.cpp` 2953) |
| A teacher without a behaviour in the mornings-afternoons mode | assertion when writing (`teacher.cpp` 93) |
| A year without a name, or a second `Students_List` | assertion after the students (17655, 17660) |
| A version number over 32 bits | assertion (15673) |
| `RoomNotAvailable` with a negative weight | assertion (51823) |
| An exception list that names an unknown teacher | index -1. *From the source* |

## Mistakes in the original to copy
- The message about too many hours says "Number" whatever the element is called.
- The limit on long names of real days and hours counts the names instead.
- Three readers say "Day %1 is nonexistent" for a wrong hour (`bad_hour` in `reading.json`).
- The count of a set of slots keeps its value for the next set, so a later set can leave it out.
- The conversion of a preferred time drops active and comments, and can write a weight outside 0 to 100.
- With old `Number` for hours, long names that were read are kept in front of the empty ones, so they count for the first hours.

*Deliberate difference:* the original fills `%1`, `%2` one after the other, so a name that contains `%2` is replaced too. Fill them all at once.

## After reading: the internal structure
*From the source* (`computeInternalStructure`, 6589). The generator works on this: every name and id becomes a dense index, once.
1. A year without groups gets one called "NAME Automatic Group", and a group without subgroups one called "NAME Automatic Subgroup", with " 2", " 3" and so on if the name is taken.
   Subgroups are numbered in the order in which years and groups refer to them.
2. Virtual rooms need at least two sets, each with at least one real room, none repeated and none virtual.
3. Active activities are numbered in order. An activity's subgroups are those of its students sets, each once, in order. Its activity tags are an unordered set in the original: sort them.
4. A constraint is left out if it isn't active, or by `skipped_for_inactive_activities`, with an information.
5. The others are resolved with the checks in `failures`. All are tried, so there can be several messages; any failure stops the generation.

Teachers, subjects, tags, buildings and rooms keep their position as their index.
