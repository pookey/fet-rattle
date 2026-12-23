#!/bin/sh
# Builds FET 7.14.1's graphical program with the dialog of patches/fet-7.14.1-features, plus try.inc, which drives it for check.py.
#   build.sh SOURCE WORK    SOURCE: an unpacked fet-7.14.1, left as it is. WORK: an empty folder. Needs Qt 6.10 or later, CMake and Ninja.
# Part of a port derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$2"
cp -r "$1" "$2/fet"
patch -d "$2/fet" -p1 -F0 < "$here/../../patches/fet-7.14.1-features/common-free-periods-of-teachers.patch"
cp "$here/try.inc" "$2/fet/src/interface/"
python3 - "$2/fet/src/interface/fet.cpp" <<'P'
import sys
s = open(sys.argv[1], encoding="utf-8").read()
start, run = "/**\nFET starts here\n*/\n", "\t\tint tmp2=qapplication.exec();\n"
assert s.count(start) == 1 and s.count(run) == 1
s = s.replace(start, '#include "try.inc"\n' + start)
s = s.replace(run, '\t\tif(qEnvironmentVariableIsSet("FET_TRY")){\n\t\t\ttryDialog(fetMainForm);\n\t\t\treturn 0;\n\t\t}\n' + run)
open(sys.argv[1], "w", encoding="utf-8").write(s)
P
cmake -G Ninja -S "$2/fet" -B "$2/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS_RELEASE=-O1
cmake --build "$2/build" --parallel "${JOBS:-4}"
