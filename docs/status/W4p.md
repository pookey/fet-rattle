# W4p: pupils and their classes

Asked for by the user on 2026-12-21. Builds on W4. All in `app/`. Design: `docs/design/webapp.md`, "Pupils and their classes".

## What works
- **Pupils page** (Data, then Pupils). For each year, a list of pupils, each with a name, an optional school reference, and the
  classes they take. A class is a group of the year, and a new class name becomes a group when saved. Pupils can be added, changed
  and removed. Search works on names and classes.
- **CSV upload.** One row per pupil, with a header row: Name, Year, an optional Code, and then either one column per option block
  (each cell holds the class taken, or nothing) or a Classes column separated by semicolons. Commas, semicolons or tabs all work,
  and so do quoted fields. The file is checked in the browser first and saved year by year. A pupil already listed keeps their
  record when the code matches, or the name matches if neither has a code.
- **Subgroups worked out** (`src/pupils/derive.ts`). Each set of classes that at least one pupil takes becomes one subgroup, named
  "Year: class + class". It goes in each of those classes' groups, with its number of pupils. Each class's number and the year's
  number are set too. A later change removes only the subgroups the app made (FET's `Rules::removeSubgroup` behaviour, through
  `src/edit/remove.ts`) and leaves any the school made by hand. FET's limit of 30,000 subgroups is enforced. FET's own "Divide year
  by categories" (`splityearform.cpp`) instead makes every possible combination, used or not.
- **Revisions.** Each save is a revision ("Changed the pupils of Y10"), so it can be compared and restored. Restoring brings back
  the pupils' classes as they were. Renaming a year or a class through the usual editors carries over into the pupils' data, and a
  removed one drops out of it.
- **A pupil's own timetable.** The grid gets a "Pupils" view: their subgroup's week, with their classes shown.
- **Personal data.** Names and references are kept in their own table (`pupils`), scoped to the organisation. Revisions hold only
  ids and classes. The `.fet` file, and so FET and every export, sees only the subgroups and their counts. Removing a pupil deletes
  their name outright, and older revisions keep their classes with no name ("A removed pupil").

## Checks, with real results (cloud container, Docker Compose, 2026-12-22)
- `npm run check:w4p` (`scripts/w4p-check.ts`): a made-up school with years Y10 and Y11 of 300 pupils each. Every pupil is in a
  tutor group, a maths set and one class in each of three option blocks, entered through the API. Result: 600 pupils in 567
  subgroups. Every pupil is in exactly one subgroup, whose groups are exactly their classes. Every class's group holds exactly its
  pupils' subgroups, and every count adds up. No name is in the file. FET's `readwrite` reads the export and writes it back byte
  for byte. The app generated a timetable (solved), with 13,200 pupil-lessons and no pupil anywhere twice at once. After one pupil
  changed options there were 568 subgroups, and the same checks passed. "W4p check passed".
- `npm run check:w4p-browser` (`e2e/w4p.ts`): a pupil added by hand with a new class, an empty class list refused, a CSV upload of
  three pupils, the subgroups shown, a change of class and a removal, history, then a generation and one pupil's week holding
  exactly their lessons. 10 axe checks (light and dark) passed, "W4p browser check passed".
- `npm test`: 30 passed, including `test/pupils.test.ts` (derivation, refusals, renames, CSV, and the API with restore and removal).

## Notes
- A pupil must take at least one class: FET has no subgroup outside a group.
- A subgroup is named after its classes when it is made. Renaming a class doesn't rename the subgroups; the next save of that
  year's pupils does.
- A constraint the school puts on one of the app's subgroups goes when that combination disappears, as it would in FET.

## Missing
- Importing pupils from a school's management system directly (only CSV for now), and exporting the list.
- Moving a pupil between years in one step: remove them from one year and add them to the other.
- Per-pupil constraints (for example, a pupil not available on a day). FET can only constrain the subgroup, which other pupils
  share.
