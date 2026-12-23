#!/bin/sh
# Builds fet-cl 7.14.1 with the options of one variant, from its unmodified source except for "patched", "posted", "search", "single-*" and the "-trace" variants.
# Runs inside the fet-bench image:
#   oracle/bench/bench.sh build VARIANT...        (variants: see the case below)
# Result: oracle/work/bench/bin/VARIANT/fet-cl
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/oracle/work/bench"
SRC="$ROOT/upstream/fet-7.14.1"
JOBS=${JOBS:-4}

build() { # name, compiler, compile options, link options
  b=${BUILD_DIR:-/tmp/build-$1}
  rm -rf "$b"
  if [ -n "${GCDA:-}" ]; then mkdir -p "$b" && cp -r "$GCDA/." "$b/"; fi   # GCC looks for a profile beside each object
  cmake -G Ninja -S "$SRC" -B "$b" -DCOMMAND_LINE_ONLY=ON -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS_RELEASE="${RELEASE:--O3 -DNDEBUG}" \
    -DCMAKE_CXX_COMPILER="$2" -DCMAKE_CXX_FLAGS="$3" -DCMAKE_EXE_LINKER_FLAGS="$4" \
    -DCMAKE_AR="$(command -v "$5")" -DCMAKE_RANLIB="$(command -v "$6")" > "$b.log" 2>&1 \
    && cmake --build "$b" --parallel "$JOBS" >> "$b.log" 2>&1 || { tail -30 "$b.log"; exit 1; }
  mkdir -p "$OUT/bin/$1"
  grep -c 'Wmissing-profile\|Wcoverage-mismatch' "$b.log" | sed "s/^/$1: profile warnings: /"
  cp "$(find "$b" -name fet-cl -type f)" "$OUT/bin/$1/fet-cl"
  echo "built $1"
}
copied_source() { # a copy of FET's source to change
  rm -rf /tmp/source
  cp -r "$SRC" /tmp/source
  SRC=/tmp/source
}
speed_patches() { # applies the speed patches to the copy; all, or those that $1 matches
  for p in "$ROOT"/patches/fet-7.14.1/${1:-*}.patch; do patch -d "$SRC" -p1 -F0 --quiet < "$p"; done
}
search_patches() { # changes the search itself, on top of the speed patches: patches/fet-7.14.1-search
  for p in "$ROOT"/patches/fet-7.14.1-search/${1:-*}.patch; do patch -d "$SRC" -p1 -F0 --quiet < "$p"; done
}
single_patch() { # one patch for the unpatched source: patches/fet-7.14.1-single
  patch -d "$SRC" -p1 -F0 --quiet < "$ROOT/patches/fet-7.14.1-single/$1.patch"
}
trace() { python3 -I "$ROOT/oracle/bench/trace.py" "$SRC"; }
gcc() { build "$1" g++ "$2" "${3:-}" gcc-ar gcc-ranlib; }
clang() { build "$1" clang++ "$2" "-fuse-ld=lld ${3:-}" llvm-ar llvm-ranlib; }

# Solved golden cases (run with the golden seeds, so they are known to finish) that are in none of bench.py's sets, so that the timings are of files the profile never saw.
TRAINING="
FET-5-official/Namibia/by-Bobby/set-2/FGPS.fet
FET-5-official/Hungary/Bethlen/2008-2009/2-newer/Bethlen-2008-2009.fet
FET-5-official/Vietnam/1-Le-Qui-Don_Lam-Ha/Khoi-chieu.fet
FET-5-official/Morocco/Hadkourt/lycee-Farabi.fet
FET-5-official/Italy/2010/base2010-23.fet
FET-5-mornings-afternoons/Algeria/1/sample_algeria_2.fet
FET-5-mornings-afternoons/Morocco/1/sample-morocco-2019-10-30.fet
FET-5-terms/1/terms-example-4.fet"
train() { # instrumented fet-cl: runs the training cases, $JOBS at a time
  echo "$TRAINING" | grep . | xargs -P "$JOBS" -I{} sh -c '
    d=$(mktemp -d) && "$0" --inputfile="$1/$2" --outputdir="$d/out" --timelimitseconds=600 \
      --randomseeds10=1234567 --randomseeds11=2345678 --randomseeds12=3456789 --randomseeds20=4567890 --randomseeds21=5678901 --randomseeds22=6789012 \
      2>&1 | grep -q "Generation successful" || { echo "training failed: $2"; exit 1; }; rm -rf "$d"' "$1" "$SRC/examples" {}
}
profile_gcc() { # leaves the .gcda files, by object path, in profile/gcc
  [ -d "$OUT/profile/gcc" ] && return
  gcc pgo-train-gcc "-fprofile-generate"
  train "$OUT/bin/pgo-train-gcc/fet-cl"
  mkdir -p "$OUT/profile/gcc.new"
  (cd /tmp/build-pgo-train-gcc && find . -name '*.gcda' | tar cf - -T -) | tar xf - -C "$OUT/profile/gcc.new"
  mv "$OUT/profile/gcc.new" "$OUT/profile/gcc"
}
# Clang's profile belongs to one source: PROFILE names it ("clang", or "clang-patched" with the speed patches).
profile_clang() {
  [ -f "$OUT/profile/$PROFILE.profdata" ] && return
  clang "pgo-train-$PROFILE" "-fprofile-generate=/tmp/$PROFILE-raw"
  train "$OUT/bin/pgo-train-$PROFILE/fet-cl"
  mkdir -p "$OUT/profile"
  llvm-profdata merge -o "$OUT/profile/$PROFILE.profdata" "/tmp/$PROFILE-raw"
}
gcc_pgo() { # name, more compile options, link options
  profile_gcc
  # The same folder as the training build, because the profile is tied to the source paths of generated files.
  BUILD_DIR=/tmp/build-pgo-train-gcc GCDA="$OUT/profile/gcc" gcc "$1" "-fprofile-use -fprofile-correction ${2:-}" "${3:-}"
  if grep -q "generate.cpp.*profile count data file not found" /tmp/build-pgo-train-gcc.log; then echo "$1: the profile was not used" >&2; exit 1; fi
}
clang_pgo() {
  PROFILE=${PROFILE:-clang}
  profile_clang
  clang "$1" "-fprofile-use=$OUT/profile/$PROFILE.profdata ${2:-}" "${3:-}"
}
preload() { # new name, build it uses, library: the same binary with another allocator
  mkdir -p "$OUT/bin/$1"
  cp "$OUT/bin/$2/fet-cl" "$OUT/bin/$1/fet-cl"
  lib=$(find /usr/lib -name "$3" | head -1)
  [ -n "$lib" ] || { echo "no $3" >&2; exit 1; }
  echo "LD_PRELOAD=$lib" > "$OUT/bin/$1/env"
  echo "built $1"
}

