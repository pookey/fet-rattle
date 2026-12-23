#!/usr/bin/env python3
"""Makes FET's command-line program let the port in Rattle search:  patch.py COPY/src

COPY is a copy of the original's source. Only `cl/fetcl.cpp` changes: it includes `trial.inc` and `rattle.inc`, and calls `rattleGenerate` in place of
`Generate::generate`. Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0."""
import pathlib, shutil, sys

here = pathlib.Path(__file__).resolve().parent
cl = pathlib.Path(sys.argv[1]) / "cl"
text = (cl / "fetcl.cpp").read_text(encoding="utf-8")
for old, new in [
    ("//extern MRG32k3a rng;\n", '//extern MRG32k3a rng;\n\n#include "trial.inc"\n#include "rattle.inc"\n'),
    ("\t\tgen.generate(secondsLimit, restarted, impossible, timeExceeded, false, true, &maxPlacedActivityStream);",
     "\t\trattleGenerate(gen, secondsLimit, restarted, impossible, timeExceeded, maxPlacedActivityStream);"),
]:
    assert text.count(old) == 1, (old, text.count(old))
    text = text.replace(old, new)
(cl / "fetcl.cpp").write_text(text, encoding="utf-8")
shutil.copy(here.parent / "trial" / "trial.inc", cl)
shutil.copy(here / "rattle.inc", cl)
