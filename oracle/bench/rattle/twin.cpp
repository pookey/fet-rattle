// The Rattle trial's design (flat tables, indices, no Qt) written in C++, to tell the gain of the design from that of the compiler.
//   twin FILE.dump ROUNDS TRIES          prints what `generate_trial/program` prints, for dumps of version 2
// Part of a port of FET 7.14.0 by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0. The functions have the names that they have in
// rattle/generate_*, which cite the original. Only for measuring.
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <algorithm>
#include <vector>
using std::vector;
typedef uint32_t u32;
typedef uint64_t u64;

struct Rng {
	u64 s10, s11, s12, s20, s21, s22;
	u32 draw(){
		const u64 M1=4294967087ull, M2=4294944443ull;
		u64 x=(1403580*s11+810728*(M1-s10))%M1, y=(527612*s22+1370589*(M2-s20))%M2;
		s10=s11; s11=s12; s12=x; s20=s21; s21=s22; s22=y;
		return u32(x<y ? x+M1-y : x-y);
	}
	u32 below(u32 k){ return u32(u64(draw())*k/4294967087ull); }
};
struct Lists {
	vector<u32> ends{0}, items;
	const u32* begin(u32 i) const { return items.data()+ends[i]; }
	const u32* end(u32 i) const { return items.data()+ends[i+1]; }
};
static vector<long long> numbers;
static size_t at=0;
static vector<u32> row(size_t n){ vector<u32> r(n); for(u32& x : r) x=u32(numbers.at(at++)); return r; }
static Lists lists(size_t n){
	Lists l;
	for(size_t i=0; i<n; i++){ size_t c=numbers.at(at++); while(c--) l.items.push_back(u32(numbers.at(at++))); l.ends.push_back(u32(l.items.size())); }
	return l;
}
static const int LEVELS=14;
static const u32 ALWAYS=4294967295u;

static u32 days, hours, slots, acts, teachers, subgroups;
static vector<u32> order0, duration, pair_days, pair_weight, pair_joined, pair_group, not_allowed, gap_weight, gap_limit, teacher_hours, is_counted, breaks, teacher_off;
static Lists teachers_of, subgroups_of, counted_of, groups, pairs;
static Rng rng;

static vector<u32> times, moved, tcells, scells, planned, taken, gaps, old_cells, old_taken, old_gaps, tried, ranks;
static vector<u32> undo_acts, undo_times;
static u32 calls; static u64 all_calls, all_moves, rounds;
static vector<u32> perm, found, choices, ties, week, wtaken, wgaps;
static u32 fallback; static u64 tries;
struct Level { vector<u32> order; vector<vector<u32>> conflicts; };
static Level levels[LEVELS];

