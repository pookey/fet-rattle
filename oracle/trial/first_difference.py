#!/usr/bin/env python3
"""Finds the first call of randomSwap where the port and the original part:  first_difference.py ORIGINAL.calls PORT.calls

Each line is one counted call: the activity, the level, and s12 and s22 of the random state as the call starts. The original writes
them with FET_TRIAL_CALLS (see patch.py and dump.sh), the port's program with a fourth argument. It prints the first line that
differs with the two lines before it, or that one ends first, or that they agree; it exits with 0 only when they agree.
"""
import sys


def main():
    with open(sys.argv[1]) as a, open(sys.argv[2]) as b:
        before = []
        n = 0
        while True:
            x, y = a.readline(), b.readline()
            n += 1
            if not x and not y:
                print('the same %d calls' % (n - 1))
                return 0
            if x != y:
                for k, line in enumerate(before):
                    print('  %d: %s' % (n - len(before) + k, line.rstrip()))
                if not x or not y:
                    print('%s ends after %d calls; the other goes on with: %s'
                          % ('the original' if not x else 'the port', n - 1, (y or x).rstrip()))
                else:
                    print('call %d differs\n  original: %s\n  port:     %s' % (n, x.rstrip(), y.rstrip()))
                    print('  (activity, level, s12, s22)')
                return 1
            before = (before + [x])[-2:]


if __name__ == '__main__':
    sys.exit(main())
