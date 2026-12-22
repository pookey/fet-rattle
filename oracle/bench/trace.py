#!/usr/bin/env python3
"""Adds a trace of the whole search to a copy of FET's source, for same_search.py. For tests only.

  trace.py SRC        SRC: FET 7.14.0's source, patched or not; its src/engine/generate.cpp is changed in place

At each placement step the trace mixes into one hash the times, rooms and real rooms of all activities, the state of the random
number generator and the number of randomSwap calls. The program prints it when it ends, or stops early:
  FET_STEPS=N   after N steps
  FET_SECS=S    at the first step after S seconds of CPU time
Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0."""
import sys

FUNCTIONS = '''
static quint64 traceHash=1469598103934665603ULL;
static qint64 traceSteps=0, traceCalls=0;
static clock_t traceStart=0;

static inline void traceMix(quint64 v)
{
	traceHash=(traceHash^v)*1099511628211ULL;
	traceHash^=traceHash>>29;
}

static double traceSeconds()
{
	return double(clock()-traceStart)/CLOCKS_PER_SEC;
}

static void tracePrint()
{
	std::cout<<"TRACE steps "<<traceSteps<<" calls "<<traceCalls<<" hash "<<traceHash<<" cpu "<<traceSeconds()<<std::endl;
}

static void traceStep(Solution& c, const MRG32k3a& rng, int calls, int placed)
{
	static qint64 maxSteps=-1;
	static double maxSeconds=1e18;
	if(maxSteps<0){
		maxSteps=getenv("FET_STEPS") ? atoll(getenv("FET_STEPS")) : 4000000000000000000LL;
		if(getenv("FET_SECS"))
			maxSeconds=atof(getenv("FET_SECS"));
		traceStart=clock();
		return;
	}
	traceCalls+=calls;
	traceMix(calls);
	traceMix(placed);
	for(qint64 s : {qint64(rng.s10), qint64(rng.s11), qint64(rng.s12), qint64(rng.s20), qint64(rng.s21), qint64(rng.s22)})
		traceMix(s);
	for(int i=0; i<gt.rules.nInternalActivities; i++){
		traceMix(quint64(c.times[i])*1000003ULL+quint64(c.rooms[i]));
		for(int r : std::as_const(c.realRoomsList[i]))
			traceMix(r);
	}
	traceSteps++;
	if(traceSteps>=maxSteps || traceSeconds()>=maxSeconds){
		tracePrint();
		_Exit(0);
	}
}

'''


def insert(text, place, before="", after=""):
    if text.count(place) != 1:
        sys.exit("trace.py: this isn't the generate.cpp it knows: %r" % place)
    return text.replace(place, before + place + after)


def main():
    path = sys.argv[1] + "/src/engine/generate.cpp"
    with open(path, encoding="utf-8", newline="") as f:
        text = f.read()
    text = insert(text, "void Generate::generate(int maxSeconds,", before=FUNCTIONS)
    text = insert(text, "\nprevvalue:\n", after="\t\ttraceStep(c, rng, ncallsrandomswap, added_act);\n")
    text = insert(text, "\ttime_t end_time;\n\ttime(&end_time);\n\tsearchTime=", before="\ttraceStep(c, rng, ncallsrandomswap, -7);\n\ttracePrint();\n")
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


if __name__ == "__main__":
    main()
