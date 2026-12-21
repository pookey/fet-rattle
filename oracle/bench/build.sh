#!/bin/sh
# Builds fet-cl 7.14.0 from its unmodified source with the options of one variant. Runs inside the fet-bench image:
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
gcc() { build "$1" g++ "$2" "${3:-}" gcc-ar gcc-ranlib; }
clang() { build "$1" clang++ "$2" "-fuse-ld=lld ${3:-}" llvm-ar llvm-ranlib; }

for v in "$@"; do
  case $v in
    stock) gcc stock "" ;;                      # exactly the options of app/Dockerfile
    *) echo "unknown variant $v" >&2; exit 2 ;;
  esac
done
