# Task 1a: fet-model and fet-xml
Paths: `crates/Cargo.toml` (workspace, members by explicit list including ../ siblings `fet-rng` owned by task 1b), `crates/fet-model`, `crates/fet-xml`, `tools/schema` , `docs/status/1a.md`.

Build the foundation every later crate uses.
1. `fet-model`: all data in the original's `Rules` (modes, days, hours, terms, subjects, tags, teachers, students years/groups/subgroups,
   buildings, rooms including virtual rooms, activities, group activities in initial order, settings saved in the file, comments, active flags).
   Constraints are data: a static schema table with, for each of the original's time and space constraint types, its XML name, and its
   fields in order with name, kind (weight, teacher, students, subject, tag, room, building, activity id, list, slot, interval, count, bool, text...), repeated-group structure, limits and
   default, plus its category and short and long English labels taken from the original. One generic instance type holds the values with typed accessors.
   A small number of irregular types may have their own code. Later crates match on a constraint-kind enum, so make that ergonomic and exhaustive.
2. Extract the table from the C++ with a script in `tools/schema` (Python, standard library) and check in its output. Report any of the original's
   types (275 time and 82 space class declarations, a few of which may be nested or base types) that it doesn't cover.
3. `fet-xml`: read and write `.fet`. Port the original's legacy handling in `Rules::read` (old names, old defaults, skipped items, warnings returned as a list).
   Include a small XML reader with entities, CDATA, comments, UTF-8 and BOM; no external entities; bounded nesting.
4. Number formatting must match `CustomFETString::number`.
Design for the generator's needs: dense integer indices after an "internal structure" step, with names resolved once.
Acceptance: for every `.fet` in `upstream/fet-7.14.0/examples`, read then write gives the same bytes as the file the original writes
(`*_data_and_timetable.fet`, less the constraints it adds for the solution; or find a better reference and justify it), or a listed, explained difference.
Also read(write(x)) == x, and malformed-input tests. Write the design in `crates/fet-model/README.md`, since five later tasks depend on it.
