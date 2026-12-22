# Constraint schema of FET 7.14.0
Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0. Generated from its C++ source; don't edit the JSON.

| File | Contents |
|---|---|
| `schema.json` | The 357 constraint types: fields, limits, modes, names, descriptions, later checks |
| `reading.json` | The 434 XML elements that can hold a constraint, and the 415 readers that turn them into one of the types |
| `coverage.txt` | What is covered, and the fields of each type on one line |
| `extract.py` (with `cxx`, `classes`, `readers`, `descriptions`, `failures`) | Makes these three. C++ that it doesn't recognise stops it |
| `model.py` | A Python reader and writer that uses the JSON, to test it. Not part of the port |
| `verify.py` | Compares `model.py` with the original |
| `verify_port.py` | Compares the port in `rattle/` with the original, on the same files |
| `random_rules.py` | Random timetables, of the kind that the port's `Writable` accepts, written as the original writes them; the original reads and writes them, for `verify_port.py` |
| `rattle_tables.py` | Writes the tables in `rattle/model_schema` and `rattle/xml_table` from the two JSON files. `--check` only compares |
| `dayhour.py` | Writes `app/src/edit/dayhour.ts`: each type's `hasWrongDayOrHour`, `canRepairWrongDayOrHour` and `repairWrongDayOrHour`, translated line by line. `--check` only compares |
| `reference/` | Builds the docker image `fet-readwrite:7.14.0`: the original's engine with a small `main` |

    python3 tools/schema/extract.py           # write; add --check to compare with the checked-in files
    sh tools/schema/reference/build.sh        # once
    python3 tools/schema/verify.py WORK upstream/fet-7.14.0/examples     # about 2 minutes, 350 MB in WORK
    python3 tools/schema/random_rules.py WORK 5000 3                     # 5,000 random files, in a minute
    python3 tools/schema/verify_port.py --pack WORK rattle/model_cli/dist/random.tar.xz   # then on the VM, as for verify.tar.xz

## `schema.json`: `constraints`, in the original's order, time first
| Key | Meaning |
|---|---|
| `name`, `xml_name`, `number`, `space` | `TeacherMaxDaysPerWeek`, its XML element, the original's type number, whether it is a space constraint |
| `category` | Our grouping for menus, made from the name |
| `modes` | Where it can be used (`canBeUsedInOfficialMode` and so on). Reading doesn't check this |
| `any_weight` | Whether a weight under 100% is allowed (`timeConstraintCanHaveAnyWeight`). Reading doesn't check this |
| `skipped_for_inactive_activities` | When `hasInactiveActivities` is true, so that generating ignores it. See below |
| `fields` | In the order in which they are written |
| `label`, `long_label` | Its name, and the sentence that says what it does |
| `short_description`, `long_description` | Templates of `getDescription` and `getDetailedDescription`. See below |
| `failures` | The checks of `computeInternalStructure`, in order: our name for each, and the original's title and text. The last `%n` is the long description |

