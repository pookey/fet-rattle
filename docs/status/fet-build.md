# Faster builds of stock fet-cl

Measurements: `oracle/bench/RESULTS.md`. The speed patches are separate work: `docs/status/fet-speed.md`.

## What works
- `oracle/bench/bench.sh build VARIANT...`, `run time`, `run check`: build, time and check any `fet-cl` against stock (`bench.py --help`).
- The app's image runs `patched-clang-pgo-lto`: FET with the speed patches, built with Clang, link-time optimisation and a profile of eight
  example schools. 2.04 times as fast as stock on an Apple M4. `readwrite`, the reference for tests, is still stock.
- The switch back: `FET_BUILD=clang-pgo-lto` when building builds the unmodified source the same way, 1.27 times as fast.
  The app's footer says that FET is modified (AGPL section 5), so change it (`Shell.tsx`) if you switch for good.

## Checked
- `run check` on all 262 solved golden cases, on arm64 and x86-64, for `clang-pgo-lto` and `patched-clang-pgo-lto`: no differences.
- The engine inside the built app image solved one golden case with the same 63 files (x86-64), with each of the two builds.

## Not checked
- Golden cases that time out can't be compared this way, because they stop on the clock.
- The profile is trained during the image build, which adds about 5 to 15 minutes to it, and training must finish for the build to pass.

## For the next agent
- Newer CPU instructions, other allocators and 2 MB pages gave nothing measurable. Don't retry them without a new reason.
- Time on a quiet machine: on the shared cloud machine one run varies by 10 to 20%.
