/* The original's arithmetic for a weight's threshold (trialWeight in trial.inc, from skipRandom in generate.cpp), for each
   weight from FROM to TO millionths of a percent:  thresholds FROM TO. The weight's double is the one nearest to m / 10^6,
   as the original reads it. Build without -ffast-math, for SSE2 doubles (the default on x86-64). */
#include <stdio.h>
#include <stdlib.h>
int main(int argc, char** argv){
	long from=atol(argv[1]), to=atol(argv[2]);
	for(long m=from; m<to; m++){
		double w=(double)m/1e6;
		long long tt=(long long)((w/100.0)*100000000.0);
		tt*=4294967087LL;
		tt+=50000000;
		tt/=100000000;
		printf("%lld\n", tt+1);
	}
	return 0;
}
