# The multi-tenant web app

Proposed on 2026-12-21, and reshaped the same day: **the web app comes first, built on the original FET.** W0 and W1 are built (`app/`, `docs/status/W0-W1.md`).

The user's aim is a web interface that makes timetabling feel like a modern, usable web app. So the app is built against stock
FET 7.14.1's command-line engine (`fet-cl`), run as a black box, with the app's own data model and a translation layer between the two.
The Rattle port goes on as a second track. Its proved parts are swapped in behind the same seam, one at a time, once each matches the
original. `docs/design/web.md` describes the earlier single-user prototype in Rattle, which stays as a test bed for the port.

The first thing to work is **importing FET's example files** into the app's data model and showing them in the interface, so the app
can be tried on real-shaped data from the start.

Derived from FET 7.14.1 by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.

## What it is
- An **organisation** (a tenant: a school, a group of schools, or a person trying it out) has **members** and **timetables**.
- A **person** signs in once and can be a member of several organisations, with a role in each.
- A **timetable** is the data of one FET file (days, hours, subjects, teachers, students, rooms, activities, constraints) with its
  history: every revision, and the edits between them, with who made them and when.
- Several members can edit the same timetable at once and see each other's changes as they happen.
- Generating runs as a job in the background. Its progress shows in the app, and it can be stopped.
- Timetables can be **published**: a read-only view for staff, by link or to members with the viewer role.
- `.fet` files are the format for import and export, so the desktop FET opens anything the app saves, and the other way round.

## Shape

    browser: the app (TypeScript, React)
        |  HTTPS
    edge: TLS, static files, rate limits
        |
    api (TypeScript): sign-in, organisations, roles, the data model, edits, live updates  <->  SQLite, through an ORM
        |  job queue (in the database)
    worker: model -> .fet (translator) -> engine -> result files -> translator -> model
                                          |
                                          engine = stock fet-cl in a container, today;
                                          Rattle parts, swapped in one at a time, later

| Part | What and why |
|---|---|
| The app | TypeScript, React, Vite, Radix primitives, Tailwind, TanStack Query and Table. A modern interface needs script in the browser: tables that filter as you type, a timetable grid with drag and drop, live updates |
| `api` | TypeScript on Node, the same language as the app, so types are shared. It owns the data model, who may do what, and editing together |
| Database | SQLite, through an ORM that also speaks Postgres (Drizzle), so the database can be changed later without rewriting queries. It holds the data model, the history, the job queue and the audit log. One file, nothing always on, so the trial costs nothing while idle |
| `worker` | Takes jobs from the queue. Writes the timetable as a `.fet` file, runs the engine in a container with no network and a CPU and time limit, and reads the results back |
| Translator | A TypeScript library: `.fet` to data model and back, and FET's result files to placements. Driven by `tools/schema/schema.json` and `reading.json`, which already describe every constraint type's XML |
| Engine | Today: `fet-cl` 7.14.1, in three builds that the user chooses from for each generation (`app/README.md`, "Engines"). The default has the speed patches of `patches/fet-7.14.1`, which leave its results the same. A fourth, off by default, leaves the search to the Rattle port (`oracle/engine/README.md`) |

## The translator, and how it is tested
- `.fet` to model and back, from `schema.json` and `reading.json`. `tools/schema/model.py` already does this in Python and writes the
  same bytes as FET on 16,822 files (`docs/status/1a.md`), so the translator is a port of it to TypeScript, tested the same way.
