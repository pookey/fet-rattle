# FET in Rattle: plan

Goal: port FET 7.14.1 (timetabling, C++/Qt) to Rattle with full feature parity, replacing the Qt
desktop screens with a web interface that a secondary school can use to design its timetables.
First use is a local prototype with made-up data. No real staff or pupil data goes in this repository.

**Changed on 2026-12-21: the web app comes first.** The user's primary goal is a hosted, multi-tenant web app that feels modern and
usable: organisations with members and roles, several people editing one timetable, generation as a background job, published
read-only timetables. It is built on stock FET's command-line engine, run as a black box, with the app's own data model in SQLite (through an ORM, so it can move to Postgres) and
a translation layer between the two. Importing FET's example files comes first, so the app can be tried at once.
The port goes on as a second track, and its parts are swapped in behind the same seam once each matches the original.
Design: `docs/design/webapp.md`. Phases: W0 to W7, then the port's phases, then optimisation (phase 10).

## What Rattle is for here
A timetable that looks right but double-books a teacher is the failure that matters. Rattle lets us prove that can't be returned.
The generator is a heuristic search, so we don't prove that it finds a timetable. We prove that whatever it returns is valid:

    generator (fast search, proved safe)  ->  certify (proved checker)  ->  timetable that meets its specification

`certify` is a small total function whose contract says: if it accepts, the timetable satisfies every hard constraint in the input.
The specification of each constraint is a short AnTT definition that a person can read without reading the code.

| Level | Claim | Applies to |
|---|---|---|
| 1 | Builds verified: no undefined behaviour, overflow or bad index. `#[never_panics]` | All our code |
| 2 | `#[total]`: also always finishes | All code that does no IO and no open-ended search: parsing, checking, export |
| 3 | Functional contract: the result is right | Random numbers, `certify` and every hard constraint, soft-conflict totals, `.fet` write-then-read, request parsing and file-path safety in the web server |

Limits to be honest about: the specification itself needs human review, the front end and proof checker are trusted and have known bugs,
a proved program can still run out of memory or stack, and none of this makes Rattle suitable for production yet.

## Decisions
| Decision | Reason |
|---|---|
| Plain Rattle (`.rt`) with contracts and AnTT proofs | The purpose of the language, and what the user asked for |
| Not allowed: `.rs` files, the Rust dialect, unproved modules, added axioms | Each gives up guarantees. `tools/check_shortcuts.sh` rejects them |
| One exception: test-only targets named `*_unproved` | Rattle's own advice for timing and testing a design before proving it. Never shipped |
| Constraints are data: one schema table | 357 C++ classes have 186 XML shapes. The table drives XML, descriptions and web forms |
| Compare with the original | Proofs show a timetable is valid. Only comparison shows that we behave like FET |
| Refuse data that couldn't be saved and opened again | FET can save files that it then won't open. This is a deliberate difference: see `docs/design/model.md`, Writing |
| Reject what isn't supported yet, with a clear error | Silently ignoring a constraint would give a wrong timetable |
| Licence AGPL-3.0 | The port is a derivative of FET. Hosted users must be offered the source |
| Not for production | Rattle is an unaudited, unmaintained research preview with known holes |
| Web app first, on stock `fet-cl` as a black box (the user, 2026-12-21) | The aim is a usable app soon. The port isn't needed for that, and stock FET is mature |
| The web app in TypeScript in `app/`: interface, API, worker and translator, outside the proofs (the user, 2026-12-21) | A modern interface needs script, and one language for the app and its server shares the types. The rule "plain Rattle only" stays for `rattle/` |
| The app's own data model in SQLite through an ORM (Drizzle), with a translator to and from `.fet` (the user, 2026-12-21) | Several users, history and roles need a database. SQLite costs nothing while idle and runs on the Mac; the ORM keeps a move to Postgres open. `.fet` stays the format of import, export and the engine |
| Runs first on the user's Mac under Docker, `fet-cl` inside the worker's image (the user, 2026-12-21) | A small trial: no always-on cloud costs |
| Don't change FET to talk to a database, for now (open option) | The data is small and generating is a batch job, so a file in and out costs little; a fork of FET must follow every release |
| Rattle parts replace stock FET's one operation at a time, after shadow runs agree | `certify` first, since stock FET has none; then read, export, generate |
| Real school data only after an outside security test and the user's decision | Real use means staff names, so personal-data law applies |

