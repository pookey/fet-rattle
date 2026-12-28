// speed_search's layout (days as words of bits) in C++. Only FET's own search, dumps of version 2, no rooms.
// Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.
#include <bit>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <algorithm>
#include <vector>
using std::vector; typedef uint32_t u32; typedef uint64_t u64;
struct Rng { u64 s10,s11,s12,s20,s21,s22;
 u32 draw(){ const u64 M1=4294967087ull,M2=4294944443ull; u64 x=(1403580*s11+810728*(M1-s10))%M1,y=(527612*s22+1370589*(M2-s20))%M2;
  s10=s11;s11=s12;s12=x;s20=s21;s21=s22;s22=y; return u32(x<y?x+M1-y:x-y); }
 u32 below(u32 k){ return u32(u64(draw())*k/4294967087ull); } };
struct Lists { vector<u32> ends{0}, items; };
static vector<u64> numbers; static size_t at_=0;
static vector<u32> row(size_t n){ vector<u32> r(n); for(u32& x:r) x=u32(numbers.at(at_++)); return r; }
static Lists lists(size_t n){ Lists l; for(size_t i=0;i<n;i++){ size_t c=numbers.at(at_++); while(c--) l.items.push_back(u32(numbers.at(at_++))); l.ends.push_back(u32(l.items.size())); } return l; }
static const u32 LEVELS=14, ALWAYS=4294967295u, BEST_ONLY=5;
#define EACH(l,i,x) for(u32 q_=(l).ends[i],e_=(l).ends[(i)+1],x; q_<e_ && (x=(l).items[q_],true); q_++)
static u32 days,hours,slots,acts,teachers,subgroups,people;
static vector<u32> order0,duration,pair_days,pair_weight,pair_joined,pair_group,not_allowed,gap_weight,gap_limit,teacher_hours,is_counted,breaks,teacher_off;
static Lists teachers_of,subgroups_of,counted_of,groups,pairs, all,subs;
static vector<u64> never,maybe_,idle; static vector<u32> day_of,hour_of;
static Rng rng;
static vector<u32> times,moved,tried,ranks,cells,costs,week; static vector<u64> busy,stuck;
static vector<u32> undo_acts,undo_times; static u32 calls,limit_; static u64 all_calls,all_moves,rounds,tries;
static vector<u32> perm,found; static vector<u64> vt,vs; static u64 near_,draws; static bool quiet; static size_t enough; static u32 fallback;
static vector<u64> wdays; static vector<u32> wcosts,choices,ties; static u32 wtotal;
struct Level { vector<u32> order,spare,conflicts,starts,ends; }; static Level levels[LEVELS];
static inline u64 hours_from(u32 f,u32 n){ return ((1ull<<n)-1)<<f; }
static inline u32 cost(u64 b,u64 i){ if(!b) return 0; u64 low=b&-b; u64 up=~0ull>>std::countl_zero(b); return std::popcount((b|i)&up&~(low-1)); }
static inline bool skip(u32 w){ if(w==0) return true; if(w==ALWAYS) return false; return w-1<=rng.draw(); }
static inline void insert(u32 a){ for(u32 x:found) if(x==a) return; found.push_back(a); }
static inline bool claim(u32 a){ if(moved[a]) return false; insert(a); return true; }
static void write(u32 a,u32 slot,bool there){
 u32 v=there?a:acts, at=slot, day=day_of[slot]; u64 bits=hours_from(hour_of[slot],duration[a]);
 for(u32 k=0;k<duration[a];k++){ EACH(all,a,w) cells[at*people+w]=v; at+=days; }
 u64 tk=there?bits:0, st=there&&moved[a]?bits:0;
 EACH(all,a,w){ u32 i=w*days+day; busy[i]=(busy[i]&~bits)|tk; stuck[i]=(stuck[i]&~bits)|st;
  if(w<teachers){ u32 n=cost(busy[i],idle[i]); week[w]=week[w]-costs[i]+n; costs[i]=n; } } }
static void set_moved(u32 a,u32 v){ if(moved[a]==v) return; moved[a]=v; u32 s=times[a]; if(s<slots){ u32 day=day_of[s]; u64 bits=hours_from(hour_of[s],duration[a]), st=v?bits:0;
  EACH(all,a,w){ u32 i=w*days+day; stuck[i]=(stuck[i]&~bits)|st; } } }
