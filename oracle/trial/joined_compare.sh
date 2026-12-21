#!/bin/sh
# Runs the joined program on each .fet that has a result from the original:  joined_compare.sh PROGRAM FET_FOLDER DUMP_FOLDER WORK
# Equal means what compare.sh asks of the result, and a dump the same as the original's, which checks precompute too. The seeds
# are those in the original's dump; the joined program writes into WORK/NAME.
program=$1; same=0; other=0; stopped=0
[ -x "$program" ] || { echo "no program at $program" >&2; exit 2; }
for result in "$3"/*.result; do
  name=$(basename "$result" .result)
  fet=$2/$name.fet; dump=$3/$name.dump; out=$4/$name
  seeds=$(sed -n '3p' "$dump")
  if [ "$(head -1 "$result")" = timeout ]; then
    stopped=$((stopped + 1))
    port=$("$program" "$fet" "$out" "$(sed -n '2s/ .*//p' "$result")" 2000000000 $seeds 2> /dev/null)
    [ "$(echo "$port" | sed -n '1p')" = "too long" ] && [ "$(echo "$port" | sed -n '2p')" = "$(sed -n '3p' "$result")" ]
  else
    "$program" "$fet" "$out" 1000000000 2000000000 $seeds 2> /dev/null | cmp -s - "$result"
  fi && cmp -s "$out/dump" "$dump" && equal=1 || equal=0
  if [ "$equal" = 1 ]; then same=$((same + 1)); else other=$((other + 1)); echo "$name differs"; fi
done
echo "$same equal, $other different; the original stopped at its time limit in $stopped"
[ "$other" = 0 ] && [ "$same" != 0 ]