static bool skip(u32 w){ if(w==0) return true; if(w==ALWAYS) return false; return w-1<=rng.draw(); }
static inline size_t cell(u32 who, u32 d, u32 h){ return (size_t(who)*days+d)*hours+h; }
static bool claim(u32 a){
	if(moved[a]) return false;
	if(std::find(found.begin(), found.end(), a)==found.end()) found.push_back(a);
	return true;
}
static void count_day(const u32* c, u32 who, u32 d, u32& t, u32& g){
	t=g=0; u32 open=0;
	for(u32 h=0; h<hours; h++){
		if(c[h]!=acts){ t++; g+=open; open=0; }
		else if(t>0 && !breaks[d*hours+h] && !teacher_off[cell(who, d, h)]) open++;
	}
}
static void recount(u32 who, u32 d){ count_day(&planned[cell(who, d, 0)], who, d, taken[who*days+d], gaps[who*days+d]); }
static void write(u32 a, u32 slot, u32 v){
	u32 d=slot%days, h=slot/days, span=duration[a];
	for(const u32* s=subgroups_of.begin(a); s!=subgroups_of.end(a); s++) for(u32 k=0; k<span; k++) scells[cell(*s, d, h+k)]=v;
	for(const u32* t=teachers_of.begin(a); t!=teachers_of.end(a); t++) for(u32 k=0; k<span; k++) tcells[cell(*t, d, h+k)]=v;
	for(const u32* t=counted_of.begin(a); t!=counted_of.end(a); t++){ for(u32 k=0; k<span; k++) planned[cell(*t, d, h+k)]=v; recount(*t, d); }
}
static void shift(u32 a, u32 to){
	all_moves++;
	u32 from=times[a];
	if(from==to) return;
	if(from<slots) write(a, from, acts);
	times[a]=to;
	if(to<slots) write(a, to, a);
}
static void place(u32 a, u32 to){ undo_acts.push_back(a); undo_times.push_back(times[a]); shift(a, to); }
static void undo_to(size_t n, u32 keep){
	while(undo_acts.size()>n){
		u32 a=undo_acts.back(), t=undo_times.back(); undo_acts.pop_back(); undo_times.pop_back();
		shift(a, t);
		if(a!=keep) moved[a]=0;
	}
}
static u32 total(const u32* t, const u32* g){ u32 s=0; for(u32 d=0; d<days; d++) s+=t[d]+g[d]; return s; }
static u32 pick_end(int level){
	if(level>0) return choices[rng.below(u32(choices.size()))];
	u32 least=~0u; ties.clear();
	for(u32 i=0; i<choices.size(); i++){
		u32 r=tried[choices[i]*slots+times[choices[i]]];
		if(r>least) continue;
		if(r<least) ties.clear();
		least=r; ties.push_back(i);
	}
	return choices[ties[rng.below(u32(ties.size()))]];
}
static bool thin_out(int level, u32 act, u32 who, u32 limit){
	for(u32 d=0; d<days; d++){
		for(u32 h=0; h<hours; h++){
			u32 a=planned[cell(who, d, h)];
			week[d*hours+h]=(a!=acts && std::find(found.begin(), found.end(), a)!=found.end()) ? acts : a;
		}
		count_day(&week[d*hours], who, d, wtaken[d], wgaps[d]);
	}
	while(total(wtaken.data(), wgaps.data())>limit){
		choices.clear();
		for(u32 d=0; d<days; d++){
			const u32* c=&week[d*hours];
			u32 first=acts, last=acts;
			for(u32 h=0; h<hours; h++) if(c[h]!=acts){ first=c[h]; break; }
			for(u32 h=hours; h-- > 0; ) if(c[h]!=acts){ last=c[h]; break; }
			bool goes=first<acts && first!=act && !moved[first];
			if(goes) choices.push_back(first);
			if(last<acts && last!=act && !moved[last] && !(goes && last==first)) choices.push_back(last);
		}
		if(choices.empty()) return false;
		u32 gone=pick_end(level);
		found.push_back(gone);
		u32 d=times[gone]%days, h=times[gone]/days;
		for(u32 k=0; k<duration[gone]; k++) week[d*hours+h+k]=acts;
		count_day(&week[d*hours], who, d, wtaken[d], wgaps[d]);
	}
	return true;
}
static bool keep_apart(u32 act, u32 d, u32 h){
	for(u32 q=pairs.ends[act]; q<pairs.ends[act+1]; q++){
		u32 o=pairs.items[q], slot=times[o];
		if(slot>=slots) continue;
		u32 od=slot%days, oh=slot/days, apart=d<od ? od-d : d-od;
		if(pair_days[q]<=apart) continue;
		bool ignored=skip(pair_weight[q]);
		if(pair_joined[q]){
			bool follows=h+duration[act]==oh || oh+duration[o]==h;
			if(!(ignored && (d!=od || follows)) && !claim(o)) return false;
		}
		else if(!ignored){ if(!claim(o)) return false; }
		else if(d==od){
			u32 g=pair_group[q];
			for(const u32* t=groups.begin(g); t!=groups.end(g); t++){
				u32 s=times[*t];
				if(*t!=act && *t!=o && s<slots && s%days==d && !claim(*t)) return false;
			}
		}
	}
	return true;
}
static bool is_possible(int level, u32 act, u32 slot){
	found.clear();
	if(!skip(not_allowed[act*slots+slot])) return false;
	u32 d=slot%days, h=slot/days, span=duration[act];
	if(h+span>hours) return false;
	for(u32 k=0; k<span; k++) for(const u32* t=teachers_of.begin(act); t!=teachers_of.end(act); t++){ u32 o=tcells[cell(*t, d, h+k)]; if(o!=acts && !claim(o)) return false; }
	for(u32 k=0; k<span; k++) for(const u32* s=subgroups_of.begin(act); s!=subgroups_of.end(act); s++){ u32 o=scells[cell(*s, d, h+k)]; if(o!=acts && !claim(o)) return false; }
	if(!keep_apart(act, d, h)) return false;
	for(const u32* t=counted_of.begin(act); t!=counted_of.end(act); t++){
		size_t i=*t*days+d;
		for(u32 k=0; k<span; k++){ size_t c=cell(*t, d, h+k); old_cells[c]=planned[c]; planned[c]=act; }
		old_taken[i]=taken[i]; old_gaps[i]=gaps[i]; recount(*t, d);
	}
	bool ok=true;
	for(const u32* t=teachers_of.begin(act); ok && t!=teachers_of.end(act); t++) if(!skip(gap_weight[*t])){
		u32 limit=gap_limit[*t]+teacher_hours[*t];
		if(total(&taken[*t*days], &gaps[*t*days])>limit && !thin_out(level, act, *t, limit)) ok=false;
	}
	for(const u32* t=counted_of.begin(act); t!=counted_of.end(act); t++){
		size_t i=*t*days+d;
		for(u32 k=0; k<span; k++){ size_t c=cell(*t, d, h+k); planned[c]=old_cells[c]; }
		taken[i]=old_taken[i]; gaps[i]=old_gaps[i];
	}
	return ok;
}
static bool random_swap(int level, u32 act){
	if(level==LEVELS || calls>=2*acts) return false;
	calls++; all_calls++;
	Level& mine=levels[level];
	for(;;){
		for(u32 i=0; i<slots; i++) perm[i]=i;
		for(u32 i=0; i<slots; i++) std::swap(perm[i], perm[i+rng.below(slots-i)]);
		mine.order.clear();
		for(u32 i=0; i<slots; i++){
			u32 slot=perm[i];
			if(!is_possible(level, act, slot)) continue;
			if(found.empty()){ place(act, slot); return true; }
			std::swap(mine.conflicts[slot], found);
			mine.order.push_back(slot);
			for(size_t j=mine.order.size()-1; j>0 && mine.conflicts[mine.order[j]].size()<mine.conflicts[mine.order[j-1]].size(); j--) std::swap(mine.order[j-1], mine.order[j]);
		}
		if(level>0 || !mine.order.empty()) break;
		if(tries==0){ printf("no time for activity %u\n", act); exit(0); }
		tries--;
	}
	if(level==0){
		struct Cost { u32 least, sum, n, rank; bool operator<(const Cost& o) const { return least!=o.least ? least<o.least : sum!=o.sum ? sum<o.sum : n!=o.n ? n<o.n : rank<o.rank; } } best{~0u, ~0u, ~0u, ~0u};
		ties.clear();
		for(u32 i=0; i<mine.order.size(); i++){
			Cost c{~0u, 0, u32(mine.conflicts[mine.order[i]].size()), acts};
			for(u32 a : mine.conflicts[mine.order[i]]){ u32 r=tried[a*slots+times[a]]; c.sum+=r; c.least=std::min(c.least, r); c.rank=std::min(c.rank, ranks[a]); }
			if(c<best){ best=c; ties.clear(); }
			if(!(best<c)) ties.push_back(i);
		}
		fallback=mine.order[ties[rng.below(u32(ties.size()))]];
	}
	for(size_t i=0; i<mine.order.size(); i++){
		if(level+1==LEVELS || calls>=2*acts) return false;
		u32 slot=mine.order[i];
		const vector<u32>& conflicts=mine.conflicts[slot];
		size_t before=undo_acts.size();
		for(u32 a : conflicts) place(a, slots);
		place(act, slot);
		for(u32 a : conflicts) moved[a]=1;
		bool ok=true;
		for(u32 a : conflicts) if(!random_swap(level+1, a)){ undo_to(before, act); ok=false; break; }
		if(ok) return true;
		if(level>=5) return false;
	}
	return false;
}
static void rebuild(){
	std::fill(tcells.begin(), tcells.end(), acts); std::fill(scells.begin(), scells.end(), acts); std::fill(planned.begin(), planned.end(), acts);
	undo_acts.clear(); undo_times.clear(); calls=0;
	for(u32 a=0; a<acts; a++) if(times[a]<slots){
		u32 d=times[a]%days, h=times[a]/days;
		for(u32 k=0; k<duration[a]; k++){
			for(const u32* s=subgroups_of.begin(a); s!=subgroups_of.end(a); s++) scells[cell(*s, d, h+k)]=a;
			for(const u32* t=teachers_of.begin(a); t!=teachers_of.end(a); t++) tcells[cell(*t, d, h+k)]=planned[cell(*t, d, h+k)]=a;
		}
	}
	for(u32 t=0; t<teachers; t++) if(is_counted[t]) for(u32 d=0; d<days; d++) recount(t, d);
}
int main(int argc, char** argv){
	if(argc<4) return 2;
	FILE* f=fopen(argv[1], "r"); long long x;
	if(!f) return 2;
	while(fscanf(f, "%lld", &x)==1) numbers.push_back(x);
	if(numbers.at(at++)!=2){ printf("only version 2\n"); return 1; }
	days=numbers[at++]; hours=numbers[at++]; acts=numbers[at++]; teachers=numbers[at++]; subgroups=numbers[at++]; slots=days*hours;
	rng.s10=numbers[at++]; rng.s11=numbers[at++]; rng.s12=numbers[at++]; rng.s20=numbers[at++]; rng.s21=numbers[at++]; rng.s22=numbers[at++];
	order0=row(acts); duration=row(acts); teachers_of=lists(acts); subgroups_of=lists(acts); counted_of=lists(acts);
	size_t ng=numbers.at(at++); groups=lists(ng); pairs=lists(acts); size_t np=pairs.items.size();
	pair_days=row(np); pair_weight=row(np); pair_joined=row(np); pair_group=row(np); not_allowed=row(size_t(acts)*slots);
	gap_weight=row(teachers); gap_limit=row(teachers); teacher_hours=row(teachers); is_counted=row(teachers); breaks=row(slots); teacher_off=row(size_t(teachers)*slots);
	u64 max_rounds=strtoull(argv[2], nullptr, 10); tries=strtoull(argv[3], nullptr, 10);

	auto start=std::chrono::steady_clock::now();
	times.assign(acts, slots); moved.assign(acts, 0); tcells.assign(size_t(teachers)*slots, acts); planned=old_cells=tcells; scells.assign(size_t(subgroups)*slots, acts);
	taken.assign(size_t(teachers)*days, 0); gaps=old_taken=old_gaps=taken; tried.assign(size_t(acts)*slots, 0); ranks.assign(acts, 0);
	perm.assign(slots, 0); week.assign(slots, acts); wtaken.assign(days, 0); wgaps.assign(days, 0);
	for(Level& l : levels) l.conflicts.resize(slots);
	vector<u32> order=order0, kept, lost, tabu_acts(size_t(acts)*slots, acts), tabu_times(size_t(acts)*slots, slots); size_t tabu_at=0;
	for(u32 i=0; i<acts; i++) ranks[order[i]]=i;
	u32 next=0; bool late=false;
	while(next<acts){
		if(rounds>=max_rounds){ late=true; break; }
		rounds++;
		for(u32 i=0; i<=next; i++) moved[order[i]]=0;
		rebuild();
		u32 act=order[next]; moved[act]=1;
		if(random_swap(0, act)){ next++; continue; }
		const vector<u32>& conflicts=levels[0].conflicts[fallback];
		kept.clear(); lost.clear();
		for(u32 i=0; i<next; i++){
			u32 a=order[i];
			if(std::find(conflicts.begin(), conflicts.end(), a)==conflicts.end()){ kept.push_back(a); continue; }
			tried[a*slots+times[a]]++;
			if(tabu_acts[tabu_at]<acts) tried[tabu_acts[tabu_at]*slots+tabu_times[tabu_at]]--;
			tabu_acts[tabu_at]=a; tabu_times[tabu_at]=times[a]; if(++tabu_at==tabu_acts.size()) tabu_at=0;
			lost.push_back(a);
		}
		u32 n=0;
		for(u32 a : kept){ order[n]=a; ranks[a]=n++; }
		order[n]=act; ranks[act]=n++;
		for(u32 a : lost){ order[n]=a; ranks[a]=n++; }
		times[act]=fallback; for(u32 a : lost) times[a]=slots;
		next=u32(kept.size())+1;
	}
	long long ns=std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now()-start).count();
	if(late) printf("too long\n"); else printf("placed\n%llu %llu %llu\n", (unsigned long long)rounds, (unsigned long long)all_calls, (unsigned long long)all_moves);
	printf("%llu %llu %llu %llu %llu %llu\n", (unsigned long long)rng.s10, (unsigned long long)rng.s11, (unsigned long long)rng.s12, (unsigned long long)rng.s20, (unsigned long long)rng.s21, (unsigned long long)rng.s22);
	if(!late){ for(u32 t : times) printf("%u ", t); printf("\n"); }
	fprintf(stderr, "%lld\n", ns);
}
