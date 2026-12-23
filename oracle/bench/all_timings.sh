#!/bin/sh
# Every speed figure of the app's About page, measured again. Run it on a quiet machine with at least 10 processors: about 2 hours on 16.
#   oracle/bench/all_timings.sh [STEP...]        steps: build versions files options search hard check (default: all, in this order)
#   CPUS=2,3,4,5,6,7,8,9 RUNS=12 JOBS=16         processors for the timed runs, runs at a time in the last three steps, build jobs
# FET's source must be unpacked in upstream/fet-7.14.1. Results: oracle/work/timings/STEP.txt, and STEP.json with every run.
# If oracle/work/bench/bin/old-search is there (an earlier "New search"), it is compared too.
# Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
set -eu
cd "$(dirname "$0")/../.."
CPUS=${CPUS:-2,3,4,5,6,7,8,9}; RUNS=${RUNS:-12}; export JOBS=${JOBS:-16}
OUT=oracle/work/timings; mkdir -p $OUT
bench() { oracle/bench/bench.sh "$@"; }
[ $# -gt 0 ] || set -- build versions files options search hard check
for step in "$@"; do
  echo "$step: $(date -u +%H:%M:%S) UTC"
  {
    case $step in
      build) bench build stock clang-pgo-lto gcc-pgo-lto clang-pgo-lto-v3 stock+mimalloc stock+jemalloc stock+hugepages posted posted-clang-pgo-lto \
               patched patched-clang-pgo-lto search-1-clang-pgo-lto search search-clang-pgo-lto
             mkdir -p oracle/work/bench/bin/stock-again; cp oracle/work/bench/bin/stock/fet-cl oracle/work/bench/bin/stock-again/ ;;
      # every version that gives FET's own timetables, on 16 schools
      versions) bench run time --candidate stock-again clang-pgo-lto posted posted-clang-pgo-lto patched patched-clang-pgo-lto \
                  --set quick long --seeds 2 --repeats 3 --cpus "$CPUS" --json $OUT/versions.json ;;
      # the main ones on every solved test file that takes a second or more and isn't used for the profile
      files) bench run time --candidate posted posted-clang-pgo-lto patched-clang-pgo-lto --repeats 3 --cpus "$CPUS" --json $OUT/files.json --set $(python3 -I - <<'P'
import json, re
training = set(re.search(r'TRAINING="\n(.*?)"', open("oracle/bench/build.sh").read(), re.S)[1].split("\n"))
for c in json.load(open("oracle/golden/manifest.json"))["cases"]:
    if c["outcome"] == "solved" and c["wall_seconds"] >= 1 and not any(c["file"].endswith(t) for t in training):
        print(c["id"])
P
             ) ;;
      # what else a build can change
      options) bench run time --candidate gcc-pgo-lto clang-pgo-lto clang-pgo-lto-v3 stock+mimalloc stock+jemalloc stock+hugepages --set quick --repeats 5 \
                 --cpus "$CPUS" --json $OUT/options.json ;;
      # the changed search, over many seeds
      search) old=; [ ! -d oracle/work/bench/bin/old-search ] || old=old-search
              bench search compare --builds patched-clang-pgo-lto stock search-1-clang-pgo-lto $old search-clang-pgo-lto --set held-out --seeds 5 --limit 100 \
                --jobs "$RUNS" --out $OUT/search.runs ;;
      hard) bench search compare --builds patched-clang-pgo-lto stock search-clang-pgo-lto --set hard --seeds 1 --limit 100 --jobs "$RUNS" --out $OUT/hard.runs ;;
      # the same results as the original, and right timetables from the changed search
      check) bench run check --candidate patched-clang-pgo-lto patched --cpus "$CPUS" --timelimit 900
             bench search check --builds search-clang-pgo-lto --set held-out tuning hard --limit 60 --jobs "$RUNS" ;;
      *) echo "unknown step $step" >&2; exit 2 ;;
    esac
  } > $OUT/$step.txt 2>&1 || { echo "$step failed:"; tail -5 $OUT/$step.txt; }
done
echo "done: $(date -u +%H:%M:%S) UTC"