## Crates (`rattle/NAME`, each with `src/`, `specs/`, `proofs/`, `BUILD.bazel`)
| Crate | Contents | Original |
|---|---|---|
| `rng` | MRG32k3a | timetable_defs.cpp |
| `model` | Entities, constraint schema, rules and edits | rules, activity, teacher, studentsset, ... |
| `valid` | Specification of a valid timetable, and `certify` | solution.cpp, `fitness` in the constraints |
| `xml` | Read and write `.fet` | rules.cpp read/write |
| `precompute` | Checks and lookup tables before generation | generate_pre.cpp |
| `generate` | The recursive swapping search | generate.cpp |
| `export` | HTML, XML, CSV, statistics | timetableexport.cpp, statisticsexport.cpp |
| `cli` | Command line, same options as the original | src/cl |
| `web` | HTTP server, JSON API, static pages | src/interface |


## Phases
| # | Work | Done when | Agent |
|---|---|---|---|
| 0 | Compiler, proof machine, reference build, plan | A sample program proves on the VM | lead |
| 1a | Extract constraint schema as JSON, design notes for the model | Schema covers every constraint type, or lists the gaps | Opus, high |
| 1b | Golden results and comparison tool | Recorded results; repeat runs studied | Sonnet, medium |
| 2 | **Proof pilot**: `rng` at level 3, then one thin slice of `valid` (no teacher, student or room clash, and not-available times) | Both build verified, planted bugs are refused, and cost per proved function is measured. **Gate** | Opus, xhigh |
| 3 | `model`, `xml` | Every example file read and rewritten like the original. Levels 1 and 2 | Opus, high |
| 4 | `valid`: every hard constraint, school-relevant ones first | Level 3 for each. Accepts every golden timetable, refuses damaged ones | Opus, high, several |
| 5a | **Generator trial**: the recursion with the basic constraints and one hard one | Level 1 cost, speed against the original, and sameness of results are measured. **Gate** | Opus, xhigh |
| 5 | `precompute`, `generate` | Golden cases match the original, and every result is certified | Opus, xhigh |
| 6 | `export`, `cli` | Same output files | Sonnet, medium |
| 7 | `web`, the single-user prototype (the hosted app is W0 to W7) | One of FET's examples opened, edited, generated and viewed in a browser | Opus, high |
| 8 | Remaining desktop features: CSV import, statistics, activity planning, advanced locking, print, translations | Checklist in `docs/parity.md` is complete | Sonnet, medium, several |
| 9 | Independent review of the specifications, then the postponed proofs: XML writer then reader, whole `.fet` write then read | No open serious findings | Opus, high |
| 10 | **Optimisation**, measured against the original (below) | Each change shows a gain on the benchmark with its confidence interval, and phase 5's comparison and `certify` still pass | Opus, xhigh |

**The gate of phase 2 has passed** (`docs/status/2.md`). `rng` and the slice of `valid` are proved, and a clean rebuild agrees. 81 bugs planted by the agent
and 6 by the lead are refused. Estimate for the rest of `valid`: 20 to 40 agent hours, within a factor of 3.

The pilot says little about `generate.cpp`. It has 40,137 lines (about 25,500 without blanks, comments and lone braces), and one function, `randomSwap`, has 29,907 of
them. So phase 5 starts with a trial, 5a, and its size is decided on the result.

On 2026-12-21 the user decided to take `rattle/valid/specs/Lib.antt` as correct without reviewing it, so phase 4 can build on it. The proofs are only as good as that file, and the independent review of phase 9 still covers it. `Valid` allows activities
without a place, so a finished timetable needs a second claim, `Complete`.

## Optimisation (phase 10)
Starts once phase 5 is done and the port's results match the original's. Until then, speed is measured but not worked on.

