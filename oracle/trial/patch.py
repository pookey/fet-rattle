#!/usr/bin/env python3
"""Adds the trial's output to a copy of the original's source:  patch.py COPY/src [cut]

With `cut`, it also takes out of `randomSwap` the blocks of all constraints that the trial doesn't port. These do nothing in the trial's
inputs but take time, so the original without them does the same work as the port.
That was so before the port got the students' and teachers' limits: `cut` takes them out too, so use it only for files without those."""
import pathlib, sys
src = pathlib.Path(sys.argv[1])

def change(name, pairs):
    path = src / name
    text = path.read_text(encoding="utf-8")
    for old, new in pairs:
        assert text.count(old) == 1, (name, old, text.count(old))
        text = text.replace(old, new)
    path.write_text(text, encoding="utf-8")

change("cl/fetcl.cpp", [
    ("//extern MRG32k3a rng;\n", '//extern MRG32k3a rng;\n\n#include "trial.inc"\n'),
    ("\t\tgen.generate(secondsLimit,", "\t\ttrialDump(gen);\n\t\ttrialStart=std::chrono::steady_clock::now();\n\t\tgen.generate(secondsLimit,"),
    ("&maxPlacedActivityStream); //false means not threaded, true means command line\n",
     "&maxPlacedActivityStream); //false means not threaded, true means command line\n\t\ttrialResult(gen, impossible, timeExceeded);\n"),
])
change("engine/generate.cpp", [
    ("const int MAX_LEVEL=14;\n", "const int MAX_LEVEL=14;\n\nunsigned long long trialSwaps=0, trialMoves=0, trialRounds=0;\n"
     "static std::FILE* trialCalls=std::getenv(\"FET_TRIAL_CALLS\")==nullptr ? nullptr : std::fopen(std::getenv(\"FET_TRIAL_CALLS\"), \"w\");\n"),
    # Since 5c: one line for each call of `randomSwap` that is counted, with the random state as it starts.
    ("\tncallsrandomswap++;\n", "\tncallsrandomswap++;\n\ttrialSwaps++;\n"
     "\tif(trialCalls!=nullptr)\n\t\tstd::fprintf(trialCalls, \"%d %d %lld %lld\\n\", ai, level, (long long)rng.s12, (long long)rng.s22);\n"),
    ("\tassert(fromRealRoomsList==c.realRoomsList[ai]);\n\t\n", "\tassert(fromRealRoomsList==c.realRoomsList[ai]);\n\ttrialMoves++;\n\t\n"),
    ("\t\trandomSwap(permutation[added_act], 0);\n", "\t\ttrialRounds++;\n\t\trandomSwap(permutation[added_act], 0);\n"
     "\t\tif(trialTrace!=nullptr)\n\t\t\tstd::fprintf(trialTrace, \"%d %d %d %d %lld %lld\\n\", added_act, int(foundGoodSwap), foundGoodSwap ? -1 : timeSlot, ncallsrandomswap, (long long)rng.s12, (long long)rng.s22);\n"),
    ("bool Generate::compareConflictsIncreasing(int a, int b)\n",
     "static std::FILE* trialTrace=std::getenv(\"FET_TRIAL_TRACE\")==nullptr ? nullptr : std::fopen(std::getenv(\"FET_TRIAL_TRACE\"), \"w\");\n\nbool Generate::compareConflictsIncreasing(int a, int b)\n"),
    ("#include <cstdlib>\n", "#include <cstdio>\n#include <cstdlib>\n"),
])

def cut(name, spans):
    path = src / name
    text = path.read_text(encoding="utf-8")
    for first, last in spans:
        assert text.count(first) == 1 and text.count(last) == 1, (first, last)
        start, end = text.index(first), text.index(last)
        assert start < end
        print("cut %d lines of %s" % (text.count("\n", start, end), name))
        text = text[:start] + text[end:]
    path.write_text(text, encoding="utf-8")

if sys.argv[2:] == ["cut"]:
    cut("engine/generate.cpp", [
        ("\t\t//care about min half days between activities\n", "\t\t//////////////////////////////////////////////////\n\t\tif(updateSubgroups || updateTeachers){\n\t\t\taddAiToNewTimetable(ai, act, d, h);\n"),
        ("\t\t////////////STUDENTS////////////////\n", "\t\t//not causing more than teachersMaxGapsPerWeek teachers gaps\n\t\tokteachersmaxgapsperweek=true;\n"),
        ("\t\t//not causing more than teachersMaxGapsPerDay teachers gaps\n\t\tokteachersmaxgapsperday=true;\n", "skip_here_if_already_allocated_in_time:\n"),
    ])
