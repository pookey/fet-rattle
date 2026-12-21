#!/bin/sh
# Runs the port on each dump and compares with the original's result:  compare.sh PROGRAM DUMP_FOLDER
# Equal means the same slots, the same number of rounds, calls and moves, and the same random numbers drawn.
# Where the original reached its time limit, the port stops after the same number of rounds, and only the random numbers are compared.
program=$1; same=0; other=0; stopped=0
[ -x "$program" ] || { echo "no program at $program" >&2; exit 2; }
for dump in "$2"/*.dump; do
  name=$(basename "$dump" .dump)
  result=$2/$name.result
  if [ "$(head -1 "$result")" = timeout ]; then
    stopped=$((stopped + 1))
    port=$("$program" "$dump" "$(sed -n '2s/ .*//p' "$result")" 2000000000 2> /dev/null)
    [ "$(echo "$port" | sed -n '1p')" = "too long" ] && [ "$(echo "$port" | sed -n '2p')" = "$(sed -n '3p' "$result")" ]
  else
    "$program" "$dump" 1000000000 2000000000 2> /dev/null | cmp -s - "$result"
  fi && equal=1 || equal=0
  if [ "$equal" = 1 ]; then same=$((same + 1)); else other=$((other + 1)); echo "$name differs"
    # With the original's trace next to the dump, the port's goes to NAME.port-calls, and the first call of randomSwap where
    # they part is shown.
    if [ -f "$2/$name.calls" ] && [ "$(head -1 "$result")" != timeout ]; then
      "$program" "$dump" 1000000000 2000000000 "$2/$name.port-calls" > /dev/null 2>&1
      "$(dirname "$0")/first_difference.py" "$2/$name.calls" "$2/$name.port-calls" | sed 's/^/  /'
    fi
  fi
done
echo "$same equal, $other different; the original stopped at its time limit in $stopped"
[ "$other" = 0 ] && [ "$same" != 0 ]
