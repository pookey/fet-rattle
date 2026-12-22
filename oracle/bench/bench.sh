#!/bin/sh
# Runs the benchmark tools inside the fet-bench image, which it builds the first time.
#   oracle/bench/bench.sh build stock            builds fet-cl variants (build.sh)
#   oracle/bench/bench.sh run [options]          times and checks them (bench.py --help)
#   oracle/bench/bench.sh same [options]         checks that the speed patches keep the search the same (same_search.py --help)
#   oracle/bench/bench.sh search [options]       compares builds that search differently, over many seeds (search_compare.py --help)
# FET's source must be unpacked in upstream/fet-7.14.1.
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=fet-bench:7.14.1
docker image inspect $IMAGE > /dev/null 2>&1 || docker build -t $IMAGE "$ROOT/oracle/bench"
what=$1; shift
case $what in
  build) set -- sh "$ROOT/oracle/bench/build.sh" "$@" ;;
  run) set -- python3 -I "$ROOT/oracle/bench/bench.py" "$@" ;;
  same) set -- python3 -I "$ROOT/oracle/bench/same_search.py" "$@" ;;
  search) set -- python3 -I "$ROOT/oracle/bench/search_compare.py" "$@" ;;
  sh) set -- sh "$@" ;;
  *) echo "usage: bench.sh build|run|same|search|sh ..." >&2; exit 2 ;;
esac
exec docker run --rm --network none -e JOBS -v "$ROOT:$ROOT" -w "$ROOT" $IMAGE "$@"
