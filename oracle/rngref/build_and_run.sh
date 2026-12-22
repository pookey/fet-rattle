#!/bin/sh
# Builds the driver against the original's own timetable_defs.{h,cpp} and writes vectors.txt.
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
ctx=$(mktemp -d)
cp "$root/upstream/fet-7.14.1/src/engine/timetable_defs.h" "$root/upstream/fet-7.14.1/src/engine/timetable_defs.cpp" "$here/driver.cpp" "$here/Dockerfile" "$ctx/"
docker build -q -t fet-rngref:7.14.1 "$ctx" >/dev/null
rm -rf "$ctx"
docker run --rm --network none fet-rngref:7.14.1 > "$here/vectors.txt"
wc -l "$here/vectors.txt"
