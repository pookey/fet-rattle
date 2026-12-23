#!/bin/sh
# Compiles the search with its proofs and puts it here for the app's image:  oracle/engine/update.sh      (needs the Rattle toolchain, docs/status/rattle-engine.md)
# Run it after every change to a crate that `rattle/speed_search/engine` uses. The same sources give the same program, byte for byte.
# With --check it only says whether the program here is the one that the sources give.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../rattle"
bazel build //speed_search/engine:engine
new=$(sha256sum < bazel-bin/speed_search/engine/engine | cut -d' ' -f1)
old=$(cut -d' ' -f1 "$here/SHA256SUMS")
if [ "${1:-}" = --check ]; then
  [ "$new" = "$old" ] && echo "up to date" && exit
  echo "out of date: run oracle/engine/update.sh" >&2; exit 1
fi
xz -9e -c bazel-bin/speed_search/engine/engine > "$here/fet-rattle-search.xz"
echo "$new  fet-rattle-search" > "$here/SHA256SUMS"
