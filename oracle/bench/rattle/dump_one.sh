#!/bin/sh
# Runs a fet-cl with the trial's output on one file, inside the fet-bench image:  dump_one.sh FET-CL FILE.fet OUT_FOLDER SECONDS [rooms]
# Leaves NAME.dump and NAME.result, and with `rooms` NAME.rooms, or nothing if the trial doesn't support the file.
set -eu
name=$(echo "${2#*examples/}" | sed 's/\.fet$//; s#[/ ]#__#g'); out=$3/$name; d=$(mktemp -d)
[ "${5:-}" != rooms ] || export FET_TRIAL_ROOMS="$d/rooms"
FET_TRIAL_DUMP=$d/dump FET_TRIAL_RESULT=$d/result timeout $(($4 + 60)) "$1" --inputfile="$2" --outputdir="$d/out" --timelimitseconds="$4" --randomseeds10=1234567 \
  --randomseeds11=2345678 --randomseeds12=3456789 --randomseeds20=4567890 --randomseeds21=5678901 --randomseeds22=6789012 > "$d/log" 2>&1 || true
if [ -s "$d/dump" ] && [ -s "$d/result" ]; then cp "$d/dump" "$out.dump"; [ ! -s "$d/rooms" ] || cp "$d/rooms" "$out.rooms"; cp "$d/result" "$out.result"; echo "$name $(head -1 "$d/result") $(sed -n 's/^trial: \([0-9.]*\) s.*/\1/p' "$d/log")"; fi
rm -r "$d"