- **Baseline first.** `oracle/bench/` runs the original (the `fet-oracle` image) and the port on the same machine, one at a time
  (`infra/vm.sh --alone`), each limited to the same cores, on the same inputs and seeds. Its first result is recorded before any change.
- **Inputs:** the golden cases that both place, plus made-up schools of three sizes (small, a typical secondary school, a large one),
  kept in `oracle/bench/cases/`.
- **Measures:** time to the first valid timetable, CPU time, peak memory, share of runs that place every activity within the time limit,
  and the number of `randomSwap` calls. Each over 30 seeds, given as the median with a 95% confidence interval; one run proves nothing,
  because the search's time varies a lot from seed to seed.
- **Two kinds of change, kept apart:**
  - *Faithful*: compiler settings (`o3`), data layout, fewer copies, checked accesses that a proof makes unnecessary. The results must
    stay the same as the original's, call for call, so phase 5's comparison still passes.
  - *Different search*: better ordering, smarter swaps, threads over several seeds. Results then differ from the original, so they are
    judged on the measures above over many seeds, every result still goes through `certify`, and the original's search stays the default
    until the user picks otherwise. Each is listed as a deliberate difference.
- **Report:** `docs/status/10.md` and a table in `oracle/bench/RESULTS.md` with the date, commit, machine, and port against original for
  each case.

## Phases of the web app (design: `docs/design/webapp.md`)
These come first. They need only stock FET and what is in this repository; the port's phases go on beside them.

| # | Work | Done when | Agent |
|---|---|---|---|
| W0 | **Skeleton**: `app/` with the interface, API, worker and SQLite under Docker Compose on the Mac; a sign-in for development; the worker runs stock `fet-cl` on a file and keeps its results. Check `fet-cl`'s command line, exit codes and files for each case the worker meets | One example generates through the worker in a browser session, and its result files are stored | Opus, high |
| W1 | **Import and the translator**: `.fet` into the data model and back, from `tools/schema/`, and FET's results back into placements | The three checks of `webapp.md` on every example and golden case: import then export gives FET's own bytes; re-solving the export gives the same timetable as the original file; results come back exactly | Opus, high |
| W2 | **The app, to look at**: design system, import screen, timetables list, every part of the data browsable, the timetable grid for a file with a timetable | Playwright: one example of each mode imported and every screen opened; accessibility checks pass | Sonnet, high |
| W3 | **Editing**: every editor, constraint forms from `/schema` with the dialogs' starting values, revisions, history, compare, restore | `drive.py`'s edits made through the app give the same exported file as `model_cli` for the same edits | Sonnet, high, two |
| W4 | **Generating**: jobs, progress, stop, limits, best-so-far on a timeout, conflicts shown | The golden cases run through the app give the original's recorded results | Opus, high |
| W4p | **Pupils and their classes** (the user asked, 2026-12-21): enter pupils by year and the classes each takes, or upload them as CSV; the app works out the groups and subgroups FET needs, one subgroup for each combination that some pupil actually takes, and each pupil's own timetable. Pupils' names stay in the app and never go into the `.fet` file | For made-up years of up to 300 pupils with option blocks: every pupil is in exactly one subgroup, every class's group holds exactly its pupils' subgroups with the right counts, FET reads the export, and a generated timetable never puts a pupil in two places at once | Opus, high |
| W5 | **Organisations and people**: OpenID Connect sign-in, roles, invitations, the data layer that scopes every query to its organisation | Every route tried with every role, and by a person of another organisation, is refused where the table says | Opus, xhigh |
| W6 | **Together and published**: editing at the same time, live updates, who is here, export downloads, published links, printing | Ten simulated people editing one timetable lose no edit and every revision exports and opens in FET; a published link shows only its timetable | Opus, high |
| W7 | **Hosting**: staging and production, backups and a tested restore, monitoring, the source offer, privacy documents, an outside security test | No open serious findings. Real data only after that and the user's decision | Opus, high, and people |

### Swapping in the port
Each Rattle part replaces one engine operation of `webapp.md`'s seam, after shadow runs (both run, stock FET's result is used, differences
logged) agree on the golden cases and on the app's recorded jobs. A setting per operation chooses which runs.

