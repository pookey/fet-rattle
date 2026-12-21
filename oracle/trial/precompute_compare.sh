#!/bin/sh
# Compares the port's precompute with the original's dumps:  precompute_compare.sh PROGRAM INPUTS DUMPS...
# For each NAME-X.dump in the folders DUMPS, it runs PROGRAM on INPUTS/NAME.fet with the seeds of the dump's third line,
# and compares the dump that it writes with the original's, byte for byte.
set -u
program=$1; inputs=$2; shift 2
equal=0; different=0
work=$(mktemp -d)
for folder in "$@"; do
  for dump in "$folder"/*.dump; do
    base=$(basename "$dump" .dump); name=${base%-*}
    seeds=$(sed -n 3p "$dump")
    rm -rf "$work/out"
    status=$("$program" "$inputs/$name.fet" "$work/out" $seeds | head -1)
    if [ -f "$work/out/dump" ] && cmp -s "$work/out/dump" "$dump"; then
      equal=$((equal + 1))
    else
      different=$((different + 1)); echo "$base: $status"
      [ -f "$work/out/dump" ] && cmp "$work/out/dump" "$dump" | head -1
    fi
  done
done
rm -rf "$work"
echo "$equal equal, $different different"
