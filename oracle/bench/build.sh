#!/bin/sh
# Builds fet-cl 7.14.0 with the options of one variant, from its unmodified source except for "patched" and the "-trace" variants.
# Runs inside the fet-bench image:
#   oracle/bench/bench.sh build VARIANT...        (variants: see the case below)
# Result: oracle/work/bench/bin/VARIANT/fet-cl
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/oracle/work/bench"
SRC="$ROOT/upstream/fet-7.14.0"
JOBS=${JOBS:-4}

build() { # name, compiler, compile options, link options
  b=/tmp/build-$1
  rm -rf "$b"
  cmake -G Ninja -S "$SRC" -B "$b" -DCOMMAND_LINE_ONLY=ON -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_CXX_COMPILER="$2" -DCMAKE_CXX_FLAGS="$3" -DCMAKE_EXE_LINKER_FLAGS="$4" \
    -DCMAKE_AR="$(command -v "$5")" -DCMAKE_RANLIB="$(command -v "$6")" > "$b.log" 2>&1 \
    && cmake --build "$b" --parallel "$JOBS" >> "$b.log" 2>&1 || { tail -30 "$b.log"; exit 1; }
  mkdir -p "$OUT/bin/$1"
  cp "$(find "$b" -name fet-cl -type f)" "$OUT/bin/$1/fet-cl"
  echo "built $1"
}
copied_source() { # a copy of FET's source to change
  rm -rf /tmp/source
  cp -r "$SRC" /tmp/source
  SRC=/tmp/source
}
speed_patches() { # applies the speed patches to the copy
  for p in "$ROOT"/patches/fet-7.14.0/*.patch; do patch -d "$SRC" -p1 -F0 --quiet < "$p"; done
}
trace() { python3 -I "$ROOT/oracle/bench/trace.py" "$SRC"; }
gcc() { build "$1" g++ "$2" "${3:-}" gcc-ar gcc-ranlib; }
clang() { build "$1" clang++ "$2" "-fuse-ld=lld ${3:-}" llvm-ar llvm-ranlib; }

for v in "$@"; do
  case $v in
    stock) gcc stock "" ;;                      # exactly the options of app/Dockerfile
    patched) (copied_source; speed_patches; gcc patched "") ;; # stock's options, with the speed patches
    stock-trace) (copied_source; trace; gcc stock-trace "") ;; # for same_search.py
    patched-trace) (copied_source; speed_patches; trace; gcc patched-trace "") ;;
    *) echo "unknown variant $v" >&2; exit 2 ;;
  esac
done
