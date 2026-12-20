# FET in Rattle: plan

Goal: port FET 7.14.0 (timetabling, C++/Qt) to Rattle with full feature parity, replacing the Qt
desktop screens with a web interface that a secondary school can use to design its timetables.
First use is a local prototype with made-up data. No real staff or pupil data goes in this repository.

## Decisions
| Decision | Reason |
|---|---|
| Write `.rs` files in Rattle's Rust dialect | They compile with both `rustc` (fast, on this Mac) and Rattle (x86-64 Linux only) |
| No third-party crates | Rattle has no package manager, proc macros or build scripts |
| Constraints are data: one schema table | 357 C++ classes have 186 XML shapes. The table drives XML, descriptions and web forms |
| Exact comparison with the original | Same input and same six seeds should give the same timetable as the original `fet-cl` |
| Reject what isn't supported yet, with a clear error | Silently ignoring a constraint would give a wrong timetable |
| Licence AGPL-3.0 | The port is a derivative of FET. Keep its authors' credits. Hosted users must be offered the source |
| Not for production | Rattle is an unaudited, unmaintained research preview with known holes |

## Crates (`crates/`)
| Crate | Contents | Original |
|---|---|---|
| `fet-model` | Entities, constraint schema table, rules and their edits | rules, activity, teacher, studentsset, ... |
| `fet-xml` | Read and write `.fet` | rules.cpp read/write |
| `fet-rng` | MRG32k3a | timetable_defs.cpp |
| `fet-precompute` | Checks and lookup tables before generation | generate_pre.cpp |
| `fet-generate` | The recursive swapping generator | generate.cpp |
| `fet-fitness` | Soft conflicts and their text | solution.cpp, `fitness` in the constraints |
| `fet-export` | HTML, XML, CSV, statistics | timetableexport.cpp, statisticsexport.cpp |
| `fet-cl` | Command line, same options as the original | src/cl |
| `fet-web` | HTTP server, JSON API, static pages | src/interface |

## Phases
| # | Work | Done when | Agent |
|---|---|---|---|
| 0 | Compiler, reference build, plan | `rattle` compiler saved locally; `fet-cl` image runs | lead |
| 1a | `fet-model`, `fet-xml` | Every example file read and rewritten the same as the original writes it | Opus, high |
| 1b | Golden results, comparison tool, `fet-rng` | Recorded results for the examples; repeat runs agree | Sonnet, medium |
| 2 | Compile phase 1 with Rattle and run its tests | Same tests pass under Rattle. **Gate: fix conventions before more code is written** | Opus, high |
| 3 | `fet-precompute` | Same accept/reject result and same initial order as the original | Opus, high |
| 4 | `fet-generate` | Same timetable as the original for every golden case | Opus, xhigh |
| 5 | `fet-fitness` (can run beside 4) | Same conflicts text and totals | Sonnet, high |
| 6 | `fet-export`, `fet-cl` (beside 4) | Same output files | Sonnet, medium |
| 7 | `fet-web`: API, then data entry, generate, view, lock | A made-up secondary school built, generated and viewed in a browser | Opus, high (UI); Sonnet, medium (API) |
| 8 | Remaining desktop features: CSV import, statistics, activity planning, advanced locking, group activities in initial order, print, translations | Checklist in `docs/parity.md` is complete | Sonnet, medium, several |
| 9 | Review, speed under Rattle, proofs for key functions | Independent review has no open serious findings | Opus, high |

Phases 5, 6 and 7 can overlap phase 4. Nothing after phase 2 starts until the Rattle gate has passed,
because finding late that the code doesn't compile under Rattle would mean rewriting it.

## Open questions for the school
To confirm before any real use: bell times, periods a day,
one- or two-week timetable, sixth-form blocks, split lunches, shared or part-time staff, rooms.

## Build VM
`infra/builder.sh` creates, starts, stops and destroys one AWS VM (m7a.4xlarge, eu-west-1). Keep it stopped or
destroyed when idle. It stops itself 45 minutes after the compiler build ends, or after 10 hours.
