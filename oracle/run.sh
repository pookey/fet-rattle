#!/bin/sh
# Runs the original FET over the example files. See run.py for options.
#   oracle/run.sh run [--ids GLOB ...] [--seedset A] [--hashseed default|0] [--rep N] [--timelimit 60]
#   oracle/run.sh manifest
exec python3 -I "$(dirname "$0")/run.py" "$@"
