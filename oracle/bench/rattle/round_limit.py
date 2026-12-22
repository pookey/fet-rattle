#!/usr/bin/env python3
"""Makes the trial's fet-cl stop after a number of rounds, so that each engine does the same work:  round_limit.py generate.cpp

With FET_TRIAL_ROUNDS, it writes FET_TRIAL_RESULT and the time as `trialResult` does when a time limit is reached, without a timetable.
Run it after oracle/trial/patch.py."""
import sys

path = sys.argv[1]
text = open(path, encoding="utf-8").read()
for old, new in [
    ("\t\ttrialRounds++;\n", "\t\ttrialStopAt(rng);\n\t\ttrialRounds++;\n"),
    ("bool Generate::compareConflictsIncreasing(int a, int b)\n", """static void trialStopAt(const MRG32k3a& rng)
{
	static const unsigned long long limit=std::getenv("FET_TRIAL_ROUNDS")==nullptr ? ~0ull : std::strtoull(std::getenv("FET_TRIAL_ROUNDS"), nullptr, 10);
	static const auto start=std::chrono::steady_clock::now();
	if(trialRounds!=limit)
		return;
	double s=std::chrono::duration<double>(std::chrono::steady_clock::now()-start).count();
	std::FILE* f=std::fopen(std::getenv("FET_TRIAL_RESULT"), "w");
	std::fprintf(f, "timeout\\n%llu %llu %llu\\n%lld %lld %lld %lld %lld %lld\\n", trialRounds, trialSwaps, trialMoves, (long long)rng.s10, (long long)rng.s11,
	 (long long)rng.s12, (long long)rng.s20, (long long)rng.s21, (long long)rng.s22);
	std::fclose(f);
	std::fprintf(stderr, "trial: %.6f s\\n", s);
	std::fflush(nullptr);
	std::_Exit(0);
}

bool Generate::compareConflictsIncreasing(int a, int b)
"""),
    ("#include <cstdio>\n", "#include <chrono>\n#include <cstdio>\n"),
]:
    assert text.count(old) == 1, (old, text.count(old))
    text = text.replace(old, new)
open(path, "w", encoding="utf-8").write(text)
