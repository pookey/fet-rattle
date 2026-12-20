// Prints values of the original's MRG32k3a (src/engine/timetable_defs.cpp, compiled unmodified).
// Output: one "name: v v v ..." line per case; read by tools/gen_rng_vectors.py.
#include "timetable_defs.h"
#include <cstdio>
#include <vector>

struct Seed { const char* name; qint64 s[6]; };

int main()
{
	std::vector<Seed> seeds = {
		{"ones",        {1,1,1,1,1,1}},
		{"mid",         {12345,12345,12345,12345,12345,12345}},
		{"max",         {4294967086LL,4294967086LL,4294967086LL,4294944442LL,4294944442LL,4294944442LL}},
		{"tail1",       {0,0,1,0,0,1}},
		{"head1",       {1,0,0,1,0,0}},
		{"mixed",       {4294967086LL,0,0,0,0,4294944442LL}},
		{"typical",     {1700000000LL,123456789LL,0,1700000000LL,987654321LL,0}},
		{"s10_big_s20", {5,6,7,4294944442LL,3,2}},
	};
	const int ks[] = {1,2,3,5,7,10,12,60,100,1000,65535,2147483647};
	for(const Seed& sd : seeds){
		printf("%s.seed: %lld %lld %lld %lld %lld %lld\n", sd.name,
			(long long)sd.s[0],(long long)sd.s[1],(long long)sd.s[2],(long long)sd.s[3],(long long)sd.s[4],(long long)sd.s[5]);
		MRG32k3a r;
		r.initializeMRG32k3a(sd.s[0],sd.s[1],sd.s[2],sd.s[3],sd.s[4],sd.s[5]);
		printf("%s.ui:", sd.name);
		for(int i=0;i<20;i++) printf(" %u", r.uiMRG32k3a());
		printf("\n");
		printf("%s.state_after20: %lld %lld %lld %lld %lld %lld\n", sd.name,
			(long long)r.s10,(long long)r.s11,(long long)r.s12,(long long)r.s20,(long long)r.s21,(long long)r.s22);
		for(int k : ks){
			MRG32k3a q;
			q.initializeMRG32k3a(sd.s[0],sd.s[1],sd.s[2],sd.s[3],sd.s[4],sd.s[5]);
			printf("%s.int%d:", sd.name, k);
			for(int i=0;i<12;i++) printf(" %d", q.intMRG32k3a(k));
			printf("\n");
		}
		// mixed sequence: alternate ui and int(6)
		MRG32k3a m;
		m.initializeMRG32k3a(sd.s[0],sd.s[1],sd.s[2],sd.s[3],sd.s[4],sd.s[5]);
		printf("%s.alt:", sd.name);
		for(int i=0;i<10;i++){ printf(" %u", m.uiMRG32k3a()); printf(" %d", m.intMRG32k3a(6)); }
		printf("\n");
		// long run
		MRG32k3a l;
		l.initializeMRG32k3a(sd.s[0],sd.s[1],sd.s[2],sd.s[3],sd.s[4],sd.s[5]);
		for(int i=0;i<1000000;i++) l.uiMRG32k3a();
		printf("%s.after1e6:", sd.name);
		for(int i=0;i<5;i++) printf(" %u", l.uiMRG32k3a());
		printf("\n");
	}
	return 0;
}