static void shift(u32 a,u32 to){ u32 from=times[a]; if(from==to) return; if(from<slots) write(a,from,false); times[a]=to; if(to<slots) write(a,to,true); }
static void place(u32 a,u32 to){ undo_acts.push_back(a); undo_times.push_back(times[a]); all_moves++; shift(a,to); }
static void undo_to(size_t left,u32 act){ while(undo_acts.size()>left){ u32 a=undo_acts.back(),t=undo_times.back(); undo_acts.pop_back(); undo_times.pop_back(); all_moves++; if(a!=act) set_moved(a,0); shift(a,t); } }
static void wrecount(u32 who,u32 d){ u32 n=cost(wdays[d],idle[who*days+d]); wtotal=wtotal-wcosts[d]+n; wcosts[d]=n; }
static bool thin_out(u32 level,u32 day,u64 bits,u32 who,u32 limit){
 wtotal=0; for(u32 d=0;d<days;d++){ wdays[d]=busy[who*days+d]|(d==day?bits:0); wcosts[d]=costs[who*days+d]; wtotal+=wcosts[d]; }
 wrecount(who,day);
 for(u32 g:found){ u32 s=times[g]; if(s<slots && cells[s*people+who]==g){ u32 d=day_of[s]; wdays[d]&=~hours_from(hour_of[s],duration[g]); wrecount(who,d); wdays[day]|=bits; } }
 wrecount(who,day);
 while(wtotal>limit){
  choices.clear();
  for(u32 d=0;d<days;d++){ u64 b=wdays[d]; if(!b) continue; u64 t=d==day?bits:0; u32 f=std::countr_zero(b), l=63-std::countl_zero(b), before=acts;
   if(!((t>>f)&1)){ u32 o=cells[(d+f*days)*people+who]; if(o<acts&&!moved[o]){ choices.push_back(o); before=o; } }
   if(!((t>>l)&1)){ u32 o=cells[(d+l*days)*people+who]; if(o<acts&&o!=before&&!moved[o]) choices.push_back(o); } }
  if(choices.empty()) return false;
  u32 gone;
  if(level>0) gone=choices[rng.below(choices.size())];
  else { u32 least=~0u; ties.clear(); for(u32 i=0;i<choices.size();i++){ u32 r=tried[choices[i]*slots+times[choices[i]]]; if(r>least) continue; if(r<least) ties.clear(); least=r; ties.push_back(i); } gone=choices[ties[rng.below(ties.size())]]; }
  found.push_back(gone); u32 s=times[gone],d=day_of[s]; wdays[d]&=~hours_from(hour_of[s],duration[gone]); wrecount(who,d);
 }
 return true; }
static bool limit_gaps(u32 level,u32 act,u32 day,u64 bits){
 EACH(teachers_of,act,who) if(!skip(gap_weight[who])){ u32 lim=gap_limit[who]+teacher_hours[who], i=who*days+day; u32 n=cost(busy[i]|bits,idle[i]);
  if(week[who]-costs[i]+n>lim && !thin_out(level,day,bits,who,lim)) return false; }
 return true; }
static void look(u32 act){
 for(u32 d=0;d<days;d++){ u64 t=0,s=0; EACH(all,act,w){ t|=busy[w*days+d]; s|=stuck[w*days+d]; } vt[d]=t; vs[d]=s; }
 quiet=true; EACH(teachers_of,act,t) if(gap_weight[t]) quiet=false;
 near_=draws=0;
 for(u32 q=pairs.ends[act];q<pairs.ends[act+1];q++){ u32 s=times[pairs.items[q]]; if(s>=slots||!pair_days[q]) continue; u32 d=day_of[s],a=pair_days[q];
  u32 from=d>=a?d-a+1:0, to=a>63-d?63:d+a; u64 n=hours_from(from,to-from); near_|=n; if(pair_weight[q]>0&&pair_weight[q]<ALWAYS) draws|=n; } }
static bool keep_apart(u32 act,u32 day,u32 first){
 for(u32 q=pairs.ends[act];q<pairs.ends[act+1];q++){ u32 o=pairs.items[q],s=times[o]; if(s>=slots) continue; u32 od=day_of[s],oh=hour_of[s],apart=day<od?od-day:day-od; if(pair_days[q]<=apart) continue;
  bool ig=skip(pair_weight[q]);
  if(pair_joined[q]){ bool fo=first+duration[act]==oh||oh+duration[o]==first; if(!(ig&&(day!=od||fo))&&!claim(o)) return false; }
  else if(!ig){ if(!claim(o)) return false; }
  else if(day==od){ EACH(groups,pair_group[q],t){ u32 x=times[t]; if(t!=act&&t!=o&&x<slots&&day_of[x]==day&&!claim(t)) return false; } } }
 return true; }