| Operation | Rattle part | When |
|---|---|---|
| Certify every generated timetable (new: stock FET has none) | `valid::certify` | After phase 4 |
| Read and check a `.fet` file | `model_cli` | Any time after W1; ready now |
| Export HTML, CSV, XML | `export_cli` | Any time after W4; ready now |
| Generate | `generate` | After phase 5 |

## Where things stand (2026-12-21)
- Done and checked by the lead: phases 0 to 3, 5a, 5b, 6 (export: all 58 kinds of file match the original), 7a.
- 5c, the generator: six constraint families (`docs/status/5c.md`), taken up again on 2026-12-22 with activities that start together or must not
  overlap (`docs/status/5d.md`) and activities with a fixed time (`docs/status/5e.md`). Since then on the faster core of
  `docs/status/rattle-speed.md`, with rooms and FET 7.14.1's new check (`docs/status/5f.md`), then teachers' max gaps per day, max hours continuously
  and consecutive activities (`docs/status/5g.md`), then the end of the students' day, gaps between activities and times for parts of split activities
  (`docs/status/5h.md`), then 21 types of relations between activities (`docs/status/5i.md`), 22 types of limits per day and week
  (`docs/status/5j.md`), 61 about activity tags and chosen time slots (`docs/status/5k.md`), and the rest of the official mode with virtual rooms
  (`docs/status/5m.md`), and the modes for block planning and for terms (`docs/status/5n.md`): it handles all of FET's examples in these three modes
  as the original does. The other 136 are in the mode Mornings-Afternoons (`docs/status/5o.md` to `5t.md`), so it now handles all 357 types and every mode, and all 267
  of FET's examples as the original does. Its speed (`docs/status/6s.md`): 2.4 times less time than stock FET, level with the app's engine, and 17% less with the smarter search.
  The smarter search now goes the same way as the app's engine on all of FET's examples too (`docs/status/6t.md`), and the app can offer it as an engine, off by default (`docs/status/rattle-engine.md`).
- Paused: 7b, the prototype's second slice, which has no
  verdict builds or planted bugs yet and was not rebuilt by the lead (`docs/status/7b.md`, "Not done").
- W0 and W1 done (`docs/status/W0-W1.md`): the app runs under Docker Compose, imports FET's examples, generates through the worker, and
  shows the timetable; the translator passes the three checks of `webapp.md`.
- W2 done (`docs/status/W2.md`): every screen opened for an example of each mode, light and dark, 130 accessibility checks pass.
- Not started: phase 4 beyond the pilot's slice of `valid`, phases 8 to 10, and the rest of W7 (parked).
- W3 done (`docs/status/W3.md`): edits checked against FET on all 267 examples, editing screens, history and restore; what is not
  yet editable is listed there.
- Added 2026-12-21 at the user's request: W4p, pupils and their classes, after W4 and before W5 (`webapp.md`, "Pupils and their classes").
- W4 done (`docs/status/W4.md`): limits, seeds, best-so-far, FET's reasons shown, keep a timetable; all 324 golden cases through the
  app's API give the original's results.
- W4p done (`docs/status/W4p.md`): pupils and their classes, CSV upload, subgroups worked out, each pupil's timetable.
- W5 done (`docs/status/W5.md`): sign-in with OpenID Connect and email codes, invitations, roles, organisation settings, the
  administrator's page; every route tried with every role.
- W6 done (`docs/status/W6.md`): live updates and who is here, ten people editing at once with no edit lost, every revision
  read back by FET, a generation's files as one zip, published links, printing.
