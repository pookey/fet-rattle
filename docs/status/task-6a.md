# Task 6a: export
Paths: `rattle/export*` (new crates), `oracle/export` (scripts), `docs/status/6a.md`. VM name: `model`.
Port what FET writes once a timetable exists: the HTML timetables (all levels of detail and all views), the XML and CSV exports, the `.fet` file with the timetable, the soft conflicts, and the seed files.
Source: `src/engine/timetableexport.cpp`, `export.cpp`, and the places in `fetcl.cpp` that call them; settings that change the output come from the command line, as in the original.
1. Input: `CheckedRules` and placed activities as FET's `activities.xml` gives them (read that file too). Generating isn't needed: the golden cases (`oracle/golden/cases`) and runs of `fet-oracle:7.14.0` on the Mac
   give a placed timetable and every output file to compare with, byte for byte. Use activities that the original marked as locked, so it only writes and doesn't search.
2. Compare all output files of the original, for the 267 examples where a timetable exists or can be locked, and for some of the random files. List every difference; fix it or record why.
3. A command `rattle/export_cli` (or similar): rules, placements and settings in, the same files out.
Level 1 and 2 for all of it. Level 3 where it is cheap, such as escaping in HTML and CSV. Plant bugs for each contract. Crates of about a thousand lines.
Write a status note after each kind of output; a usage limit can stop you at any time. Stop and report after about eight hours of work.