static inline bool hopeless(u32 day,bool nd){ return found.size()>=enough && quiet && (nd||!((draws>>day)&1)); }
static bool try_slot(u32 level,u32 act,u32 slot,u32 day,u32 first){
 found.clear(); if(((maybe_[act*days+day]>>first)&1) && !skip(not_allowed[act*slots+slot])) return false;
 u64 bits=hours_from(first,duration[act]); if(first+duration[act]>hours||(vs[day]&bits)) return false;
 if(vt[day]&bits){ u32 at=slot; for(u32 k=0;k<duration[act];k++){ EACH(teachers_of,act,w){ u32 o=cells[at*people+w]; if(o<acts) insert(o); } at+=days; }
  at=slot; for(u32 k=0;k<duration[act];k++){ EACH(subs,act,w){ u32 o=cells[at*people+w]; if(o<acts) insert(o); } at+=days; }
  if(hopeless(day,false)) return false; }
 if((near_>>day)&1){ if(!keep_apart(act,day,first)||hopeless(day,true)) return false; }
 return limit_gaps(level,act,day,bits); }
static void sort_level(Level& m){ std::swap(m.spare,m.order); m.order.clear(); u32 now=0;
 while(m.order.size()<m.spare.size()){ u32 next=~0u; for(u32 s:m.spare){ u32 c=m.ends[s]-m.starts[s]; if(c==now) m.order.push_back(s); if(c>now&&c<next) next=c; } if(next==~0u) return; now=next; } }
static int try_slots(u32 level,u32 act){
 for(u32 i=0;i<slots;i++) perm[i]=i; for(u32 i=0;i<slots;i++) std::swap(perm[i],perm[i+rng.below(slots-i)]);
 enough=~size_t(0); look(act); Level& m=levels[level]; m.order.clear(); m.conflicts.clear();
 for(u32 i=0;i<slots;i++){ u32 s=perm[i],day=day_of[s],first=hour_of[s]; if((never[act*days+day]>>first)&1) continue; if(!try_slot(level,act,s,day,first)) continue;
  if(found.empty()) return s; if(found.size()<enough){ m.starts[s]=m.conflicts.size(); m.conflicts.insert(m.conflicts.end(),found.begin(),found.end()); m.ends[s]=m.conflicts.size(); m.order.push_back(s); if(level>=BEST_ONLY) enough=found.size(); } }
 sort_level(m); return -1; }
static bool random_swap(u32 level,u32 act){
 if(level==LEVELS||calls>=limit_) return false; calls++; all_calls++; Level& m=levels[level];
 for(;;){ int s=try_slots(level,act); if(s>=0){ place(act,s); return true; } if(level>0||!m.order.empty()) break; if(!tries){ printf("no time for activity %u\n",act); exit(0);} tries--; }
 if(level==0){ struct C{ u32 least,sum,n,rank; auto operator<=>(const C&) const=default; } best{~0u,~0u,~0u,~0u}; ties.clear();
  for(u32 i=0;i<m.order.size();i++){ u32 s=m.order[i]; C c{~0u,0,m.ends[s]-m.starts[s],acts}; for(u32 q=m.starts[s];q<m.ends[s];q++){ u32 a=m.conflicts[q],r=tried[a*slots+times[a]]; c.sum+=r; c.least=std::min(c.least,r); c.rank=std::min(c.rank,ranks[a]); }
   if(c<best){ best=c; ties.clear(); } if(!(best<c)) ties.push_back(i); }
  fallback=m.order[ties[rng.below(ties.size())]]; }
 for(size_t i=0;i<m.order.size();i++){
  if(level+1==LEVELS||calls>=limit_) return false; u32 s=m.order[i],from=m.starts[s],to=m.ends[s]; size_t before=undo_acts.size();
  for(u32 q=from;q<to;q++) place(m.conflicts[q],slots); place(act,s); for(u32 q=from;q<to;q++) set_moved(m.conflicts[q],1);
  bool ok=true; for(u32 q=from;q<to;q++) if(!random_swap(level+1,m.conflicts[q])){ undo_to(before,act); ok=false; break; }
  if(ok) return true; if(level>=BEST_ONLY) return false; }
 return false; }
