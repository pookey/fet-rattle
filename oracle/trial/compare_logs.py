#!/usr/bin/env python3
"""Compares what the port and the original write before generating:  compare_logs.py ORIGINAL_FOLDER PORT_FOLDER

ORIGINAL_FOLDER holds NAME.log, NAME.warnings, NAME.errors and NAME.initial_order from logs.sh. PORT_FOLDER holds NAME/ with the
program's out.txt (what it printed), warnings.txt, errors.txt, initial_order.txt and read.txt. The messages of reading the file
are left out of the original's files, since the reader (phase 3) doesn't say which file each goes to: a message whose text the
port's reader also gave is dropped. What it leaves out: the original's output after its first line.
"""
import os
import sys

BOM = b'\xef\xbb\xbf'


def read(path):
    return open(path, 'rb').read() if os.path.exists(path) else b''


def without_reading(original, reading):
    body = original[3:] if original.startswith(BOM) else original
    texts = [line.split(b': ', 1)[1] for line in reading.split(b'\n') if b': ' in line]
    kept = [part for part in body.split(b'Title: ') if part and not any(t in part for t in texts)]
    return BOM + b''.join(b'Title: ' + part for part in kept) if kept else b''


def main():
    original, port = sys.argv[1], sys.argv[2]
    equal = different = 0
    for name in sorted(os.listdir(port)):
        problems = []
        status = read(os.path.join(port, name, 'out.txt')).split(b'\n')[0]
        first = read(os.path.join(original, name + '.log')).split(b'\n')[0]
        if not (status == first or (status == b'precomputed' and first == b'Starting timetable generation...')
                or (status == b'unreadable' and first.startswith(b'fet-cl: cannot read input file'))):
            problems.append('status %r against %r' % (status, first))
        reading = read(os.path.join(port, name, 'read.txt'))
        for kind in ['warnings', 'errors']:
            if without_reading(read(os.path.join(original, name + '.' + kind)), reading) != read(os.path.join(port, name, kind + '.txt')):
                problems.append(kind)
        if status == b'precomputed' and read(os.path.join(original, name + '.initial_order')) != read(os.path.join(port, name, 'initial_order.txt')):
            problems.append('initial order')
        if problems:
            different += 1
            print(name + ': ' + ', '.join(problems))
        else:
            equal += 1
    print('%d equal, %d different' % (equal, different))


main()
