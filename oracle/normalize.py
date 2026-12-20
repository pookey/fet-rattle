#!/usr/bin/env python3
"""Strips run-specific text from the original's output so two runs (or a run and a port) can be compared.

Used by run.py (hashes), compare.py (differences) and stability tests. Standard library only.
Each rule is (name, compiled bytes regex, replacement, applies-to predicate on the relative path).
"""
import re

# Qt's short date and time in the default en_US locale: "12/20/26 10:58 AM". Newer ICU/CLDR
# puts U+202F (narrow no-break space) before AM/PM, so accept that and U+00A0 too.
_SP = rb"(?:\xe2\x80\xaf|\xc2\xa0| )"
_DATE = rb"\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}"
_TIME = rb"\d{1,2}:\d{2}(?::\d{2})?(?:" + _SP + rb"?[AaPp][Mm])?"

RULES = [
    # name, pattern, replacement, applies to (None = every file)
    ("date and time stamp", re.compile(_DATE + rb",?" + _SP + rb"?" + _TIME), b"<DATETIME>", None),
    ("elapsed time in max_placed_activities.txt",
     re.compile(rb"At time \d+ h \d+ m \d+ s"), b"At time <ELAPSED>",
     lambda p: p.endswith("max_placed_activities.txt")),
    ("elapsed time in stdout",
     re.compile(rb"Total searching time \(seconds\): \d+"), b"Total searching time (seconds): <N>",
     lambda p: p == "stdout.txt"),
    ("input path in file_open.log",
     re.compile(rb"(Complete file name, including path: )[^\r\n]*"), rb"\1<PATH>",
     lambda p: p.endswith("file_open.log")),
]


def normalize(relpath: str, data: bytes) -> bytes:
    """Returns data with run-specific text replaced. relpath uses '/' separators."""
    for _name, pat, rep, applies in RULES:
        if applies is None or applies(relpath):
            data = pat.sub(rep, data)
    return data


def describe():
    return [name for name, _p, _r, _a in RULES]


if __name__ == "__main__":
    for n in describe():
        print(n)
