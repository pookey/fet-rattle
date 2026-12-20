#!/bin/bash
# Fails if the port gives up Rattle's guarantees. See CLAUDE.md.
cd "$(dirname "$0")/../rattle" || exit 1
bad=0
report() { [ -z "$2" ] || { echo "$1:"; echo "$2"; bad=1; }; }
report "Rust files" "$(find . -name '*.rs')"
report "Rust dialect" "$(grep -rnE '#!?\[ *dialect *\( *Rust' --include='*.rt' .)"
report "unsafe or FFI code (needs agreement)" "$(grep -rnE '\bunsafe\b|\bextern "' --include='*.rt' . | grep -vE '^[^:]*:[0-9]+: *//')"
# A rule may say `proved = False` only if its name ends in _unproved.
report "unproved or axioms in a build file" "$(find . -name BUILD.bazel -exec awk '
  /^[a-z_]+\(/ { name=""; hit="" }
  /name *= *"/ { split($0, p, "\""); if (name == "") name=p[2] }
  /(^|[^_a-z])(proved *= *False|proves_on_build *= *False|unproved *=|unproved_tests *=|axioms *=)/ { hit=hit FILENAME ":" FNR ": " $0 "\n" }
  /^\)|\)$/ { if (hit != "" && name !~ /_unproved$/) printf "%s", hit; if ($0 ~ /^\)/ || $0 ~ /^[a-z_]+\(.*\)$/) { name=""; hit="" } }' {} +)"
exit $bad
