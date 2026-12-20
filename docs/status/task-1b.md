# Task 1b: golden results, comparison tool, fet-rng
Paths: `oracle/`, `crates/fet-rng`, `docs/status/1b.md`. Don't edit `crates/Cargo.toml` (task 1a owns it); build with `--manifest-path`.

1. `docker image inspect fet-oracle:7.14.0` may not exist yet: the build is running in the hc terminal `oracle-build`. Use `hc wait oracle-build`. If it failed, report why.
2. `oracle/run.sh`: run the original over the example files with fixed seeds, 2 CPUs per container and at most 2 containers at once, with a time limit per file (start at 60 s).
   Work in `oracle/work`. Record in `oracle/golden/manifest.json`, for each file: outcome (solved, impossible, timed out, rejected, with messages), seeds, seconds, and SHA-256 of
   each deterministic output. Keep full activities XML and conflicts text, compressed, for about 40 varied solved cases that cover as many constraint types as possible; list the types with no coverage.
3. Does the same seed give the same result? The original never fixes Qt's hash seed. Run at least 30 solved cases three times, with and without `QT_HASH_SEED=0`.
   Report any that differ and find the cause in the source. This decides how strictly the port can be compared, so be rigorous. A timed-out run is not comparable; say so.
4. `oracle/compare.py` (standard library): compare a port's output folder with golden results and give a readable difference and exit code. Strip dates and other run-specific text; list what is stripped.
5. `crates/fet-rng`: port MRG32k3a and every way the original draws from it (`timetable_defs`), with tests against values printed by a small C++ program built from the original's own source in a container.
6. Write hand-made minimal `.fet` files in `oracle/cases` for constraint types with no coverage, if time allows; start with those an English secondary school would use.