- W7a done (`docs/status/W7a.md`): backups with a tested restore, an organisation's download, new empty timetables, and changing
  the number of days and hours as FET does (2,103 of 2,103 changes to the examples give FET's file).
- 2026-12-22, the user's decision: no hosting for now. The app stays on Docker Compose on the user's own machine, and the rest of
  W7 is parked.
- W3b done (`docs/status/W3b.md`): split activities, virtual rooms, sets of times, and days and hours in the mornings-afternoons
  mode, each checked against FET.
- U1 done (`docs/status/U1.md`): first ease-of-use pass (getting started, clearer empty pages, the lessons of split activities,
  the constraint picker).
- U2 done (`docs/status/U2.md`): drag a lesson to move and lock it, FET's lock and unlock all, copying a timetable.
- U3 (`docs/status/U3.md`): public pages (`web/src/pages/public.tsx`) and the Features page.
- Impossible timetables explained (`docs/status/impossible.md`): a constraint solver beside FET names the rules and lessons that clash.
- U4 (`docs/status/U4.md`): Statistics, as FET's.
- U5 (`docs/status/U5.md`): lock or unlock many lessons at once (all, by day, by activity tag), as FET's Advanced lock/unlock.
- U6 (`docs/status/U6.md`): divide a year into groups and subgroups by categories, as FET's Divide year dialog.
- U7 (`docs/status/U7.md`): spread split lessons over the week and remove redundant min days constraints, as FET's two tools.
- U8 (`docs/status/U8.md`): generation order page, FET's group activities in the initial order.
- U9 (`docs/status/U9.md`): lock or unlock the last lessons of the students' days, FET's advanced lock.
- U10 (`docs/status/U10.md`): download FET's CSV files for spreadsheets (data and timetable).
- U11 (`docs/status/U11.md`): import FET's CSV files (all seven of File > Import), with FET's warnings before anything changes.
- U12 (`docs/status/U12.md`): FET's advanced filter for locking and unlocking, with the three activity descriptions it searches.
- U13 (`docs/status/U13.md`): FET's activity planning: the table of students sets by subjects and the teachers' table, with its actions.
- U14 (`docs/status/U14.md`): FET's generate multiple: several timetables one after another, listed from the best.
- U15 (`docs/status/U15.md`): FET's settings for its HTML timetables and other files, passed to fet-cl.
- U16 (`docs/status/U16.md`): FET's questions when adding a split activity (second min days constraint, min half days).
- U17 (`docs/status/U17.md`): FET's files in its 38 languages (fet-cl --language, its translations built with lrelease); results read back in any of them.
- U18 (`docs/status/U18.md`): compare two generated timetables (src/edit/movedlessons.ts), from FET's forum.
- U19 (`docs/status/U19.md`): one constraint for several teachers or students sets (edit addConstraintForEach), from FET's forum.
- U20 (`docs/status/U20.md`): teachers' unavailable times marked "can't" or "would rather not" with reasons (src/edit/unavailable.ts), from FET's forum.
- Term dates (`docs/status/term-dates.md`): terms, holidays and lesson times, and any week shown by date (src/calendar/calendar.ts), from FET's forum.
- Printed pages (`docs/status/printing.md`): full sheets with the school's name, logo and notes (web/src/components/PrintedWeeks.tsx), from FET's forum.
- Meeting finder (`docs/status/meeting-finder.md`): when chosen teachers are all free (src/edit/meeting.ts), from FET's forum.
- Choosing teachers (`docs/status/teacher-choice.md`): lessons with several possible teachers, shared out before FET places them (src/edit/teacherchoice.ts, src/engine/choosing.ts), from FET's forum.
- Find a rule (`docs/status/find-rule.md`): a need in everyday words gives the right constraint, filled in (src/needs), and a form for couples who can't share a shift (src/edit/shifts.ts), from FET's forum.
- Next: more ease of use (`U1.md`, "Next ideas"), and anything else that still says "not supported yet". W7 (hosting) is parked. The port's work (7b's verdicts, 5c, phase 4) can go on
  beside it, at a slower pace; `certify` is the first part the app will use.

## Out of scope for now
Setting up any particular school's timetable. That is a later stage with its own agent. Until then the work is the port itself, tested with FET's examples and made-up cases.
Billing and self-service sign-up for organisations: an administrator adds them until it matters.

## Build VM
`infra/builder.sh` creates, starts, stops and destroys one AWS VM (m7a.4xlarge, eu-west-1). Keep it stopped or
destroyed when idle. Once the compiler is built it is also where proofs run
(`infra/vm.sh`), since they need x86-64 Linux. It stops itself after 30 idle minutes, or 12 hours after starting.
