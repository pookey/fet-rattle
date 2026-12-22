#!/bin/sh
# Builds the C++ side of the comparison with the Rattle port: FET with the speed patches and the trial's output, in Clang with a profile and
# link-time optimisation, like the app's engine. Runs inside the fet-bench image, from the top folder:
#   build_ref.sh WORK VARIANT TRAINING_FOLDER       result: WORK/bin/VARIANT/fet-cl
# VARIANT: app      as the app builds it
#          app-cut  the same without the blocks of `randomSwap` that the port hasn't got
#          best-cut app-cut without assertions and for this machine's processor: the fastest C++ for the same work
#          search, search-cut   app and app-cut with the smarter search of SEARCH_PATCHES (patches/fet-VERSION-search)
#          search-plain   the smarter search with stock options and no profile, which is quicker to build (makes its expected results)
#          orig     the original with the trial's output only, stock options (makes the dumps and the expected results)
set -eu
work=$1; variant=$2; training=$3
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../../.." && pwd)
fet=$(basename "$(ls -d "$root"/patches/fet-*-search)" -search)   # the version that the patches are for
src=$(mktemp -d)/src; cp -r "$root/upstream/$fet" "$src"
[ "$variant" = orig ] || for p in "$root/patches/$fet"/*.patch; do patch -d "$src" -p1 -F0 --quiet < "$p"; done
case $variant in search*) for p in "${SEARCH_PATCHES:-$root/patches/$fet-search}"/*.patch; do patch -d "$src" -p1 -F0 --quiet < "$p"; done ;; esac
cp "$root/oracle/trial/trial.inc" "$src/src/cl/"
case $variant in *-cut) cut=cut ;; *) cut= ;; esac
python3 "$root/oracle/trial/patch.py" "$src/src" $cut
python3 -I "$here/rooms.py" "$src/src"
python3 -I "$here/round_limit.py" "$src/src/engine/generate.cpp"
options=
[ "$variant" != best-cut ] || { sed -i '/^#undef NDEBUG/d' "$src/src/engine/timetable_defs.h"; options=-march=native; }
build() { # compile options, link options
  b=$(mktemp -d)
  cmake -G Ninja -S "$src" -B "$b" -DCOMMAND_LINE_ONLY=ON -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_COMPILER="${CXX:-clang++}" -DCMAKE_CXX_FLAGS="$1 $options" \
    -DCMAKE_EXE_LINKER_FLAGS="$2" > "$b.log" 2>&1 && cmake --build "$b" --parallel "${JOBS:-2}" >> "$b.log" 2>&1 || { tail -30 "$b.log"; exit 1; }
  mkdir -p "$work/bin/$variant"; cp "$(find "$b" -name fet-cl -type f)" "$work/bin/$variant/fet-cl"
}
case $variant in orig | search-plain) CXX=g++ build "" ""; echo "built $variant"; exit ;; esac
raw=$(mktemp -d)
build "-fprofile-generate=$raw" "-fuse-ld=lld"
# The trial ends the program with _Exit, which would skip writing the profile, so training runs without FET_TRIAL_RESULT.
for f in "$training"/*.fet; do
  "$work/bin/$variant/fet-cl" --inputfile="$f" --outputdir="$raw/out" --timelimitseconds=60 --randomseeds10=11 --randomseeds11=12 --randomseeds12=13 \
    --randomseeds20=14 --randomseeds21=15 --randomseeds22=16 > /dev/null 2>&1 || true
done
llvm-profdata merge -o "$raw/all.profdata" "$raw"/*.profraw
build "-fprofile-use=$raw/all.profdata -flto=thin" "-fuse-ld=lld"
echo "built $variant"
