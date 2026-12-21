#!/bin/sh
# Runs the patched original on one file:  dump.sh FILE.fet OUT_FOLDER NAME "SIX SEEDS" [SECONDS]
# Writes NAME.dump (what `generate` is given), NAME.result (what it returns) and NAME.trace (one line for each round).
set -eu
file=$1; out=$2; name=$3; seconds=${5:-120}
set -- $4
mkdir -p "$out"
work=$(mktemp -d "$out/work.XXXXXX")
cp "$file" "$work/in.fet"
code=0
docker run --rm --network none --cpus 1 -v "$work:/w" -e FET_TRIAL_DUMP=/w/dump -e FET_TRIAL_RESULT=/w/result -e FET_TRIAL_TRACE=/w/trace \
  "${IMAGE:-fet-trial:arm64}" --inputfile=/w/in.fet --outputdir=/w/out --timelimitseconds="$seconds" \
  --randomseeds10="$1" --randomseeds11="$2" --randomseeds12="$3" --randomseeds20="$4" --randomseeds21="$5" --randomseeds22="$6" \
  > "$work/log" 2>&1 || code=$?
if [ "$code" = 3 ] && [ -f "$work/dump" ] && grep -q 'the dump is written' "$work/log"; then
  # Version 3: the trial doesn't run it, so there is only the dump.
  mv "$work/dump" "$out/$name.dump"; rm -r "$work"; echo "$name: dump only"; exit 0
fi
if [ "$code" != 0 ] || [ ! -f "$work/result" ]; then
  echo "$name: failed with exit code $code; see $work/log" >&2
  tail -5 "$work/log" >&2
  exit 1
fi
grep -h 'trial:' "$work/log" | sed "s/^/$name: /"
for kind in dump result trace; do mv "$work/$kind" "$out/$name.$kind"; done
rm -r "$work"
