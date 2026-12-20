#!/usr/bin/env python3
"""Writes src/tests/vectors.rt from the values that the original printed (oracle/rngref/vectors.txt)."""
import pathlib
here = pathlib.Path(__file__).resolve().parent
lines = dict(line.split(": ", 1) for line in (here / "../../oracle/rngref/vectors.txt").read_text().splitlines() if ": " in line)
values = {key: [int(v) for v in text.split()] for key, text in lines.items()}
names = [key[:-5] for key in values if key.endswith(".seed")]
bounds = sorted(int(key.split(".int")[1]) for key in values if key.startswith(names[0] + ".int"))

def table(name, kind, rows):
    text = ",\n".join("    " + str(row) for row in rows)
    return f"pub const {name}: {kind} = [\n{text},\n];\n"

n = len(names)
out = ["//! Made by make_vectors.py from oracle/rngref/vectors.txt, which the original printed. One row for each seed.\n",
       "//! " + ", ".join(names) + "\n\n",
       table("SEEDS", f"[[u64; 6]; {n}]", [values[s + ".seed"] for s in names]),
       table("DRAWS", f"[[u32; 20]; {n}]", [values[s + ".ui"] for s in names]),
       table("STATES", f"[[u64; 6]; {n}]", [values[s + ".state_after20"] for s in names]),
       table("MIXED", f"[[u32; 20]; {n}]", [values[s + ".alt"] for s in names]),
       table("LATE", f"[[u32; 5]; {n}]", [values[s + ".after1e6"] for s in names]),
       f"pub const BOUNDS: [u32; {len(bounds)}] = {bounds};\n",
       "/// `BELOW[seed][bound]`\n",
       table("BELOW", f"[[[u32; 12]; {len(bounds)}]; {n}]", [[values[f"{s}.int{k}"] for k in bounds] for s in names])]
(here / "src/tests/vectors.rt").write_text("".join(out))
