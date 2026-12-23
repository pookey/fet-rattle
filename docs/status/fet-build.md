# Faster builds of stock fet-cl

Measurements: `oracle/bench/RESULTS.md`. The speed patches are separate work: `docs/status/fet-speed.md`. Patches that change the search: `docs/status/fet-search.md`.

## What works
- `oracle/bench/bench.sh build VARIANT...`, `run time`, `run check`: build, time and check any `fet-cl` against stock (`bench.py --help`).
- The app's image runs `patched-clang-pgo-lto`: FET with the speed patches, built with Clang, link-time optimisation and a profile of eight
  example schools. 2.42 times as fast as stock (`oracle/bench/RESULTS.md`; 2.04 on an Apple M4 with speed patches 0001 to 0005 only). `readwrite`, the reference for tests, is still stock.
- The switch back: choose "Original FET" when generating (`app/README.md`, "Engines"). `build.sh clang-pgo-lto` still builds the unmodified source this way, 1.27 times as fast.
  The app's footer says that FET is modified (AGPL section 5), so change it (`Shell.tsx`) if you switch for good.

## Checked
- `run check` on all 262 solved golden cases, on arm64 and x86-64, for `clang-pgo-lto` and `patched-clang-pgo-lto`: no differences.
- The engine inside the built app image solved one golden case with the same 63 files (x86-64), with each of the two builds.
- The app's own tests with the patched engine, on this branch merged with the app's W4 work (x86-64): 30 unit tests, the browser checks
  w0, w2, w3, w4 and w4p, and `check:w4`, which runs all 324 golden cases through the app. The cloud machine restarted during `check:w4`, so
  it was finished in parts. One line of it fails, and it isn't a fault: `StPaulsColY13T1a` is recorded as timed out after 60 s, and the
  faster engine now solves it in about 21 s. Stock needs 151 s here and then writes exactly the same files. The app's branch now
  allows for this in `check:w4`, and the case passes both ways: timed out at 20 s, and solved with `--timeout-limit 60`.

## Not checked
- `check:w1` and `check:w3-fet` were not run: they use the stock reference image, which this work doesn't change.
- Golden cases that time out can't be compared this way, because they stop on the clock.
- The profile is trained during the image build, which adds about 5 to 15 minutes to it, and training must finish for the build to pass.

## For the next agent
- Newer CPU instructions, other allocators and 2 MB pages gave nothing measurable. Don't retry them without a new reason.
- Time on a quiet machine: on the shared cloud machine one run varies by 10 to 20%.
