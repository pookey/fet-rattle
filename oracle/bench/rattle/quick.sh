#!/bin/sh
# Compiles a Rattle program with O3 and without proofs, for timing a design before it is proved:
#   quick.sh OUTPUT PROGRAM_FOLDER CRATE...          from rattle/, with each crate after those that it uses
# Rattle promises nothing for such a program, so nothing that it makes is used for anything but timing. Needs the compiler at
# upstream/rattle/rattle/build/rattle and the library built by Bazel (docs/status/rattle-speed.md).
set -eu
out=$1; program=$2; shift 2
rattle=../upstream/rattle/rattle/build/rattle
lib=${LIBRARY:-bazel-bin/external/rattle+/library}
std=core,os,access,heap,global,alloc,std
set -- "$@" "$program"
below=; args=
for c in core os access heap global alloc std; do args="$args $c=$lib/$c/$c.rti"; done
for crate in "$@"; do
  name=$(basename "$crate"); root=$crate/src/lib.rt; [ -f "$root" ] || root=$crate/src/main.rt
  args="$args $name=$root,$std$below"; below="$below,$name"
done
exec "$rattle" build --unproved -O3 --whole-program --notes --threads 2 --crate-name "$(basename "$program")" --library-crates $std --output "$out" $args
