#!/usr/bin/env python3
"""Which of the original's examples use only constraint types that the generator has:  coverage.py EXAMPLES [OUT_FOLDER]

EXAMPLES is `upstream/fet-7.14.1/examples`. It prints how many files are complete, and the types that the others need, in an order that
completes files soonest. With OUT_FOLDER, it copies the complete files there under names 01, 02 and so on. The ported types are
read from `rattle/precompute_internal/src`. What it leaves out: other reasons to refuse a file, such as an activity with no allowed time.
"""
import collections
import pathlib
import re
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]


def ported():
    source = ''.join((ROOT / 'rattle/precompute_internal/src' / name).read_text(encoding='utf-8')
                     for name in ('chosen.rt', 'constraints.rt', 'ends.rt', 'places.rt', 'preferred.rt', 'relations.rt', 'rooms.rt', 'runs.rt', 'tagged.rt', 'together.rt', 'weekly.rt'))
    names = set(re.findall(r'b"([A-Z][A-Za-z]+)"', source))
    # Those on changes of room or building are put together from two parts, see `WHOSE` and `CHANGES` in places.rt.
    whose = ('Teacher', 'Teachers', 'StudentsSet', 'Students')
    changes = {w + n for w in whose for n in names if n.endswith(('Changes', 'ChangesPerDay', 'ChangesPerWeek', 'ChangesPerDayInInterval', 'ChangesPerRealDay', 'ChangesPerRealDayInInterval'))}
    # Names that only old files have, which the reader turns into others.
    table = (ROOT / 'rattle/xml_table/src/elements.rt').read_text(encoding='utf-8')
    old = set(re.findall(r'b"Constraint([A-Za-z0-9]+)"[^\n]*(?:will be converted)', table))
    return names | changes | old | {'BasicCompulsorySpace', '(virtual rooms)'}


def main():
    have = ported()
    complete, missing, modes = [], [], collections.Counter()
    for path in sorted(pathlib.Path(sys.argv[1]).rglob('*.fet')):
        text = path.read_text(encoding='utf-8', errors='replace')
        mode = re.search(r'<Mode>(.*?)</Mode>', text)
        # Older versions of FET for other modes have it in the version's name, such as 5.27.3-morocco8.
        old = re.search(r'<fet version="[\d.]+-?([a-z]+)', text)
        name = mode.group(1) if mode else old.group(1) if old else 'Official'
        modes[name] += 1
        used = {kind for kind, body in re.findall(r'<Constraint(\w+)>(.*?)</Constraint\1>', text, re.S) if '<Active>false</Active>' not in body}
        if '<Virtual>true</Virtual>' in text:
            used.add('(virtual rooms)')
        if used <= have:
            complete.append(path)
        else:
            missing.append(used - have)
    print('files by mode:', dict(modes))
    print('complete:', len(complete))
    added = set()
    while any(m - added for m in missing):
        users = collections.Counter(k for m in missing for k in m - added)
        last = collections.Counter(k for m in missing if len(m - added) == 1 for k in m - added)
        kind = max(users, key=lambda k: (last[k], users[k], k))
        added.add(kind)
        print('%s: used by %d, then complete: %d' % (kind, users[kind], len(complete) + sum(m <= added for m in missing)))
    if len(sys.argv) > 2:
        out = pathlib.Path(sys.argv[2])
        out.mkdir(parents=True, exist_ok=True)
        for number, path in enumerate(complete, 1):
            shutil.copy(path, out / ('%02d.fet' % number))


main()
