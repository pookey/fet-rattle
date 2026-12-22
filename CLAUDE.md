# Working on this project
Read `PLAN.md` first. This is a port of FET 7.14.1 (C++/Qt) to Rattle, written to use Rattle's contracts and proofs.

## Where things are
- `rattle/` the port, a Bazel module. `app/` the web app in TypeScript: interface, API, worker and translator (`docs/design/webapp.md`). `oracle/` the original program and recorded results. `docs/status/` one status file per work item.
- `upstream/fet-7.14.1` original source (read-only). `upstream/rattle` Rattle's source and docs (read-only).
- Original program: `docker run --rm --network none --cpus 2 -v DIR:/w fet-oracle:7.14.1 --inputfile=/w/x.fet --outputdir=/w/out ...`

## Rattle
Before writing any, read `upstream/rattle/skills/rattle/SKILL.md`, `upstream/rattle/skills/antt/SKILL.md` and `upstream/rattle/rattle/docs/GUIDE.md`;
before a crate over a few hundred lines, `upstream/rattle/skills/rattle/references/large.md`.
- Proofs run only on the VM: `infra/vm.sh YOUR-NAME 'cd rattle && bazel run //rng:rng.dev'`, and `bazel build` for the verdict.
  Edit here; each call copies the files over. The VM costs about $1 an hour and stops when idle, so have the next edit ready.
  Agents share the VM. Measure speed only with `infra/vm.sh --alone NAME '..'`, which waits for the others and holds them back, so keep it short.
- Plain Rattle only: `.rt` files. No `.rs`, no `#![dialect(..)]`, no `proved = False` or `unproved` except a test target named `*_unproved`, no `axioms`,
  no `unsafe` without the lead's agreement. `tools/check_shortcuts.sh` must pass.
- The one exception: `app/` is TypeScript, outside the proofs. It runs stock FET as its engine until a Rattle part has been swapped in (`PLAN.md`).
- `#![total]` or `#![never_panics]` at the top of each library crate. Bad input returns an error.
- Specifications go in `specs/`, short and readable, since people review those and not proofs. Say in a comment what each leaves out.
- Never make a build pass by weakening a contract or adding a `requires` that callers can't meet. If a goal can't be proved, say which and why.
- For each contract, plant a bug in the body and see the build refuse it. Record that in your status file.
- Keep searches and heuristics out of proofs: check their result with a small proved function.
- Crates of about a thousand lines or fewer, small functions, `for` loops instead of iterator chains.

## Faithfulness
- Behaviour comes from the original source, not from memory or guesses. Cite the original file and function where the logic isn't obvious.
  Same order of random-number calls, same tie-breaking, same list order.
- If the original looks wrong, copy its behaviour and record it in your status file.
- Anything not ported returns a clear "not supported yet" error. Never skip it silently, and never weaken a test to pass.
- The port is AGPL-3.0: each crate says it is derived from FET by Liviu Lalescu, Volker Dirr and contributors.

## Agents
- Edit only the paths you were given. Don't start other agents. Don't use git, AWS (except through `infra/vm.sh`), or anything outside this folder and your scratch space.
- At most 4 parallel jobs on this Mac.
- Finish by writing `docs/status/<name>.md`: what works, commands with real results, which claims are proved, what is missing, what the next agent needs.
  Then send a summary of ten lines or fewer with `hc send`. Report failures plainly.

## Git
The repository is public. Never write the name of a school, person or place that uses this, or account names, addresses or absolute home paths,
in any file, file name or message. Example data is made up. The lead commits after each phase, once its acceptance check passes. Other agents don't use git.
