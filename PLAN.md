# FET in Rattle: plan

Goal: port FET 7.14.0 (timetabling, C++/Qt) to Rattle with full feature parity, replacing the Qt
desktop screens with a web interface that a secondary school can use to design its timetables.
First use is a local prototype with made-up data. No real staff or pupil data goes in this repository.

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
| 5 | `precompute`, `generate` | Golden cases match the original, and every result is certified | Opus, xhigh |
| 6 | `export`, `cli` | Same output files | Sonnet, medium |
| 7 | `web` | A made-up secondary school built, generated and viewed in a browser | Opus, high |
| 8 | Remaining desktop features: CSV import, statistics, activity planning, advanced locking, print, translations | Checklist in `docs/parity.md` is complete | Sonnet, medium, several |
| 9 | Independent review of the specifications, then speed (`o3`) | No open serious findings | Opus, high |

Nothing after phase 2 starts until its gate has passed. It tells us what proofs cost, so it decides how much of the original's
25,000-line generator can reach level 1 in a reasonable time, and what to tell the user if the answer is "not all of it".

## Open questions for the school
To confirm before any real use: bell times, periods a day,
one- or two-week timetable, sixth-form blocks, split lunches, shared or part-time staff, rooms.

## Build VM
`infra/builder.sh` creates, starts, stops and destroys one AWS VM (m7a.4xlarge, eu-west-1). Keep it stopped or
destroyed when idle. Once the compiler is built it is also where proofs run
(`infra/vm.sh`), since they need x86-64 Linux. It stops itself after 30 idle minutes, or 12 hours after starting.
