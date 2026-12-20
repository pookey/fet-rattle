#!/bin/sh
# Times each original and each port in turn on the same inputs:  time.sh FOLDER REPEATS NAME...
# FOLDER has the originals in bin*, the ports in port*, and inputs and dumps. Each runs on one processor. It prints every time of
# `generate` in seconds, without the reading and writing of files. The seeds are those of the dumps that end in -a.
folder=$1; repeats=$2; shift 2
out=$(mktemp -d)
check() { cmp -s "$out/result" "$folder/dumps/$1-a.result" || echo "$1: $2 gave another result"; rm -f "$out/result"; }
for name in "$@"; do
  for i in $(seq "$repeats"); do
    for bin in "$folder"/bin*; do
      t=$(FET_TRIAL_RESULT=$out/result taskset -c 3 "$bin/ld-linux-x86-64.so.2" --library-path "$bin" "$bin/fet-cl" --inputfile="$folder/inputs/$name.fet" \
        --outputdir="$out/x" --randomseeds10=1234567 --randomseeds11=2345678 --randomseeds12=3456789 --randomseeds20=4567890 \
        --randomseeds21=5678901 --randomseeds22=6789012 2>&1 | sed -n 's/^trial: \([0-9.]*\) s.*/\1/p')
      check "$name" "$bin"; echo "$name $(basename "$bin") $t"
    done
    for port in "$folder"/port*; do
      t=$(taskset -c 3 "$port" "$folder/dumps/$name-a.dump" 1000000000 2000000000 2>&1 > "$out/result")
      check "$name" "$port"; echo "$name $(basename "$port") $(echo "$t" | awk '{printf "%.6f", $1 / 1e9}')"
    done
  done
done
rm -r "$out"
