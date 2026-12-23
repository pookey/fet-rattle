# The Rattle search as an engine of the app

2026-12-23. The app can offer the port's search as a fourth engine, "Rattle search (experimental)". It is **off** unless `FET_RATTLE_ENGINE=true`; the default engine is unchanged.

**Why it is off:** Rattle's README calls it a research preview that isn't security audited, and says that it "should not be used for deployment" or "for production use cases".
Whoever runs an installation decides. The worker has no network and runs as an unprivileged user, as for the other engines.

## How it works
- `fet-cl-rattle` is FET's program with one call changed (`oracle/engine/README.md`). It reads the school, prepares it, starts `fet-rattle-search`, and writes all of FET's files. So
  progress, time limits, stopping, languages and settings for files work as before.
- The search tells how far it is as it goes, so a run that is stopped or out of time keeps its best timetable. For that `speed_search::Searching` can be run round by round;
  `generate` uses it too, so the app and all comparisons run the same code.
- It makes the search of "New search", since that is where Rattle gains time (17% less over 192 examples, `6s.md`). FET's own search is there too (`original`), but level with "Faster FET".
- `app/src/engine/available.ts` offers it only if it is turned on, its program is there, and the processor is x86-64 with AVX2. The API refuses it otherwise.
- The compiled search is in the repository (269 kB), since the image can't build Rattle's compiler: that takes four to six hours and 32 GB of memory.
  `oracle/engine/update.sh` makes it again with its proofs, and `--check` says whether it is up to date.

## Checked
| Check | Result |
|---|---|
| All 267 of FET's examples, against "New search", the same seeds, 4 s each (`oracle/engine/compare.py`) | every file the same for 195 that were solved (6 of them needed more than 4 s in one engine); 71 out of time in both; 1 refused by both |
| Planted: the comparison with another engine ("Faster FET") | says different |
| Out of time and SIGTERM | the same outcome and the same folders as "New search", nothing left running |
| In the app's image with 1 processor and 900 MB (`e2e/w4.ts`) | passes, with the timetable of "New search" for the same seeds; without the setting it isn't offered |
| FET's largest example there (15 s) | peak memory 521 MB, "New search" 526 MB |
| The other programs after the change to `run.rt` | FET's own search: 217 made-up schools and exams the same. The smarter one: 278 made-up schools the same |
| Proofs | the whole build passes. `plant_bugs.py` refuses all 8 bugs in `run.rt`, 3 of them new (`# rattle-engine`) |

For the image test the two C++ engines were copied in from earlier builds with the same patches, because their stages take long and didn't change.

## What isn't proved
The proofs say that the search never panics or reads outside its tables. They don't say that its timetables are right: that rests on the comparisons. The small program around it,
which prints the lines, and the change to FET's program have no such proof.

## To know
- When a run ends early, FET's list of difficult activities and the "current" timetable can be up to a second old. The best timetable is always the last one.
- Not timed again on a quiet machine. The 17% is of the search alone, before this change. A whole run also prepares and writes files, which take the same time as before: on 6 examples in
  the cloud container it took 13% less than "New search", and was faster on 5.
