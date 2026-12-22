# W7a: safe to use locally, and more editing

The parts of W7 that need no hosting decision, and the largest editing gap that W3 left. All in `app/`, apart from the generator
in `tools/schema/dayhour.py` and the oracle's new mode in `tools/schema/reference/driver.cpp`.

## What works
- **Backups.** The API backs up the database when it starts and then every `FET_BACKUP_HOURS` (24), with SQLite's own backup, so
  it is safe while people edit. Each copy is opened and checked (`integrity_check`, and the main tables are there) before it
  counts. The newest `FET_BACKUP_KEEP` (14) are kept, in `app/backups/` (`FET_BACKUPS` in `compose.yaml` moves them, to a
  synced folder for example). The log says each one: `backup: fet-20261222-110102.db (84192 KB), checked`.
- **Restore.** `docker compose run --rm --no-deps api node dist/db/restore-cli.js` lists the backups; with a name it restores
  that one, after checking it, and keeps the database it replaces beside it. The steps are in the README, "Backups".
- **Download everything.** Owners can download all that the organisation holds as one zip (People page): each timetable as a
  FET file, with its history, its generations (with their seeds) and its pupils as CSV that the app reads back, and the members.
- **New timetable.** "New timetable" starts an empty one with a name, a school's name, and its days and hours, as FET's
  File > New does (`Rules::init`, and the two basic compulsory constraints).
- **Changing how many days and hours there are.** "Change days and hours" on the Data > Days and hours page adds and takes away
  days and hours, besides naming them. As in FET (`DaysForm::ok`, `HoursForm::ok`), each constraint that no longer fits is
  changed to fit (`repairWrongDayOrHour`) or removed when it can't be, and the dialog says how many first, as FET asks.
  Constraints name days and hours by their place, as in FET, so taking one away in the middle moves the later ones up; the dialog
  says so when that happens.
  - The three functions of each of the 357 constraint types are translated from FET's C++ by `tools/schema/dayhour.py` into
    `app/src/edit/dayhour.ts` (156 distinct bodies). It knows only the statements those bodies use and stops on anything
    else. `--check` compares the checked-in file. `dayhour-run.ts` unpacks a constraint's fields into the original's members,
    runs them, and packs them back.

## Checks, with real results (cloud container, Docker Compose, 2026-12-22)
- `npm test`: 97 passed. New: `test/backup.test.ts` (a backup while open, keeping the newest, a restore to exactly that moment, a file that isn't this app's database refused), `test/export.test.ts`,
  and a repair in `test/edit.test.ts`. `test/authz.test.ts` has the two new routes for every role.
- `npm run check:dayhour` (needs the `readwrite` image rebuilt, for the driver's new `resize` mode): every FET example and
  hand-made case, each with ten changes (one day fewer, one day, two more, one hour fewer, three fewer, one hour, three more,
  two fewer of each, two of each, one more of each). Result: **2,103 of 2,103 give FET's file byte for byte**, and the same
  numbers of constraints changed and removed that FET counts for its question (1,195 changes touched constraints: 66,571 changed,
  65,279 removed). 10 cases where the new names clash are refused by both. 1,127 in the mornings-afternoons mode are refused as
  "not supported yet". In 27 cases a repair made two constraints the same; FET's own save keeps both, and opening that file drops
  the second. The app keeps what FET opens, so the check compares with FET's file after FET has opened and saved it again.
- Planted bugs, each caught by `check:dayhour` (on one change of every file): MinDays repaired to `days-2` and a maximum of
  hours repaired to `hours-1` (8 failures); a list of slots packed back with the hours mixed up (161 failures).
- `npm run check:w3` (browser) now also removes a day and adds an hour, starts a new timetable with six days, and downloads the
  organisation's zip: passed, with axe on each dialog.
- Restore tried end to end under Docker: a person added before the backup is there after the restore, one added after it is gone,
  and the old database is kept as `fet.db.before-restore-STAMP`.
- Two new timetables, exported and read back by FET's `readwrite` image: byte for byte the same.
- `tools/check_shortcuts.sh` passes.

## Missing
- Changing the number of days or hours in the mornings-afternoons mode (it also changes the real days and hours).
- Backups go to a folder on the same machine. Copying them elsewhere waits for the hosting decision (W7).
- The rest of W7: staging and production, monitoring, the source offer, privacy documents, an outside security test.

## For the next agent
- After changing FET's version: `python3 tools/schema/dayhour.py` and `npm run check:dayhour`.
- The oracle's `resize DAYS HOURS` takes `N`, `+N` or `-N`, and writes `a.resize` with FET's counts, one line for days and one
  for hours.
