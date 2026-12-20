# Working on this project
Read `PLAN.md` first. This is a port of FET 7.14.0 (C++/Qt) to Rattle.

## Where things are
- `upstream/fet-7.14.0` original source (read-only). `upstream/rattle` Rattle's source and docs (read-only).
- `crates/` the port. `oracle/` the original program and recorded results. `docs/status/` one status file per work item.
- Rust for local work: `export RUSTUP_HOME=$PWD/.toolchain/rustup CARGO_HOME=$PWD/.toolchain/cargo PATH=$PWD/.toolchain/cargo/bin:$PATH` from this folder.
- Original program: `docker run --rm --network none --cpus 2 -v DIR:/w fet-oracle:7.14.0 --inputfile=/w/x.fet --outputdir=/w/out ...`

## Code must compile under both rustc and Rattle's Rust dialect
Read `upstream/rattle/rattle/tests/dialect/README.md` and "What is missing" in `upstream/rattle/rattle/docs/GUIDE.md`.
- `.rs` files, `std` only. No third-party crates, proc macros, build scripts, `include_bytes!`, `static mut`, `union`, `asm!`,
  `std::process::Command`, or `catch_unwind` (a panic aborts). Before using a less common `std` method, check it exists in
  `upstream/rattle/rattle/library`.
- No `unsafe`. Prefer plain loops, concrete types and indices to deep iterator or trait tricks.
- No global mutable state. The original's globals become fields of a struct passed by reference.
- Bad input returns an error, never a panic.

## Faithfulness
- Behaviour comes from the original source, not from memory or guesses. Cite the original file and function in a short comment
  where the logic isn't obvious. Same order of random-number calls, same tie-breaking, same list order.
- If the original looks wrong, copy its behaviour and record it in your status file.
- Anything not ported returns a clear "not supported yet" error. Never skip it silently, and never weaken a test to pass.
- The port is AGPL-3.0: each crate says it is derived from FET by Liviu Lalescu, Volker Dirr and contributors.

## Agents
- Edit only the paths you were given. Don't start other agents. Don't use git, AWS, or anything outside this folder and your scratch space.
- At most 4 parallel jobs: the machine is shared.
- Finish by writing `docs/status/<name>.md`: what works, test commands with real results, what is missing, what the next agent needs.
  Then send a summary of ten lines or fewer with `hc send`. Report failures plainly.

## Git
Local repository, no remote. The lead commits after each phase, once its acceptance check passes. Other agents don't use git.
