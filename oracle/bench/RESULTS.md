# Speed of fet-cl builds against stock

FET 7.14.0's source is unmodified in every build; only the build differs. Speedup is stock's CPU time divided by the
build's, so 1.10 means that stock takes 1.10 times as long. Made with `bench.sh`; `bench.py --help` says how it measures.
The profile-guided builds were trained on eight example schools that are not among the timed ones.

## 2026-12-22, cloud machine
Intel Xeon 2.10 GHz, 4 virtual CPUs, shared with other machines, so the noise is large: "stock again" is the same file as stock.
Ubuntu 26.04, GCC and Clang as packaged there, Qt 6.10.2. Commit: the one that added this file.

Careful run: 5 schools, golden seeds, 6 repeats, 2 at a time.

| Build | Speedup | 95% interval | Quickest runs only | Peak MB |
|---|---|---|---|---|
| stock again (noise) | 0.97 | 0.92 - 1.02 | 0.97 | 48 |
| Clang, profile-guided | 1.15 | 1.10 - 1.19 | 1.11 | 42 |
| Clang, profile-guided, link-time, x86-64-v3 | 1.13 | 1.06 - 1.23 | 1.14 | 45 |
| GCC, profile-guided, link-time | 1.10 | 1.05 - 1.18 | 1.12 | 41 |
| stock with mimalloc | 0.99 | 0.94 - 1.03 | 0.96 | 49 |
| stock with 2 MB pages | 0.96 | 0.91 - 1.00 | 0.96 | 50 |

Screen: 6 schools, golden seeds, one run each, so no interval, and differences under about 10% mean nothing: GCC -O2 0.97, x86-64-v3 0.95,
link-time 0.89, profile-guided without link-time 0.91; Clang 0.92, Clang profile-guided with link-time 1.05; jemalloc 0.91,
tcmalloc 0.93. None was worth a careful run.

Same results: every output file in every timed run was the same as stock's. "GCC, profile-guided, link-time" and
"Clang, profile-guided" were also run on all 262 solved golden cases (`bench.sh run check`): 524 runs, all the same as the golden hashes.

Why so little: a profile (`perf`) shows over 85% of the time inside FET's own search code, half of it in one function
(`Generate::randomSwap`), about 2 to 4% in the C library's memory allocation and 3 to 6% in Qt. The options above can't change the work that code does.