# x86-64-v3: AVX2 and FMA, any Intel or AMD server since about 2015. Contraction is off so that no a*b+c is rounded
# differently from stock.
V3="-march=x86-64-v3 -ffp-contract=off"
for v in "$@"; do
  case $v in
    stock) gcc stock "" ;;                      # exactly the options of app/Dockerfile (CMake's Release: -O3)
    patched) (copied_source; speed_patches; gcc patched "") ;; # stock's options, with the speed patches
    patched-clang-pgo-lto) (copied_source; speed_patches; PROFILE=clang-patched; clang_pgo $v "-flto=thin") ;;
    posted) (copied_source; speed_patches '000[1-5]*'; gcc posted "") ;; # the first five, as posted on FET's forum
    posted-clang-pgo-lto) (copied_source; speed_patches '000[1-5]*'; PROFILE=clang-posted; clang_pgo $v "-flto=thin") ;;
    search-1-clang-pgo-lto) (copied_source; speed_patches; search_patches '0001*'; PROFILE=clang-search-1; clang_pgo $v "-flto=thin") ;;
    search) (copied_source; speed_patches; search_patches; gcc search "") ;; # another search, so other timetables: compare with search_compare.py
    search-clang-pgo-lto) (copied_source; speed_patches; search_patches; PROFILE=clang-search; clang_pgo $v "-flto=thin") ;;
    stock-trace) (copied_source; trace; gcc stock-trace "") ;; # for same_search.py
    patched-trace) (copied_source; speed_patches; trace; gcc patched-trace "") ;;
    single-search-2-*) (copied_source; single_patch search-1-stop-evaluating-a-slot-that-cannot-be-chosen; single_patch "${v#single-}"; gcc $v "") ;; # needs search-1
    single-*-trace) (copied_source; n=${v#single-}; single_patch "${n%-trace}"; trace; gcc $v "") ;;
    single-*) (copied_source; single_patch "${v#single-}"; gcc $v "") ;;
    gcc-o2) RELEASE="-O2 -DNDEBUG" gcc $v "" ;;
    gcc-v3) gcc $v "$V3" ;;
    gcc-lto) gcc $v "-flto=auto" ;;
    gcc-pgo) gcc_pgo $v ;;
    gcc-pgo-lto) gcc_pgo $v "-flto=auto" ;;
    clang) clang $v "" ;;
    clang-pgo) clang_pgo $v ;;
    clang-pgo-lto) clang_pgo $v "-flto=thin" ;;
    clang-pgo-lto-v3) clang_pgo $v "-flto=thin $V3" ;;
    *+hugepages) cp -r "$OUT/bin/${v%+*}/." "$(mkdir -p "$OUT/bin/$v" && echo "$OUT/bin/$v")"
       echo "GLIBC_TUNABLES=glibc.malloc.hugetlb=1" > "$OUT/bin/$v/env"; echo "built $v" ;;   # glibc's malloc asks for 2 MB pages
    *+jemalloc) preload $v "${v%+*}" 'libjemalloc.so.2' ;;
    *+mimalloc) preload $v "${v%+*}" 'libmimalloc.so.3*' ;;
    *+tcmalloc) preload $v "${v%+*}" 'libtcmalloc_minimal.so.4' ;;
    *) echo "unknown variant $v" >&2; exit 2 ;;
  esac
done