**Field:** `name` (the same meaning has the same name in all types), `kind`, `tag`, and where they apply `count_tag`, `default`,
`min`, `max`, `optional` (may be empty, meaning any), `skip_negative` (a negative number isn't written).
`default` is the value before reading. A list starts empty and a name starts as empty text.

A limit is a number, `null` (none), or an expression of `days`, `hours`, `terms` and `days_per_term`, with whole-number division.
`days_by_mode` is `days/2-1` in the mornings-afternoons mode, else `days-1`. If the upper limit is under the lower one, it counts as the lower one.

| Kind | Value | Written as |
|---|---|---|
| `Int`, `ActivityId` | number | the tag |
| `Duration` | number, or under 1 for any | the tag, empty for any |
| `Bool` | | `true` or `false` |
| `Teacher`, `Students`, `Subject`, `ActivityTag`, `Room`, `Building` | name | the tag |
| `Day`, `Hour` | index, or -1 | the tag with the name; nothing if -1 |
| `IntervalStart`, `IntervalEnd` | hour index; the end may be `hours` | the tag with the hour's name. An end of `hours` is empty, with a comment line after it |
| `RealIntervalStart`, `RealIntervalEnd` | hour index to `2*hours`; the afternoon follows the morning | `Interval_Start_Day` or `Interval_End_Day` (`Morning`, `Afternoon`), a comment line, then as above |
| `ActivityIds`, `ActivityTags`, `Rooms` | list | `count_tag`, then the tag for each |
| `RealRooms` | list | the same, or nothing if it is empty |
| `ActivityIdSet` | list | the tag, with `Number_of_Activities` and an `Activity_Id` for each inside it |
| `Slot` | day and hour | the tag, with `Day` and `Hour` inside it; each only if it isn't negative |
| `Slots` | list of these | `count_tag`, then the tag for each |
| `SlotSets` | list of lists | `count_tag`, then for each the tag with `Number_of_Selected_Time_Slots` and a `Selected_Time_Slot` for each |

**Descriptions:** text with placeholders. The number in one is the position of a field in `fields`, from 0.

| Placeholder | Gives |
|---|---|
| `{w}` | the weight, as `docs/design/model.md` formats numbers |
| `{i3}`, `{t3}`, `{b3}`, `{n3}` | the field as a number, as text, as `yes` or `no`, or its number of items |
| `{d3}`, `{h3}` | the name of its day or hour. An afternoon hour of a real interval has the name of the morning's |
| `{a3}`, `{A3}` | the short or long description of that activity |
| `{*3\|x}`, `{,3\|x}`, `{;3\|x}` | `x` for each item, with nothing, `, ` or `; ` between them |
| `{?3\|x\|y}` | `x` if the field is set, else `y`. Set means true, text or a list that isn't empty, a number from 1, or an interval end under `hours` |
| `{S3\|x\|y}`, `{E3\|x\|y\|z}` | by the half of a real interval's start (morning, afternoon) or end (morning, afternoon, end of the afternoon) |

Inside a repeated `x`, a letter without a number is the item itself: `{i}`, `{t}`, `{a}`, `{A}`, `{d}`, `{h}`, and `{g}` for the day and a space
(nothing if there is no day). In a list of sets, `{i}` is the set's position from 1 and `{,|x}` repeats over the set.

Around the templates, `getDescription` starts with `✗ - ` if the constraint is inactive and ends with `, C: ` and the comments if there are any.
`getDetailedDescription` ends with `Active time constraint=no` (or `space`) and `Comments=...` lines in the same cases.

**`skipped_for_inactive_activities`:** `Never`; `WhenAny` of its activities is inactive; `WhenNoneLeft`; `WhenOneLeft` (or none);
`WhenOneLeftOfSeveral` (the same, if it names at least two); `WhenNoMatchLeft` (it describes activities, some match, and all of them are inactive);
`WhenEitherSetEmpty`; `WhenBothSetsEmpty` (of active activities).

## `reading.json`
**`elements`:** for `time` and `space`, each XML element with its `reader`, the `message` that the original shows each time, and `when` it counts:
`always`; `old`, only in a version 5 file of the Morocco, Algeria or MA editions; `new`, in all others; `deprecated`, skipped with a warning.
A tag can have an `old` and a `new` row. Messages have the title `FET warning` if deprecated, else `FET information`.

**`readers`:** seven are `special`; `docs/design/model.md` describes them. The others say which type they create and
- `start`: values that differ from the type's defaults. For a `Slot`, it is both the day and the hour.
- `counters`: the starting values of counts that the file gives.
- `elements`: what to do with each child element, in any order and any number of times. Others are unrecognised (see `model.md`).
- `checks`: made in this order after the last child.

`FAIL` below means: raise the error and give up this constraint. Texts in quotes are the original's, with `TAG` for the element's name and `TEXT` for its text.

| Operation | Effect |
|---|---|
| `weight` | The weight becomes the number in the text |
| `fixed_weight` | It becomes `weight`; the text is ignored |
| `compulsory` | It becomes `yes_weight` if the text is `yes`, else 0. With a `field`, that becomes true or false too |
| `active`, `false_only` | False if the text is `false`; anything else changes nothing |
| `true_only`; `true_false` | True if the text is `true`; else unchanged, or false |
| `comments` | The text |
| `int`, `int_plus_one`, `count` | The whole number, plus 1, or into a counter |
| `int_range` | The number. Outside `min` and `max`, FAIL "TAG is incorrect"; with `go_on` it raises the error but doesn't give up |
| `min_activities` | The same with "The minimum number of activities must be greater than or equal to 1 and less than or equal to 500000." |
| `int_inform` | The number. Over `max`, an information with `message`: `%1` is the value of `name_field` so far and `%2` the text, or without one `%1` is the text |
| `int_not_zero` | The number; if it is 0, an information with `message`, and it becomes 1 |
| `duration` | The number, or -1 if the text is empty |
| `yes_no` | True for `yes`, `true` or `1`, else false. If it isn't `no`, `false` or `0` either, a warning with `message` (`%1` is the tag) |
| `empty_days_old` | 0 if the text is `true`, else `days` |
| `name` | The name. Unknown: FAIL "Teacher TEXT does not exist" (or Students set, Activity tag, Subject, Room, Building). Empty counts as unknown unless `optional` |
| `activity_id`, `activity_ids` | An id, or one more. Unknown: FAIL "Activity with id TEXT does not exist". With `once_message`, FAIL with it if there is already such a constraint for the activity |
| `tag_count`, `room_count` | A counter. Under 2: FAIL with `message`. Under 1: FAIL "TAG is incorrect (should be greater than or equal to 1)" |
| `tags` | One more. If `known` and unknown, FAIL as for a name; if repeated, FAIL with `message` (`%1` is the name) |
| `rooms` | One more. Unknown: FAIL as for a name |
| `day`, `interval_start` | The index. Unknown: FAIL "Day TEXT is nonexistent" or "Hour TEXT is nonexistent" |
| `interval_end` | The same, but empty is `hours`, and the error ends with " (it is also not void, to specify end of the day)" |
| `start_day`, `end_day` | Remembers `Morning` or `Afternoon`. Else FAIL "'Interval_Start_Day' TEXT is neither 'Morning' nor 'Afternoon'" (or End) |
| `slots` | One more slot, from one child called as in `day` and one called as in `hour`. None, or more than one: FAIL "TAG is incorrect". An unknown hour says `bad_hour`, which is `Day` by mistake in three readers |
| `slots_last` | The same with `Day` and `Hour`, but the last of several counts |
| `slot` | Sets the day and the hour; one that isn't given stays -1 |
| `activity_id_set` | `Number_of_Activities` into the counter, and each `Activity_Id`. Then FAIL "Field Number_of_Activities not met" if the counter is -1; "The value in field Number_of_Activities is not equal to the number of Activity_Id fields which were read"; `empty_message`; `repeated_message` |
| `slot_sets` | One more set: `Number_of_Selected_Time_Slots` into the counter, which **keeps its value for the next set**, and the `Day` and `Hour` of each `Selected_Time_Slot`. FAIL "The number of Day which were read is not equal to the number of Hour which were read", then "Number_of_Selected_Time_Slots does not coincide with the number of Selected_Time_Slot which were read" |

| Check | Effect |
|---|---|
| `weight`, `range` | Brings the value inside 0 to 100, or `min` to `max`, with a warning. The texts are in `verifyDoubleValue` and `verifyIntValue` |
| `count` | FAIL "`count_tag` does not coincide with the number of `tag` which were read" |
| `some_rooms` | FAIL with `message` if the counter is under 1 |
| `found` | FAIL "`label` not found" if the value (of a slot, its `part`) is negative |
| `required` | FAIL "`tag` not found" if that element wasn't there |
| `name` | FAIL "`label` name is missing or is not valid in the constraint" if the name is empty or unknown |
| `activity_id` | FAIL "Activity with id N does not exist" |
| `some_ids`, `more_than_one_id` | FAIL "Empty list of activity id-s in the constraint", "Only one activity id in the constraint" |
| `different_ids`, `no_repeated_ids` | FAIL "Incorrect list of activity id-s in the constraint - it contains duplicates" |
| `add_start_day`, `add_end_day` | FAIL "Tag 'Interval_Start_Day' not met" (or End) if it wasn't there; adds `hours` to the value if it was `Afternoon` |