static void prepare(){
 people=teachers+subgroups; day_of.resize(slots); hour_of.resize(slots); for(u32 s=0;s<slots;s++){ day_of[s]=s%days; hour_of[s]=s/days; }
 never.assign(acts*days,0); maybe_=never; idle.assign(people*days,0);
 for(u32 a=0;a<acts;a++) for(u32 s=0;s<slots;s++){ u32 w=not_allowed[a*slots+s]; if(w==ALWAYS) never[a*days+s%days]|=1ull<<(s/days); else if(w) maybe_[a*days+s%days]|=1ull<<(s/days); }
 for(u32 t=0;t<teachers;t++) for(u32 d=0;d<days;d++) for(u32 h=0;h<hours;h++) if(!breaks[d*hours+h]&&!teacher_off[(t*days+d)*hours+h]) idle[t*days+d]|=1ull<<h;
 vector<vector<u32>> of(subgroups); for(u32 a=0;a<acts;a++) EACH(subgroups_of,a,w) of[w].push_back(a);
 vector<u32> used(subgroups,0), seen(acts,acts);
 for(u32 a=0;a<acts;a++){ EACH(subgroups_of,a,w){ bool nw=false; for(u32 o:of[w]) if(o!=a&&seen[o]!=a){ seen[o]=a; nw=true; } if(nw){ subs.items.push_back(teachers+w); used[w]=1; } } subs.ends.push_back(subs.items.size()); }
 for(u32 a=0;a<acts;a++){ EACH(teachers_of,a,t) all.items.push_back(t); EACH(subgroups_of,a,w) if(used[w]) all.items.push_back(teachers+w); all.ends.push_back(all.items.size()); }
 times.assign(acts,slots); moved.assign(acts,0); tried.assign(acts*slots,0); ranks.assign(acts,0); cells.assign(slots*people,acts); costs.assign(people*days,0); week.assign(teachers,0); busy.assign(people*days,0); stuck=busy;
 perm.assign(slots,0); vt.assign(days,0); vs=vt; wdays=vt; wcosts.assign(days,0); limit_=2*acts; for(Level& l:levels){ l.starts.assign(slots,0); l.ends=l.starts; } }
int main(int argc,char** argv){
 if(argc<4) return 2; FILE* f=fopen(argv[1],"r"); long long x; if(!f) return 2; while(fscanf(f,"%lld",&x)==1) numbers.push_back(x); fclose(f);
 if(numbers.at(at_++)!=2) return 1; days=numbers[at_++];hours=numbers[at_++];acts=numbers[at_++];teachers=numbers[at_++];subgroups=numbers[at_++];slots=days*hours;
 rng.s10=numbers[at_++];rng.s11=numbers[at_++];rng.s12=numbers[at_++];rng.s20=numbers[at_++];rng.s21=numbers[at_++];rng.s22=numbers[at_++];
 order0=row(acts);duration=row(acts);teachers_of=lists(acts);subgroups_of=lists(acts);counted_of=lists(acts); size_t ng=numbers.at(at_++); groups=lists(ng);pairs=lists(acts); size_t np=pairs.items.size();
 pair_days=row(np);pair_weight=row(np);pair_joined=row(np);pair_group=row(np);not_allowed=row(size_t(acts)*slots);gap_weight=row(teachers);gap_limit=row(teachers);teacher_hours=row(teachers);is_counted=row(teachers);breaks=row(slots);teacher_off=row(size_t(teachers)*slots);
 u64 max_rounds=strtoull(argv[2],0,10); tries=strtoull(argv[3],0,10);
 auto start=std::chrono::steady_clock::now(); prepare();
 vector<u32> order=order0,kept,lost,ta(size_t(acts)*slots,acts),tt(size_t(acts)*slots,slots); size_t tat=0; for(u32 i=0;i<acts;i++) ranks[order[i]]=i;
 u32 next=0; bool late=false;
 while(next<acts){ if(rounds>=max_rounds){ late=true; break; } rounds++; for(u32 i=0;i<=next;i++) set_moved(order[i],0); undo_acts.clear(); undo_times.clear(); calls=0; u32 act=order[next]; set_moved(act,1);
  if(random_swap(0,act)){ next++; continue; }
  Level& m=levels[0]; kept.clear(); lost.clear(); auto b=m.conflicts.begin()+m.starts[fallback],e=m.conflicts.begin()+m.ends[fallback];
  for(u32 i=0;i<next;i++){ u32 a=order[i]; if(std::find(b,e,a)==e){ kept.push_back(a); continue; } tried[a*slots+times[a]]++; if(ta[tat]<acts) tried[ta[tat]*slots+tt[tat]]--; ta[tat]=a; tt[tat]=times[a]; if(++tat==ta.size()) tat=0; lost.push_back(a); }
  u32 n=0; for(u32 a:kept){ order[n]=a; ranks[a]=n++; } order[n]=act; ranks[act]=n++; for(u32 a:lost){ order[n]=a; ranks[a]=n++; }
  for(u32 a:lost) shift(a,slots); shift(act,fallback); next=kept.size()+1; }
 long long ns=std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now()-start).count();
 typedef unsigned long long L; if(late) printf("too long\n"); else printf("placed\n%llu %llu %llu\n",(L)rounds,(L)all_calls,(L)all_moves);
 printf("%llu %llu %llu %llu %llu %llu\n",(L)rng.s10,(L)rng.s11,(L)rng.s12,(L)rng.s20,(L)rng.s21,(L)rng.s22); if(!late){ for(u32 t:times) printf("%u ",t); printf("\n"); } fprintf(stderr,"%lld\n",ns); }
