#!/bin/sh
# Builds the docker image fet-readwrite:7.14.1 from the original source and driver.cpp.
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
ctx=$(mktemp -d)
mkdir "$ctx/fet"
cp -R "$root/upstream/fet-7.14.1/src" "$root/upstream/fet-7.14.1/CMakeLists.txt" "$root/upstream/fet-7.14.1/VERSION" "$ctx/fet/"
cp "$here/driver.cpp" "$here/Dockerfile" "$ctx/"
cd "$root/upstream/fet-7.14.1"
for d in examples licenses doc man icons; do mkdir "$ctx/fet/$d"; done
cp AUTHORS "$ctx/fet/"
docker build -q -t fet-readwrite:7.14.1 "$ctx"
rm -rf "$ctx"
