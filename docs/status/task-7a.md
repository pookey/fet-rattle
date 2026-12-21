# Task 7a: web interface, first slice
Paths: `rattle/web*` (new crates), `web/` (HTML, CSS and script that the server sends), `docs/design/web.md`, `docs/status/7a.md`. VM name: `model`.
Rattle's std has `net` (see `upstream/rattle/rattle/tests/library/net`). Read that before designing.
1. `docs/design/web.md` first, short: how the server, the pages and the files fit together, what is proved, and what isn't. Keep it to plain HTTP on one machine, with no log-in yet (a prototype with made-up data).
   Forms come from the constraint table (`model_schema`), as `PLAN.md` says, and not by hand for each of the 357 types.
2. A server in plain Rattle (`#![never_panics]`): open a `.fet` file, list and edit teachers, subjects, students, activities and constraints, save it, and show the HTML timetables of `export`.
   An edit goes through `CheckedRules`, so nothing that can't be saved is ever kept, and refusals show the reader's message.
   Parsing HTTP and forms is input from outside: level 1 and 2, and level 3 where it is cheap (decoding of forms and percent signs).
3. No generating yet: show "not supported yet" where its button will be. Phase 5 adds it.
4. Tests: a script that drives the server with HTTP requests on the VM, opens some of the 267 examples, makes edits, saves, and compares the saved file with what `model_cli` writes for the same edits.
Same rules as the other tasks. Plant bugs for each contract. The page must work in a current browser without anything installed. Stop and report after about eight hours of work.
