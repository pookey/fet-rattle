#!/bin/sh
# Runs the original on one file and keeps what it writes before generating:  logs.sh FILE.fet OUT_FOLDER NAME
# Writes NAME.warnings, NAME.errors and NAME.initial_order (those that the original wrote), and NAME.log, its output.
set -eu
file=$1; out=$2; name=$3
mkdir -p "$out"
work=$(mktemp -d "$out/work.XXXXXX")
cp "$file" "$work/in.fet"
docker run --rm --network none --cpus 1 -e LC_ALL=C.UTF-8 -v "$work:/w" "${IMAGE:-fet-oracle:7.14.0}" --inputfile=/w/in.fet --outputdir=/w/out \
  --timelimitseconds=1 > "$work/log" 2>&1 || true
grep -v '^$' "$work/log" | head -3 > "$out/$name.log"
for kind in warnings errors initial_order; do
  [ -f "$work/out/logs/$kind.txt" ] && mv "$work/out/logs/$kind.txt" "$out/$name.$kind"
done
rm -r "$work"
