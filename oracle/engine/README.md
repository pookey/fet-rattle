# The Rattle search as an engine of the app

`fet-cl-rattle` is FET's own command-line program with one call changed: where it would search, it starts `fet-rattle-search`, the port in Rattle. FET's
program still reads the school, prepares it, and writes all files, so the app can use it like the other engines (`app/README.md`, "Engines").

| File | What it is |
|---|---|
| `patch.py`, `rattle.inc` | The change to FET's `src/cl/fetcl.cpp`. `oracle/trial/trial.inc` writes what the search is given, as in all comparisons of the port |
| `fet-rattle-search.xz`, `SHA256SUMS` | The search, compiled for x86-64 with AVX2 from `rattle/speed_search/engine`, with its proofs. It is here because Rattle's compiler takes four to six hours to build |
| `update.sh` | Makes that program again after a change to the crates, or with `--check` says whether it is up to date |
| `compare.py` | Runs this engine and the C++ one on the same schools and compares every file that they write |

`rattle/speed_search/engine/src/main.rt` describes the lines that the search writes while it goes. FET's program stops it when the time is over or on a SIGTERM, and
keeps the best timetable so far. The search never outlives it.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