- Results back: the placements of `*_activities.xml` (day, hour, room per activity), the soft conflicts, and the seeds before and after.
- What FET holds that the app doesn't show yet is kept as it is, so nothing is lost on the way through.
- **Three checks, run on every example file and every golden case (`oracle/golden/`):**
  1. *Import and export*: import the file into the database, export it, and compare byte for byte with what FET itself writes when it
     opens and saves that file (the reader's rewrite, already recorded for phase 3).
  2. *Re-solve*: run `fet-cl` on the exported file and on the original file with the same seeds and time limit. The timetables, soft
     conflicts and seeds after must be the same, which shows the export means to FET exactly what the original did.
  3. *Results back*: import the generated `*_data_and_timetable.fet`; every activity's place in the app equals its place in
     `*_activities.xml`, and exporting that gives FET's file again.
- A file the translator can't read yet is refused with "not supported yet" and what it is, never imported with parts dropped.

## The seam: what the engine does
The worker calls the engine only through these operations. Each is a program run in a container, with files in and files out, so
the stock program and a Rattle binary are interchangeable.

| Operation | Today (stock FET) | Rattle part that can replace it | Ready? |
|---|---|---|---|
| Read and check a `.fet` file | The app's translator, which gives FET's result and messages (W1). `fet-cl` can't do it: it refuses a time limit of 0 seconds | `xml_fet` / `model_cli`: same bytes and messages on 16,822 files | Yes (phase 3) |
| Prepare: impossible-data checks before generating | `fet-cl`'s precompute messages | `precompute` | Partly (5b) |
| Explain why a timetable is impossible, beside generating | `oracle/cpsat/why.py`, a constraint solver (`docs/status/impossible.md`). FET itself never proves this | None yet: a small proved checker of the reason would fit | No |
| Generate | `fet-cl --inputfile --outputdir --timelimitseconds --randomseed...`, reading `*_data_and_timetable.fet` and `*_activities.xml`, or `out-highest/` on a timeout | `generate` | No (5c paused) |
| Certify: every hard constraint holds | Nothing in stock FET; the app trusts its result | `valid::certify` | Pilot only (phase 4) |
| Export HTML, CSV, XML | `fet-cl`'s own output files | `export_cli`: same 58 kinds of file | Yes (phase 6) |

- A part is swapped in only after it gives the same results as stock FET on the golden cases and on the app's own recorded jobs
  (shadow runs: both run, the stock result is used, differences are logged). A setting per operation chooses which runs.
- `certify` is the first Rattle part the app gains from, since stock FET has none: once phase 4 is done, every generated timetable is
  certified before it is shown.
- Checked in W0 against `fet-cl`'s source and by running it (`app/src/engine/fetcl.ts`): it refuses a 0-second limit, prints one of four
  outcomes and exits 0 for each, exits 1 when it refuses the input, writes `NAME-highest/` and `NAME-current/` when it stops early, and
  logs its progress in `logs/max_placed_activities.txt`. SIGTERM stops it with the best timetable written; SIGINT without.

## The data model (SQLite, through the ORM)
- The schema and every query are written with the ORM and its migrations, never SQLite's own SQL, so moving to Postgres is a change of
  driver and a migration run, tested by running the whole test suite against both before the switch.
- SQLite in WAL mode: one writer at a time, which suits a trial; the API's lock per timetable already puts edits in order.
  Revisit at many organisations or when the API runs on more than one machine.
- `people`, `orgs`, `memberships` (role), `invitations`, `audit`.
- `timetables` (org, name, head revision, published, the published link's id), `revisions` (number, author, time, the whole model as
  JSON, and the edit that made it), `jobs` (state, settings, seed, progress, log, result).
- Real dates (`timetables.calendar`): terms, holidays, weekdays and lesson times, which FET has no place for. Beside the revisions and
  never in the `.fet` file (`docs/status/term-dates.md`).
- The model inside a revision follows `docs/design/model.md`: entities in the order of the file, since order decides FET's output
  and its tie-breaking. Constraints are `{type, weight, fields, active, comments}`, with `fields` checked against `schema.json`.
- A revision holds the whole model: a school's data is a few megabytes at most, so this keeps history, compare and restore simple.
  Revisit if storage grows.

## Signing in, and who is who
- OpenID Connect, with Google and Microsoft accounts (what most schools use), and one-time codes by email for people without either.
  A maintained library in the API, not hand-written code.
- Sessions in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, and an `Origin` check on every change, as 7b does.
- Invitations: an owner adds an email with a role, and the person gets the membership when they sign in with that verified email.

How it is built (W5, `app/src/server/signin.ts`, `data.ts`):
- OpenID Connect through `openid-client` 6: authorization code with PKCE (S256), `state` and `nonce`. The state is kept in the
  database for 10 minutes and must also match a short-lived cookie, so a sign-in finishes only in the browser that started it.
  The email must be verified (`email_verified`), except for a provider marked `trustEmail` (Microsoft, whose addresses the
  school's administrator sets). Providers are set in `FET_OIDC`; the app has no client secrets of its own.
- Email codes: six digits, kept only as a hash, 10 minutes, 5 tries, at most 5 codes an hour for an address. Sent by SMTP
  (`FET_SMTP_URL`), or written to files (`FET_MAIL_DIR`) for trying it out.
- Signing in never makes an organisation. Someone with no invitation sees "You're not in an organisation yet". Organisations are
  made by a platform administrator (`FET_ADMIN_EMAILS`), who becomes the first owner and hands over by inviting the school's owner.
- The development sign-in (`FET_DEV_SIGNIN`, on in the local Compose file) still makes a person their own organisation.

## Roles
| Action | Owner | Editor | Viewer | Published link |
|---|---|---|---|---|
| See the organisation's timetables list | yes | yes | yes | no |
| Open the data of a timetable | yes | yes | yes | no |
| Edit data, start and stop a generation, restore a revision | yes | yes | no | no |
| See a published timetable | yes | yes | yes | that one only |
| Publish or unpublish, delete a timetable | yes | no | no | no |
| Add or remove members, change roles, rename or delete the organisation | yes | no | no | no |

- An organisation always keeps at least one owner.
- Anyone may leave an organisation (except its last owner). Only owners see who is invited.
- Deleting an organisation needs its name typed, and deletes its timetables, revisions, runs and pupils.
- `app/test/authz.test.ts` tries every API route as owner, editor, viewer, someone of another organisation, and no one, and fails
  when a route is added without a row in it.
- A platform administrator can see that organisations exist and how much they use, and can suspend one, but can't open their timetables.

## Editing together
- Each edit is a command ("rename teacher A to B", "add this constraint") sent with the revision it was made on. The API applies it to
  the newest revision and checks the result as FET's reader would, so what is kept can always be exported and opened by FET.
  Most edits made at the same time both go through; one that no longer applies is refused with a clear message.
- The app follows each open timetable over server-sent events: new revisions, who made them, who else is looking, and job progress.
  Built in W6 (`app/src/server/live.ts`, `GET .../events`): the API checks the database once a second for each open page, since
  the worker is a separate process, and keeps who is here in memory. That is right for one API process. With more than one, who
  is here moves to the database (W7). Access is checked again every time, so someone removed stops receiving at once.
- Edits made at the same time each become their own revision (ten people, 200 edits, none lost: `app/scripts/w6-check.ts`). An
  edit to something another person removed meanwhile is refused with FET's reason.
- History: open any revision, compare two (which entities and constraints differ), restore one as a new revision.

## Publishing, downloads and printing (W6)
- An owner publishes one generation of a timetable: `/p/LINK`, a 24-character random link that needs no sign-in. Publishing
  again makes a new link and the old one stops working, and so does unpublishing. A suspended organisation's links show nothing.
- A link shows the week by teacher, students set or room, and works on a phone. It carries the names of days, hours, teachers,
  students sets, rooms and subjects, and the active activities (`publicModel` in `app/src/server/app.ts`), but no constraints,
  comments, or pupils.
- Downloads: the `.fet` of any revision, and all of a generation's files (FET's HTML, CSV and XML) as one zip.
- Printing: every week of one kind, or those chosen, as sheets of paper that they fill, always light (`docs/status/printing.md`). How is
  saved with the timetable (`src/print/settings.ts`), and the logo with the organisation; a published link prints the same way. It
  carries long names and comments only if someone saved settings that show them.

## Pupils and their classes (W4p)
FET has no record of individual pupils. Its students are years, which hold groups, which hold subgroups, each with a number of
students; a subgroup may sit in several groups of its year (`Rules::addSubgroup` in `src/engine/rules.cpp` adds an existing subgroup to
another group). FET never puts one subgroup in two places at once, and a group's or year's activity takes all of its subgroups. So a
class that mixes pupils of several forms is a group whose subgroups are the combinations of choices its pupils make. FET's own "Divide
year by categories" (`src/interface/splityearform.cpp`) makes every combination of the categories' divisions, up to
`MAX_TOTAL_SUBGROUPS` (30000), whether or not any pupil takes it; by hand, with many options, this is slow and error-prone.

The app adds what FET lacks:
- Per year, a list of pupils (a name, and an optional code), and the classes each takes. Classes are the year's groups that pupils are
  put in; a class may belong to an option block. Entered in a table, or uploaded as CSV (one row per pupil, one column per block).
- From that, the app works out the students sets: one subgroup for each distinct set of classes that at least one pupil takes, with the
  number of those pupils, placed in each of those classes' groups. Subgroups get stable names from their classes, so that constraints on
  them survive a change of one pupil's choices where they can; when a subgroup disappears its constraints go the way FET's own removal
  does (`src/edit/remove.ts`), and the app says which before saving.
- This is one edit, so a change of pupils is a revision like any other, can be compared and restored.
- Each pupil's own timetable is their subgroup's, shown and printed by name.
- Checks: every pupil in exactly one subgroup of their year; each class's group holds exactly its pupils' subgroups; the counts add up;
  a warning before going past FET's limits.
- Personal data: pupils' names are children's personal data. They stay in the app's database, scoped to the organisation; the `.fet`
  file sent to the engine and exported carries only the subgroups' names and counts. A pupil can be removed with everything about them.
  Made-up names only until W7 allows real data.

## The API
JSON under `/api/v1`: `/me`; `/orgs`, `/orgs/ORG`, `.../members`; `.../timetables` (list, create, import a `.fet`);
`.../timetables/TT?rev=N`; `POST .../edits` with `{base, edit}`; `.../revisions` and the `.fet` of any revision; `.../events`;
`.../jobs` (start, follow, stop); `.../timetable?view=teachers` (placements) and export downloads; `/schema` (the constraint table, so
the app makes every constraint's form from data); `/p/LINK` (a published timetable, no sign-in).

## The app
- Screens: sign in; choose an organisation; the timetables list with import; a timetable, with a side menu like FET's own (basics,
  days and hours, subjects, activity tags, teachers, students, rooms and buildings, activities, time constraints, space constraints);
  generate; the timetable grid by teacher, students set and room; history; members; settings.
- Data tables with search, sort, filters and editing in place. Constraint forms from `/schema`, with the original dialogs' starting
  values and limits (7b's `defaults.py` read them from the source).
- The grid: activities by day and hour, coloured by subject, conflicts and unplaced activities shown, and locking by drag and drop.
- Look: one set of design tokens (colour, type, spacing), light and dark, WCAG 2.2 AA, every action reachable by keyboard. Made for a
  desktop screen; the published views also work on a phone.
- Tests: Playwright against a real API and engine, with FET's examples and made-up data.

## Choosing teachers
- FET needs each activity's teachers before it starts. An activity may instead list several possible ones, as a line in its comments, so
  the list survives in a `.fet` file. The app chooses exactly one of them, who becomes the activity's ordinary teacher.
- The worker shares the lessons out first (`src/edit/teacherchoice.ts`), checking each teacher's and class's times, then FET places them.
  If FET fails, the lessons it got stuck on go to somebody else and it runs again, inside the same time limit (`src/engine/choosing.ts`).
- The teachers chosen are kept with the generation's result. The timetable's data changes only when somebody keeps that generation.
- Sharing out is a search that can miss. When it does, nothing is wrong in the result: FET still checks every rule.

## Security and personal data
- The failure that matters most is one organisation seeing another's data. SQLite has no row-level security, so the API is the only
  wall, and it is kept narrow: handlers never use the ORM directly, only a data layer whose every function takes an organisation that
  `authorize` returned, and adds it to every query. A lint rule refuses ORM imports outside that layer, and a test tries every route with
  every role and with a person of another organisation. Row-level security can be added if the database moves to Postgres.
- The engine runs with no network, as an unprivileged user, with a CPU, memory and time limit, on a copy of one timetable's file.
- Uploads are limited in size and parsed by the translator's XML parser, with entities and external references turned off.
- The app: a strict Content-Security-Policy, no HTML from data, no third-party scripts.
- A school's data names staff, and its students sets often name classes. Real use needs at least a privacy notice, a data processing
  agreement, hosting in the UK or EU, export and deletion of everything an organisation holds, and the audit log. Not legal advice;
  to be checked before any real school.
- The stock engine is mature, so real data no longer waits on Rattle. It waits on the security review and the user's decision (W7).

## Licence
FET is AGPL-3.0, and so is this app. The footer links to the source of the running version of the app, the translator and the engine,
as section 13 asks of a hosted program. The engine is FET, as published or with our patches (`patches/`, part of the published source), run as a separate program.

## Running it
- **First on the user's Mac, under Docker Compose:** the edge, `api` and one or two workers, with the SQLite file on a named Docker
  volume (not a folder of the Mac shared into the container, where SQLite's locking is unreliable). The worker's image holds the `fet-cl`
  binary, built as `oracle/Dockerfile` builds it but for the Mac's arm64, so the worker runs it as a child process with a time and memory
  limit; the worker needs no network, as it reaches the database through the shared volume. No cloud costs while it runs.
- Later, hosting: the same images on one small Linux machine, or on a service that starts on demand. Decided at W7.
- The Rattle binaries need x86-64-v3 Linux. On the Mac they would run under Docker's x86-64 emulation, which their machine model
  may not cover, so the shadow runs of a swapped-in part run on the build VM or the hosting machine until that is checked.
- Backups: the SQLite file copied with its backup command every night, encrypted, kept off the machine, and a tested restore.
- Logs without personal data: ids, not names or emails.

## Open options for later
- **Changing FET so it talks to a database.** Not now. The data is small and generation is a batch job, so a file in and files out costs
  little, while a fork of FET's C++ must be carried across every FET release. The translator and the seam keep this open: a patched
  engine would be one more implementation of the same operations.
- A faster engine: phase 10 of `PLAN.md`, measured against stock FET.
- Billing and self-service sign-up. Until then an administrator adds organisations.
- Translations of the app's own text; it starts in English, with FET's messages where it shows them.
