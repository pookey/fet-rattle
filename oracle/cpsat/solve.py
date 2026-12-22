#!/usr/bin/env python3
"""Solves a .fet file with OR-Tools CP-SAT. Research prototype: docs/status/solver-research.md says what it is for.

  solve.py FILE.fet [--limit 60] [--workers 4] [--seed 1] [--objective] [--out TIMES.json] [--hint TIMES.json]

Constraints of 100% weight are met exactly. Those under 100% are left out at first; with --objective the solver goes on to break as few of
them as it can, in FET's own measure (weight times the number of breaks). Prints one line of JSON. Outcomes:
  solved      a timetable was found (check.py has FET itself confirm it)
  impossible  the solver proved that no timetable exists
  unknown     the time ran out
  unsupported the file uses something that isn't modelled here; nothing is ever skipped silently

Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.
"""
import argparse
import itertools
import json
import sys
import time
from collections import defaultdict

from ortools.sat.python import cp_model

from problem import Problem, Unsupported

HARD = 100.0


class Builder:
    def __init__(self, p, soft=True, rooms_exact=None, partial=False):
        self.p, self.m, self.soft, self.partial = p, cp_model.CpModel(), soft, partial
        self.cost = []          # (weight in hundredths of a conflict, literal or variable)
        self.D, self.H = p.D, p.H
        self.names = defaultdict(int)
        self.rooms_exact = rooms_exact
        self.build()

    # ---- helpers
    def bool(self, name="b"):
        return self.m.new_bool_var(name)

    def breaks(self, weight, expr, bound, top, times=1):
        """expr <= bound; under 100%, each unit above it costs weight, times the people it is broken for."""
        if weight >= HARD:
            self.m.add(expr <= bound)
        elif self.soft and weight > 0:
            e = self.m.new_int_var(0, top, "e")
            self.m.add(expr <= bound + e)
            self.cost.append((round(weight * 100) * times, e))

    def broken(self, weight, clauses):
        """Each clause is (sum, bound). All hold, or under 100% one unit of weight is paid for all together."""
        if weight >= HARD:
            for s, b in clauses:
                self.m.add(s <= b)
        elif self.soft and weight > 0:
            q = self.bool("q")
            for s, b in clauses:
                self.m.add(s <= b + q)
            self.cost.append((round(weight * 100), q))

    def one_each(self, ids):
        """ids without the activities whose variables another one of them already stands for."""
        return list({self.role[a]: a for a in ids}.values())

    def cover(self, a, d, h):
        """Literals of which one is true when activity a is running at (d, h)."""
        x = self.x[a]
        return [x[d, k] for k in range(h - self.p.acts[a].dur + 1, h + 1) if (d, k) in x]

    def on_day(self, a, d):
        key = (a, d)
        if key not in self._on:
            x = [v for (dd, _), v in self.x[a].items() if dd == d]
            self._on[key] = sum(x) if x else 0
        return self._on[key]

    def next_free(self, d, h):
        """The first hour from h on that isn't a break, or None."""
        return next((k for k in range(h, self.H) if (d, k) not in self.brk), None)

    # ---- the model
    def build(self):
        p, m = self.p, self.m
        self._on, self.members = {}, None
        self.group = defaultdict(list)
        for kind, w, e in p.time + p.space:
            self.group[kind].append((w, e))
        unknown = {k for k in self.group if k not in KNOWN}
        if unknown:
            raise Unsupported(", ".join(sorted(unknown)))
        for k in KNOWN_100:
            if any(w < HARD for w, _ in self.group[k]):
                raise Unsupported(k + " under 100%")
        self.room_options()
        self.domains()
        self.resources()
        self.activity_rules()
        self.rooms()
        if self.cost:
            m.minimize(sum(w * v for w, v in self.cost))

    def domains(self):
        p, D, H = self.p, self.D, self.H
        self.brk = set().union(*[p.slots(e, "Break_Time") for _, e in self.group["BreakTimes"]], set())
        self.t_na, self.s_na = defaultdict(set), defaultdict(set)
        for _, e in self.group["TeacherNotAvailableTimes"]:
            self.t_na[e.findtext("Teacher")] |= p.slots(e, "Not_Available_Time")
        for _, e in self.group["StudentsSetNotAvailableTimes"]:
            for s in p.sets[e.findtext("Students")]:
                self.s_na[s] |= p.slots(e, "Not_Available_Time")
        dom, self.prefer = {}, defaultdict(lambda: defaultdict(int))
        for a in p.acts.values():
            shut = self.brk.union(*[self.t_na[t] for t in a.teachers], *[self.s_na[s] for s in a.subs])
            dom[a.id] = {(d, h) for d in range(D) for h in range(H - a.dur + 1) if not any((d, h + k) in shut for k in range(a.dur))}

        def allow(w, acts, breaks):
            for a in acts:
                for t in list(dom[a.id]):
                    n = breaks(a, t)
                    if n and w >= HARD:
                        dom[a.id].discard(t)
                    elif n:
                        self.prefer[a.id][t] += round(w * 100) * n
        for k in ("ActivitiesPreferredStartingTimes", "ActivityPreferredStartingTimes", "SubactivitiesPreferredStartingTimes",
                  "ActivitiesPreferredTimeSlots", "ActivityPreferredTimeSlots", "SubactivitiesPreferredTimeSlots", "ActivityPreferredStartingTime"):
            for w, e in self.group[k]:
                acts = [p.acts[i] for i in p.ids(e)] if k.startswith("ActivityP") else p.matching(e)
                if k == "ActivityPreferredStartingTime":
                    d0, h0 = p.slot(e)
                    allow(w, acts, lambda a, t: (d0 is not None and t[0] != d0) or (h0 is not None and t[1] != h0))
                elif k.endswith("StartingTimes"):
                    s = p.slots(e, "Preferred_Starting_Time")
                    allow(w, acts, lambda a, t: t not in s)
                else:
                    s = p.slots(e, "Preferred_Time_Slot")
                    allow(w, acts, lambda a, t: sum((t[0], t[1] + i) not in s for i in range(a.dur)))
        # Activities that must start together share their variables.
        rep = {a: a for a in p.acts}

        def find(a):
            while rep[a] != a:
                a = rep[a]
            return a
        for w, e in self.group["ActivitiesSameStartingTime"]:
            if w >= HARD:
                ids = p.ids(e)
                for i in ids[1:]:
                    rep[find(i)] = find(ids[0])
        members = defaultdict(list)
        for a in p.acts:
            members[find(a)].append(a)
        # Groups that nothing tells apart (the lessons of one course) share variables too: v[t] says that one of the n starts at t. Without
        # this the solver has to rule out every order of the same lessons.
        same = defaultdict(list)
        for g, mem in members.items():
            same[tuple(sorted(self.signature(a, dom[a]) for a in mem))].append(g)
        self.x, self.role, self.courses, self.left = {}, {}, [], {}
        for gs in same.values():
            common = set.intersection(*[dom[a] for a in members[gs[0]]])
            v = {t: self.bool("x%d_%d_%d" % (gs[0], *t)) for t in sorted(common)}
            if self.partial:                                                      # lessons may stay unplaced, at a price
                left = self.m.new_int_var(0, len(gs), "left")
                self.m.add(sum(v.values()) + left == len(gs))
                self.left[len(self.courses)] = left
                self.cost.append((MISSING * sum(p.acts[a].dur for a in members[gs[0]]), left))
            elif len(gs) == 1:
                self.m.add_exactly_one(v.values()) if v else self.m.add_bool_or([])
            else:
                self.m.add(sum(v.values()) == len(gs)) if v else self.m.add_bool_or([])
            order = [sorted(members[g], key=lambda a: self.signature(a, dom[a])) for g in gs]
            for mem in order:
                for i, a in enumerate(mem):
                    self.x[a], self.role[a] = v, (len(self.courses), i)
            self.courses.append((v, order))
            if self.soft:
                for a in members[gs[0]]:
                    self.cost += [(c, v[t]) for t, c in self.prefer[a].items() if t in v]

    def signature(self, a, dom):
        """Two activities with the same signature can change places. One that a constraint picks out by itself gets a signature of its own."""
        p = self.p
        if self.members is None:
            self.members, self.alone = defaultdict(list), set()
            for n, (k, w, e) in enumerate(p.time + p.space):
                if k == "ActivitiesSameStartingTime" and w >= HARD:
                    continue
                if k in SET_RULES:
                    for i in p.ids(e):
                        self.members[i].append(n)
                elif k.startswith(("ActivitiesEnd", "ActivityEnds")):
                    self.alone.update(p.ids(e) if k.startswith("ActivityE") else [x.id for x in p.matching(e)])
                elif not k.startswith("ActivityPreferred"):
                    self.alone.update(p.ids(e), *[p.ids(e, t) for t in ("First_Activity_Id", "Second_Activity_Id", "Third_Activity_Id")])
        x = p.acts[a]
        if a in self.alone or not (x.teachers or x.subs) or not self.two_steps and any(
                len(o) > 1 or r is None or p.rooms[r].sets for o in [self.option.get(a, {})] for r in o):
            return ("alone", a)
        return ("like", repr((sorted(x.teachers), sorted(x.subs), x.dur, sorted(x.tags), sorted(dom), sorted(self.prefer[a].items()),
                              sorted(self.option.get(a, {}).items(), key=str), self.members[a])))

    def resources(self):
        """Teachers and subgroups: no clash, and every rule about their days. Subgroups with the same data are handled once."""
        p, D, H, g = self.p, self.D, self.H, self.group
        rules = {}

        def add(kind, who, w, *what):
            rules.setdefault((kind, who), []).append((w, *what))
        n = lambda e, tag: int(e.findtext(tag))                                    # noqa: E731
        interval = lambda e: (p.hourno[e.findtext("Interval_Start_Hour")],         # noqa: E731
                              p.hourno.get(e.findtext("Interval_End_Hour") or "", H))
        simple = {"MaxGapsPerWeek": "Max_Gaps", "MaxGapsPerDay": "Max_Gaps", "MaxHoursDaily": "Maximum_Hours_Daily",
                  "MaxHoursContinuously": "Maximum_Hours_Continuously", "MaxSpanPerDay": "Max_Span", "MaxDaysPerWeek": "Max_Days_Per_Week",
                  "MinDaysPerWeek": "Minimum_Days_Per_Week", "EarlyMaxBeginningsAtSecondHour": "Max_Beginnings_At_Second_Hour",
                  "MaxBuildingChangesPerDay": "Max_Building_Changes_Per_Day", "MaxBuildingChangesPerWeek": "Max_Building_Changes_Per_Week",
                  "MinGapsBetweenBuildingChanges": "Min_Gaps_Between_Building_Changes"}
        for prefix, kind in (("Teachers", "t"), ("Teacher", "t"), ("StudentsSet", "s"), ("Students", "s")):
            for k in list(g):
                if not k.startswith(prefix) or (prefix == "Students" and k.startswith("StudentsSet")):
                    continue
                rest = k[len(prefix):]
                for w, e in g[k]:
                    if prefix == "Teacher":
                        who = [e.findtext("Teacher")]
                    elif prefix == "StudentsSet":
                        who = p.sets[e.findtext("Students")]
                    else:
                        who = p.teachers if kind == "t" else p.subgroups
                    if rest in simple:
                        what = (rest, n(e, simple[rest]))
                    elif rest == "MinHoursDaily":
                        what = (rest, n(e, "Minimum_Hours_Daily"), (e.findtext("Allow_Empty_Days") or "true").strip() == "true")
                    elif rest == "IntervalMaxDaysPerWeek":
                        what = (rest, n(e, "Max_Days_Per_Week"), interval(e))
                    elif rest in ("ActivityTagMaxHoursDaily", "ActivityTagMaxHoursContinuously"):
                        what = (rest, n(e, "Maximum_Hours_Daily" if rest.endswith("Daily") else "Maximum_Hours_Continuously"),
                                e.findtext("Activity_Tag"))
                    else:
                        continue
                    for x in who:
                        if rest not in NEEDS_ALL or not p.gone.intersection(p.all_of(x)):
                            add(kind, x, w, *what)
        classes = defaultdict(int)
        for kind, of, na in (("t", p.of_teacher, self.t_na), ("s", p.of_sub, self.s_na)):
            for x in (p.teachers if kind == "t" else p.subgroups):
                r = frozenset(rules.get((kind, x), []))
                if of.get(x) or r:
                    classes[frozenset(of.get(x, [])), frozenset(na[x]) if r else None, r] += 1
        # No clash. A set of activities inside another one adds nothing.
        self.cliques = []
        for acts in sorted({c[0] for c in classes}, key=len, reverse=True):
            if len(acts) > 1 and not any(acts <= b for b in self.cliques):
                self.cliques.append(acts)
        for clique in self.cliques:
            acts = self.one_each(clique)
            for d in range(D):
                for h in range(H):
                    lits = [v for a in acts for v in self.cover(a, d, h)]
                    if len(lits) > 1:
                        self.m.add_at_most_one(lits) if len({v.index for v in lits}) == len(lits) else self.m.add(sum(lits) <= 1)
        self.building_rules = []
        for (acts, na, rs), count in classes.items():
            if rs:
                self.person(sorted(acts), na, rs, count)

    def person(self, acts, na, rules, count):
        D, H, p = self.D, self.H, self.p
        acts = self.one_each(acts)
        occ = {(d, h): sum([v for a in acts for v in self.cover(a, d, h)] or [0]) for d in range(D) for h in range(H)}
        some = {(d, h): any(self.cover(a, d, h) for a in acts) for d in range(D) for h in range(H)}
        if self.partial:                                                          # an unplaced lesson can still fill a gap, as in FET's search
            fill = {t: self.bool("fill") for t, any_ in some.items() if any_}
            for t, v in fill.items():
                self.m.add(occ[t] + v <= 1)
                occ[t] = occ[t] + v
            self.m.add(sum(fill.values()) <= sum(self.left[self.role[a][0]] * p.acts[a].dur for a in acts))
        by = defaultdict(list)
        for w, name, *what in rules:
            by[name].append((w, *what))
        least = lambda name: min(r[1] for r in by[name]) if by[name] else None     # noqa: E731
        active = {}

        def works(d):
            if d not in active:
                active[d] = v = self.bool("day")
                for h in range(H):
                    if some[d, h]:
                        self.m.add(occ[d, h] <= v)
                self.m.add(sum(occ[d, h] for h in range(H)) >= v)
            return active[d]
        if by["MinHoursDaily"]:
            low, empty = max(r[1] for r in by["MinHoursDaily"]), all(r[2] for r in by["MinHoursDaily"])
            for d in range(D):
                self.m.add(sum(occ[d, h] for h in range(H)) >= (low * works(d) if empty else low))
        if by["MaxDaysPerWeek"]:
            self.m.add(sum(works(d) for d in range(D)) <= least("MaxDaysPerWeek"))
        if by["MinDaysPerWeek"]:
            self.m.add(sum(works(d) for d in range(D)) >= max(r[1] for r in by["MinDaysPerWeek"]))
        for _, most, (h1, h2) in by["IntervalMaxDaysPerWeek"]:
            u = [self.bool("iv") for _ in range(D)]
            for d in range(D):
                for h in range(h1, h2):
                    if some[d, h]:
                        self.m.add(occ[d, h] <= u[d])
            self.m.add(sum(u) <= most)
        # First and last hours. begun: something at or before h. more: something at or after h.
        gw, gd, span = least("MaxGapsPerWeek"), least("MaxGapsPerDay"), least("MaxSpanPerDay")
        if gw is not None or gd is not None or span is not None:
            gaps = []
            for d in range(D):
                begun, more = [self.bool("bg") for _ in range(H)], [self.bool("mo") for _ in range(H)]
                for h in range(H):
                    self.m.add(occ[d, h] <= begun[h])
                    self.m.add(occ[d, h] <= more[h])
                    if h:
                        self.m.add_implication(begun[h - 1], begun[h])
                        self.m.add_implication(more[h], more[h - 1])
                    self.m.add(begun[h] <= sum(occ[d, k] for k in range(h + 1)))
                    self.m.add(more[h] <= sum(occ[d, k] for k in range(h, H)))
                if span is not None:
                    self.m.add(sum(begun) + sum(more) - H * begun[H - 1] <= span)
                today = []
                if gw is not None or gd is not None:
                    for h in range(1, H - 1):
                        if (d, h) not in self.brk and (d, h) not in na:
                            if gw == 0 or gd == 0:
                                self.m.add(begun[h] + more[h] - occ[d, h] <= 1)
                            else:
                                v = self.bool("gap")
                                self.m.add(begun[h] + more[h] - occ[d, h] <= 1 + v)
                                today.append(v)
                if gd is not None and today:
                    self.m.add(sum(today) <= gd)
                gaps += today
            if gw is not None and gaps:
                self.m.add(sum(gaps) <= gw)
        if by["EarlyMaxBeginningsAtSecondHour"]:
            late = []
            for d in range(D):
                free = [h for h in range(H) if (d, h) not in self.brk and (d, h) not in na]
                if len(free) > 1:
                    v = self.bool("late")
                    late.append(v)
                    for h in free[1:]:
                        if some[d, h]:
                            self.m.add(occ[d, h] <= occ[d, free[0]] + v)
                    for h in free[2:]:
                        if some[d, h]:
                            self.m.add(occ[d, h] <= occ[d, free[0]] + occ[d, free[1]])
            self.m.add(sum(late) <= least("EarlyMaxBeginningsAtSecondHour"))
        for name in ("MaxHoursDaily", "MaxHoursContinuously", "ActivityTagMaxHoursDaily", "ActivityTagMaxHoursContinuously"):
            for w, most, *tag in by[name]:
                o = occ
                if tag:
                    mine = [a for a in acts if tag[0] in p.acts[a].tags]
                    o = {(d, h): sum([v for a in mine for v in self.cover(a, d, h)] or [0]) for d in range(D) for h in range(H)}
                for d in range(D):
                    if name.endswith("Daily"):
                        if H > most:
                            self.broken_by(w, sum(o[d, h] for h in range(H)), most, H - most, count)
                    else:
                        for h in range(H - most):
                            self.breaks(w, sum(o[d, k] for k in range(h, h + most + 1)), most, 1, count)
        if any(by[k] for k in ("MaxBuildingChangesPerDay", "MaxBuildingChangesPerWeek", "MinGapsBetweenBuildingChanges")):
            self.building_rules.append((acts, least("MaxBuildingChangesPerDay"), least("MaxBuildingChangesPerWeek"),
                                        max([r[1] for r in by["MinGapsBetweenBuildingChanges"]] or [0])))

    def broken_by(self, w, expr, most, excess, times):
        """expr <= most, or one break however far above."""
        if w >= HARD:
            self.m.add(expr <= most)
        elif self.soft and w > 0:
            q = self.bool("q")
            self.m.add(expr <= most + excess * q)
            self.cost.append((round(w * 100) * times, q))

    def activity_rules(self):
        p, D, H, g, m = self.p, self.D, self.H, self.group, self.m
        dur = {i: a.dur for i, a in p.acts.items()}
        for w, e in g["MinDaysBetweenActivities"]:
            ids, md = p.ids(e), int(e.findtext("MinDays"))
            if len(ids) < 2 or md < 1:
                continue
            each = self.one_each(ids)
            if w >= HARD:
                for d in range(max(1, D - md + 1)):
                    m.add(sum(self.on_day(a, k) for a in each for k in range(d, min(D, d + md))) <= 1)
                continue
            if len(ids) > 2:
                for d in range(D):
                    m.add(sum(self.on_day(a, d) for a in each) <= 2)         # FET allows no third one, whatever the weight
            if (e.findtext("Consecutive_If_Same_Day") or "").strip() == "true":
                for a, b in itertools.product(each, repeat=2):
                    if a < b or a == b and len(ids) > len(each):
                        for (d, h), v in self.x[a].items():
                            for k in range(H):
                                if (d, k) in self.x[b] and k not in (h + dur[a], h - dur[b]) and (a != b or k > h):
                                    m.add_at_most_one(v, self.x[b][d, k]) if v.index != self.x[b][d, k].index else m.add(v == 0)
            for d in range(1 - md, D):
                win = [self.on_day(a, k) for a in each for k in range(max(d, 0), min(D, d + md))]
                self.breaks(w, sum(win), 1, len(ids) - 1)
        for w, e in g["MaxDaysBetweenActivities"]:
            for a, b in itertools.combinations(p.ids(e), 2):
                md = int(e.findtext("MaxDays"))
                self.broken(w, [(sum(self.on_day(i, d) for d in range(k + 1)) + sum(self.on_day(j, d) for d in range(k + md + 1, D)), 1)
                                for i, j in ((a, b), (b, a)) for k in range(D - md - 1)])
        for k in ("ActivitiesNotOverlapping", "MinGapsBetweenActivities"):
            for w, e in g[k]:
                ids, gap = self.one_each(p.ids(e)), int(e.findtext("MinGaps") or 0)
                for d in range(D):
                    for h in range(H):
                        lits = [self.x[a][d, s] for a in ids for s in range(h - dur[a] - gap + 1, h + 1) if (d, s) in self.x[a]]
                        if len(lits) > 1:
                            self.breaks(w, sum(lits), 1, len(ids))
        for w, e in g["ActivityTagsNotOverlapping"]:
            tags = [t.text for t in e.findall("Activity_Tag")]
            for d in range(D):
                for h in range(H):
                    use = []
                    for t in tags:
                        u, lits = self.bool("tag"), [c for a in p.acts.values() if t in a.tags for c in [sum(self.cover(a.id, d, h) or [0])]]
                        for c in lits:
                            m.add(c <= u)
                        use.append(u)
                    self.breaks(w, sum(use), 1, len(tags))
        for w, e in g["ActivitiesSameStartingTime"]:
            if w < HARD:
                self.same(w, p.ids(e), lambda a: self.x[a])
        for k, part in (("ActivitiesSameStartingDay", 0), ("ActivitiesSameStartingHour", 1)):
            for w, e in g[k]:
                def by_part(a):
                    out = defaultdict(list)
                    for t, v in self.x[a].items():
                        out[t[part]].append(v)
                    return {q: sum(v) for q, v in out.items()}
                self.same(w, p.ids(e), by_part)
        for w, e in g["TwoActivitiesConsecutive"]:
            a, b = (int(e.findtext(t)) for t in ("First_Activity_Id", "Second_Activity_Id"))
            if a in p.acts and b in p.acts:
                self.broken(w, [(v - self.x[b].get((d, self.next_free(d, h + dur[a])), 0), 0) for (d, h), v in self.x[a].items()])
        for k in ("TwoActivitiesGrouped", "ThreeActivitiesGrouped"):
            for w, e in g[k]:
                ids = [int(e.findtext(t)) for t in ("First_Activity_Id", "Second_Activity_Id", "Third_Activity_Id") if e.findtext(t)]
                if not all(i in p.acts for i in ids):
                    continue
                ways = defaultdict(list)
                chosen = []
                for order in itertools.permutations(ids):
                    for (d, h) in self.x[order[0]]:
                        at, now = [], h
                        for a in order:
                            if now is None or (d, now) not in self.x[a]:
                                break
                            at.append((a, (d, now)))
                            now = self.next_free(d, now + dur[a])
                        if len(at) == len(ids):
                            z = self.bool("z")
                            chosen.append(z)
                            for q in at:
                                ways[q].append(z)
                if w >= HARD:
                    m.add_exactly_one(chosen) if chosen else m.add_bool_or([])
                    for a in ids:
                        for t, v in self.x[a].items():
                            m.add(v == sum(ways[a, t] or [0]))
                elif self.soft:
                    q = self.bool("q")
                    m.add_exactly_one(chosen + [q])
                    self.cost.append((round(w * 100), q))
                    for a in ids:
                        for t, v in self.x[a].items():
                            if ways[a, t]:
                                m.add(sum(ways[a, t]) <= v)
        for w, e in g["TwoActivitiesOrdered"]:
            a, b = (int(e.findtext(t)) for t in ("First_Activity_Id", "Second_Activity_Id"))
            if a in p.acts and b in p.acts:
                self.broken(w, [(sum([v for (d, h), v in self.x[a].items() if d * H + h + dur[a] > t] or [0])
                                 + sum([v for (d, h), v in self.x[b].items() if d * H + h <= t] or [0]), 1) for t in range(D * H)])
        ends = [(w, a) for w, e in g["ActivityEndsStudentsDay"] for a in p.ids(e)]
        ends += [(w, a.id) for w, e in g["ActivitiesEndStudentsDay"] for a in p.matching(e)]
        whole = defaultdict(set)
        for s in p.subgroups:
            for a in p.of_sub.get(s, []):
                whole[a].add(frozenset(p.of_sub[s]))
        for w, a in ends:
            rows = []
            for acts in whole[a]:
                for d in range(D):
                    for h in range(H):
                        before = [v for (dd, k), v in self.x[a].items() if dd == d and k + dur[a] <= h]
                        after = [v for b in self.one_each(acts) if b != a for v in self.cover(b, d, h)]
                        if before and after:
                            rows.append((sum(before) + sum(after), 1))
            self.broken(w, rows)
        # Sets of activities and selected slots.
        chosen_slots = lambda e: sorted(p.slots(e, "Selected_Time_Slot"))           # noqa: E731
        for k in ("ActivitiesOccupyMaxTimeSlotsFromSelection", "ActivitiesOccupyMinTimeSlotsFromSelection"):
            for _, e in g[k]:
                if "Min" in k and p.takes_from(e):
                    continue
                ids, use = p.ids(e), []
                for d, h in chosen_slots(e):
                    u, c = self.bool("used"), [self.cover(a, d, h) for a in ids]
                    use.append(u)
                    if "Max" in k:
                        for lits in c:
                            if lits:
                                m.add(sum(lits) <= u)
                    else:
                        m.add(sum([v for lits in c for v in lits] or [0]) >= u)
                if "Max" in k:
                    m.add(sum(use) <= int(e.findtext("Max_Number_of_Occupied_Time_Slots")))
                else:
                    m.add(sum(use) >= int(e.findtext("Min_Number_of_Occupied_Time_Slots")))
        for _, e in g["ActivitiesMaxSimultaneousInSelectedTimeSlots"]:
            for d, h in chosen_slots(e):
                m.add(sum([v for a in self.one_each(p.ids(e)) for v in self.cover(a, d, h)] or [0]) <= int(e.findtext("Max_Number_of_Simultaneous_Activities")))
        for _, e in g["ActivitiesMinSimultaneousInSelectedTimeSlots"]:
            if p.takes_from(e):
                continue
            low, empty = int(e.findtext("Min_Number_of_Simultaneous_Activities")), (e.findtext("Allow_Empty_Slots") or "").strip() == "true"
            for d, h in chosen_slots(e):
                n = sum([v for a in self.one_each(p.ids(e)) for v in self.cover(a, d, h)] or [0])
                if empty:
                    u = self.bool("used")
                    m.add(n >= low * u)
                    m.add(n <= len(p.acts) * u)
                else:
                    m.add(n >= low)
        for _, e in g["MaxTotalActivitiesFromSetInSelectedTimeSlots"]:
            s = p.slots(e, "Selected_Time_Slot")
            hit = [v for a in self.one_each(p.ids(e)) for (d, h), v in self.x[a].items() if any((d, h + i) in s for i in range(dur[a]))]
            m.add(sum(hit or [0]) <= int(e.findtext("Max_Total_Number_of_Activities")))
        n = p.days_per_term
        in_term = lambda a, q: sum(self.on_day(a, d) for d in range(q * n, q * n + n))    # noqa: E731
        for _, e in g["ActivitiesMaxInATerm"]:
            for q in range(D // n):
                m.add(sum(in_term(a, q) for a in self.one_each(p.ids(e))) <= int(e.findtext("Max_Number_of_Activities_in_A_Term")))
        for _, e in g["ActivitiesOccupyMaxTerms"]:
            use = [self.bool("term") for _ in range(D // n)]
            for q, u in enumerate(use):
                for a in self.one_each(p.ids(e)):
                    for (d, _), v in self.x[a].items():
                        if d // n == q:
                            m.add_implication(v, u)
            m.add(sum(use) <= int(e.findtext("Max_Number_of_Occupied_Terms")))

    def same(self, w, ids, parts):
        """The parts (start, day or hour) are equal. Under 100% each pair that differs costs, as in FET."""
        if w >= HARD:
            first = parts(ids[0]) if ids else {}
            for b in ids[1:]:
                other = parts(b)
                for q in set(first) | set(other):
                    self.m.add(first.get(q, 0) == other.get(q, 0))
        elif self.soft and w > 0:
            ps = [parts(a) for a in ids]
            for one, two in itertools.combinations(ps, 2):
                self.broken(w, [(v - two.get(q, 0), 0) for q, v in one.items()])

    # ---- rooms
    def room_options(self):
        """Which rooms an activity may have. FET takes a room from the preferred rooms, else a home room, else (weights under 100%) none."""
        p, g = self.p, self.group
        hard, soft, home, real = {}, defaultdict(list), {}, {}
        for k in ("SubjectPreferredRoom", "SubjectPreferredRooms", "SubjectActivityTagPreferredRoom", "SubjectActivityTagPreferredRooms",
                  "ActivityTagPreferredRoom", "ActivityTagPreferredRooms", "ActivityPreferredRoom", "ActivityPreferredRooms"):
            for w, e in g[k]:
                s = {e.findtext("Room")} if e.find("Room") is not None else {r.text for r in e.findall("Preferred_Room")}
                for i in (p.ids(e) if k.startswith("ActivityP") else [a.id for a in p.matching(e)]):
                    if w >= HARD:
                        hard[i] = hard[i] & s if i in hard else set(s)
                        if e.findall("Real_Room"):
                            rr = {r.text for r in e.findall("Real_Room")}
                            real[i] = real[i] & rr if i in real else rr
                    else:
                        soft[i].append((w, s))
        for k in ("StudentsSetHomeRoom", "StudentsSetHomeRooms", "TeacherHomeRoom", "TeacherHomeRooms"):
            for w, e in g[k]:
                s = {e.findtext("Room")} if e.find("Room") is not None else {r.text for r in e.findall("Home_Room")}
                who = e.findtext("Students") or e.findtext("Teacher")
                for a in p.acts.values():
                    if (a.students if k.startswith("S") else a.teachers) == [who]:
                        w0, s0 = home.get(a.id, (0, s))
                        home[a.id] = (max(w, w0), s0 & s)
        self.option = {}                                                          # activity -> {room or None: cost}
        for a in p.acts.values():
            fits = lambda s: {r for r in s if p.rooms[r].capacity >= a.n}          # noqa: E731
            cost = lambda r: sum(round(w * 100) for w, s in soft[a.id] if r not in s)   # noqa: E731
            if a.id in hard:
                o = {r: cost(r) for r in fits(hard[a.id])}
            elif a.id in soft or a.id in home:
                o = {r: cost(r) for r in fits(set().union(*[s for _, s in soft[a.id]]) if soft[a.id] else set())}
                w, s = home.get(a.id, (0, set()))
                o.update({r: cost(r) for r in fits(s)})
                if w < HARD:
                    o[None] = cost(None) + round(w * 100)
            else:
                continue
            self.option[a.id] = o
        na = defaultdict(set)
        for _, e in g["RoomNotAvailableTimes"]:
            na[e.findtext("Room")] |= p.slots(e, "Not_Available_Time")
        self.na = na
        self.real = real
        identity = (g["ActivitiesOccupyMaxDifferentRooms"] or g["ActivitiesSameRoomIfConsecutive"] or g["RoomMaxActivitiesPerTeacher"]
                    or any(g[k] for k in g if "BuildingChanges" in k) or any(p.rooms[r].sets for o in self.option.values() for r in o if r))
        self.two_steps = not identity and not self.rooms_exact

    def rooms(self):
        p, na, real = self.p, self.na, self.real
        self.y, self.pick, usage = {}, {}, defaultdict(list)
        single = defaultdict(list)
        for i, o in self.option.items():
            if not o:
                self.m.add_bool_or([])                                            # no room is large enough or allowed
            if self.two_steps or (len(o) == 1 and not any(r and p.rooms[r].sets for r in o)):
                continue
            self.y[i] = {r: self.bool("y") for r in sorted(o, key=str)}
            self.m.add_exactly_one(self.y[i].values())
            if self.soft:
                self.cost += [(o[r], v) for r, v in self.y[i].items() if o[r]]
            for r, v in self.y[i].items():
                if r is None:
                    continue
                if p.rooms[r].sets is None:
                    usage[r].append((i, v))
                    continue
                taken = defaultdict(list)
                for n, s in enumerate(p.rooms[r].sets):
                    ok = [q for q in s if i not in real or q in real[i]]
                    ws = {q: self.bool("w") for q in ok}
                    self.m.add(sum(ws.values()) == v) if ws else self.m.add(v == 0)
                    for q, u in ws.items():
                        self.pick[i, r, n, q] = u
                        taken[q].append(u)
                for q, us in taken.items():
                    if len(us) > 1:
                        self.m.add_at_most_one(us)
                    u = us[0]
                    if len(us) > 1:
                        u = self.bool("wq")
                        self.m.add(sum(us) == u)
                    usage[q].append((i, u))
        for i, o in self.option.items():
            if i not in self.y and len(o) == 1 and None not in o:
                single[next(iter(o))].append(i)
        slots = [(d, h) for d in range(self.D) for h in range(self.H)]
        for r, acts in single.items():
            for d, h in slots:
                lits = [v for a in self.one_each(acts) for v in self.cover(a, d, h)]
                if lits and ((d, h) in na[r] or len(lits) > 1):
                    self.m.add(sum(lits) <= ((d, h) not in na[r]))
        start = {}
        for r, us in usage.items():
            iv = []
            for i, v in us:
                k = self.role[i][0]
                if k not in start:
                    start[k] = self.m.new_int_var(0, self.D * self.H, "start")
                    self.m.add(start[k] == sum((d * self.H + h) * x for (d, h), x in self.x[i].items()))
                iv.append(self.m.new_optional_fixed_size_interval_var(start[k], p.acts[i].dur, v, "iv"))
            iv += [self.m.new_optional_fixed_size_interval_var(d * self.H + h, p.acts[i].dur, x, "iv")
                   for i in self.one_each(single.get(r, [])) for (d, h), x in self.x[i].items()]
            iv += [self.m.new_fixed_size_interval_var(d * self.H + h, 1, "na") for d, h in na[r] if (d, h) not in self.brk]
            self.m.add_no_overlap(iv)
        # At any slot, the activities confined to a set of rooms are no more than the rooms.
        plain = {i: frozenset(o) for i, o in self.option.items() if None not in o and not any(p.rooms[r].sets for r in o)}
        kinds = set(plain.values())
        for _ in range(2):
            if len(kinds) < 60:
                kinds |= {a | b for a, b in itertools.combinations(kinds, 2) if a & b}
        for s in kinds:
            if len(s) == 1:
                continue
            mine = self.one_each(i for i, o in plain.items() if o <= s)
            if len(mine) > 1:
                for d, h in slots:
                    lits = [v for a in mine for v in self.cover(a, d, h)]
                    if lits:
                        self.m.add(sum(lits) <= sum((d, h) not in na[r] for r in s))
        if not self.two_steps:
            self.room_rules()

    def in_room(self, a, r):
        if a in self.y:
            return self.y[a].get(r, 0)
        return int(set(self.option.get(a, ())) == {r})

    def room_rules(self):
        p, g, m, D, H = self.p, self.group, self.m, self.D, self.H
        for _, e in g["ActivitiesOccupyMaxDifferentRooms"]:
            ids, use = p.ids(e), []
            for r in {r for i in ids for r in self.option.get(i, ()) if r}:
                u = self.bool("room")
                use.append(u)
                for i in ids:
                    if r in self.option.get(i, ()):
                        m.add(self.in_room(i, r) <= u)
            m.add(sum(use or [0]) <= int(e.findtext("Max_Number_of_Different_Rooms")))
        for _, e in g["RoomMaxActivitiesPerTeacher"]:
            r, most, keep = e.findtext("Room"), int(e.findtext("Max_Activities_Per_Teacher")), true_text(e, "Keep_Same_Room_In_A_Building")
            near = [q.name for q in p.rooms.values() if q.building and q.building == p.rooms[r].building and q.name != r]
            for acts in p.of_teacher.values():
                can = [a for a in acts if r in self.option.get(a, ())]
                if not can:
                    continue
                m.add(sum(self.in_room(a, r) for a in can) <= most)
                if keep:
                    u = self.bool("keep")
                    for a in can:
                        m.add(self.in_room(a, r) <= u)
                    for a in acts:
                        there = [self.in_room(a, q) for q in near if q in self.option.get(a, ())]
                        if there:
                            m.add(sum(there) + u <= 1)
        for _, e in g["ActivitiesSameRoomIfConsecutive"]:
            for a, b in itertools.permutations([i for i in p.ids(e) if self.option.get(i)], 2):
                adj = self.bool("adj")
                for (d, h), v in self.x[a].items():
                    if (d, h + p.acts[a].dur) in self.x[b]:
                        m.add(v + self.x[b][d, h + p.acts[a].dur] <= 1 + adj)
                for r in self.option[a]:
                    if r is not None:
                        m.add(self.in_room(a, r) + adj <= 1 + self.in_room(b, r) + self.in_room(b, None))
        # Buildings. at[a, b]: activity a's start literals, kept only if its room is in building b.
        memo = {}

        def at(a):
            if a not in memo:
                bs = {p.rooms[r].building if r else "" for r in self.option.get(a, {None: 0})}
                if len(bs) == 1:
                    memo[a] = {b: self.x[a] for b in bs}
                else:
                    memo[a] = {b: {t: self.bool("xb") for t in self.x[a]} for b in bs}
                    for t, v in self.x[a].items():
                        m.add(sum(q[t] for q in memo[a].values()) == v)
                    for b, q in memo[a].items():
                        m.add(sum(q.values()) == sum(self.in_room(a, r) for r in self.option[a] if (p.rooms[r].building if r else "") == b))
            return memo[a]
        for acts, per_day, per_week, gap in self.building_rules:                  # acts: one for each course already
            bs = sorted({b for a in acts for b in at(a) if b})
            if len(bs) < 2:
                continue
            here = {(b, d, h): sum([at(a)[b][d, k] for a in acts if b in at(a) for k in range(h - p.acts[a].dur + 1, h + 1) if (d, k) in at(a)[b]] or [0])
                    for b in bs for d in range(D) for h in range(H)}
            if gap:
                for d in range(D):
                    for h in range(H):
                        for k in range(h + 1, min(H, h + gap + 1)):
                            for b in bs:
                                m.add(here[b, d, h] + sum(here[c, d, k] for c in bs if c != b) <= 1)
            if per_day is not None or per_week is not None:
                changes = []
                for d in range(D):
                    now, today = {(b, h): self.bool("cur") for b in bs for h in range(H)}, []
                    for h in range(H):
                        m.add_exactly_one(now[b, h] for b in bs)
                        for b in bs:
                            m.add(here[b, d, h] <= now[b, h])
                        if h:
                            v = self.bool("move")
                            today.append(v)
                            for b in bs:
                                m.add(now[b, h] - now[b, h - 1] <= v)
                    if per_day is not None:
                        m.add(sum(today) <= per_day)
                    changes += today
                if per_week is not None:
                    m.add(sum(changes) <= per_week)

    # ---- results
    def times(self, s):
        return {a: t for v, order in self.courses for t, mem in zip((t for t, q in v.items() if s.value(q)), order) for a in mem}

    def chosen_rooms(self, s, times):
        """activity -> (room, real rooms), or None when no assignment exists for these times."""
        if self.two_steps:
            return assign_rooms(self, times)
        out = {}
        for i, o in self.option.items():
            r = next(r for r, v in self.y[i].items() if s.value(v)) if i in self.y else next(iter(o))
            if r is not None:
                out[i] = (r, [q for (a, rr, n, q), u in self.pick.items() if a == i and rr == r and s.value(u)])
        return out


def true_text(e, tag):
    return (e.findtext(tag) or "").strip() == "true"


def assign_rooms(b, times):
    """Rooms for fixed times: a small problem, solved exactly, with the least cost."""
    m, p = cp_model.CpModel(), b.p
    y, busy, cost = {}, defaultdict(list), []
    for i, o in b.option.items():
        d, h = times[i]
        ks = [(d, h + k) for k in range(p.acts[i].dur)]
        y[i] = {r: m.new_bool_var("y") for r in o if r is None or not any(k in b.na[r] for k in ks)}
        m.add_exactly_one(y[i].values()) if y[i] else m.add_bool_or([])
        for r, v in y[i].items():
            cost.append(o[r] * v)
            if r is not None:
                for k in ks:
                    busy[r, k].append(v)
    for vs in busy.values():
        m.add_at_most_one(vs)
    m.minimize(sum(cost))
    s = cp_model.CpSolver()
    s.parameters.num_workers, s.parameters.max_time_in_seconds = 1, 10
    if s.solve(m) not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None
    return {i: (r, []) for i, vs in y.items() for r, v in vs.items() if r is not None and s.value(v)}


MISSING = 100000                                                                  # cost of one unplaced hour, against 9500 for one break of a 95% constraint
SET_RULES = set("""MinDaysBetweenActivities MinGapsBetweenActivities ActivitiesNotOverlapping ActivitiesOccupyMaxTimeSlotsFromSelection
ActivitiesOccupyMinTimeSlotsFromSelection ActivitiesMaxSimultaneousInSelectedTimeSlots ActivitiesMinSimultaneousInSelectedTimeSlots
MaxTotalActivitiesFromSetInSelectedTimeSlots ActivitiesMaxInATerm ActivitiesOccupyMaxTerms ActivitiesOccupyMaxDifferentRooms
ActivitiesSameRoomIfConsecutive""".split())                                       # their activities are interchangeable
# Rules that can fail for want of a lesson. explain.py takes lessons away, and these then say nothing about the whole problem.
NEEDS_ALL = {"MinHoursDaily", "MinDaysPerWeek", "MaxGapsPerWeek", "MaxGapsPerDay", "EarlyMaxBeginningsAtSecondHour"}
PERSON = ("MaxGapsPerWeek MaxGapsPerDay MaxHoursDaily MaxHoursContinuously MaxSpanPerDay MaxDaysPerWeek MinDaysPerWeek MinHoursDaily "
          "IntervalMaxDaysPerWeek ActivityTagMaxHoursDaily ActivityTagMaxHoursContinuously MaxBuildingChangesPerDay "
          "MaxBuildingChangesPerWeek MinGapsBetweenBuildingChanges").split()
KNOWN = set("""BasicCompulsoryTime BasicCompulsorySpace BreakTimes TeacherNotAvailableTimes StudentsSetNotAvailableTimes
RoomNotAvailableTimes StudentsEarlyMaxBeginningsAtSecondHour StudentsSetEarlyMaxBeginningsAtSecondHour
ActivityPreferredStartingTime ActivityPreferredStartingTimes ActivityPreferredTimeSlots ActivitiesPreferredStartingTimes
ActivitiesPreferredTimeSlots SubactivitiesPreferredStartingTimes SubactivitiesPreferredTimeSlots
MinDaysBetweenActivities MaxDaysBetweenActivities MinGapsBetweenActivities ActivitiesNotOverlapping ActivityTagsNotOverlapping
ActivitiesSameStartingTime ActivitiesSameStartingDay ActivitiesSameStartingHour TwoActivitiesConsecutive TwoActivitiesGrouped
ThreeActivitiesGrouped TwoActivitiesOrdered ActivityEndsStudentsDay ActivitiesEndStudentsDay
ActivitiesOccupyMaxTimeSlotsFromSelection ActivitiesOccupyMinTimeSlotsFromSelection ActivitiesMaxSimultaneousInSelectedTimeSlots
ActivitiesMinSimultaneousInSelectedTimeSlots MaxTotalActivitiesFromSetInSelectedTimeSlots ActivitiesMaxInATerm ActivitiesOccupyMaxTerms
SubjectPreferredRoom SubjectPreferredRooms SubjectActivityTagPreferredRoom SubjectActivityTagPreferredRooms ActivityTagPreferredRoom
ActivityTagPreferredRooms ActivityPreferredRoom ActivityPreferredRooms StudentsSetHomeRoom StudentsSetHomeRooms TeacherHomeRoom
TeacherHomeRooms ActivitiesOccupyMaxDifferentRooms ActivitiesSameRoomIfConsecutive RoomMaxActivitiesPerTeacher""".split())
KNOWN |= {p + k for p in ("Teacher", "Teachers", "StudentsSet", "Students") for k in PERSON}
KNOWN_100 = ["RoomNotAvailableTimes"]                                             # modelled only at 100%, though FET takes any weight


class Watch(cp_model.CpSolverSolutionCallback):
    """Notes when each better timetable came."""
    def __init__(self, t0, builder):
        super().__init__()
        self.t0, self.b, self.found, self.best = t0, builder, [], None

    def on_solution_callback(self):
        self.found.append((round(time.monotonic() - self.t0, 2), round(self.objective_value / 10000, 2)))
        if self.b.partial and any(self.value(v) for v in self.b.left.values()):
            return
        self.best = self.b.times(self)
        if self.b.partial:
            self.stop_search()
        self.rooms = None if self.b.two_steps else self.b.chosen_rooms(self, self.best)


def solve(path, limit=60, workers=4, seed=1, objective=False, hint=None, fix=None, log=False, partial=False):
    """Returns the result as a dict. hint: {activity: (day, hour)} to start from. fix: the same, but binding (for tests)."""
    t0 = time.monotonic()
    p = Problem(path)
    out = {"activities": len(p.acts), "slots": p.D * p.H}
    exact = False
    while True:
        b = Builder(p, soft=objective, rooms_exact=exact, partial=partial)
        out["build_s"] = round(time.monotonic() - t0, 2)
        for v, order in b.courses:
            for given, binding in ((hint, False), (fix, True)):
                at = {given[mem[0]] for mem in order if mem[0] in given} if given else ()
                for t in at if binding else ():
                    b.m.add(v[t] == 1) if t in v else b.m.add_bool_or([])
                if at and not binding:
                    for t, q in v.items():
                        b.m.add_hint(q, t in at)
        s = cp_model.CpSolver()
        s.parameters.num_workers, s.parameters.random_seed, s.parameters.log_search_progress = workers, seed, log
        if workers == 1:
            s.parameters.linearization_level = 0                                  # far more conflicts a second on these problems
        s.parameters.max_time_in_seconds = max(1.0, limit - (time.monotonic() - t0))
        watch = Watch(t0, b)
        status = s.solve(b.m, watch)
        if status == cp_model.INFEASIBLE:
            out["outcome"] = "impossible"
        elif partial and watch.best is None:
            out["outcome"] = "impossible" if status == cp_model.OPTIMAL else "unknown"
            out["found"], out["bound"] = watch.found[-3:], round(s.best_objective_bound / 10000, 2)
        elif status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            rooms = watch.rooms if not b.two_steps else b.chosen_rooms(s, watch.best)
            if rooms is None and not exact and time.monotonic() - t0 < limit:
                exact, hint = True, watch.best                                    # the times had no room assignment: model the rooms fully
                continue
            out["outcome"] = "solved" if rooms is not None else "unknown"
            if rooms is not None:
                out["placed"] = {a: [*t, *(rooms.get(a) or (None, []))] for a, t in watch.best.items()}
                out["found"], out["optimal"] = watch.found, status == cp_model.OPTIMAL
        elif status == cp_model.MODEL_INVALID:
            raise RuntimeError(b.m.validate())
        else:
            out["outcome"] = "unknown"
        break
    out["exact_rooms"], out["seconds"] = exact, round(time.monotonic() - t0, 2)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--limit", type=float, default=60)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--objective", action="store_true")
    ap.add_argument("--out")
    ap.add_argument("--hint")
    ap.add_argument("--partial", action="store_true", help="place as much as possible, starting from --hint, until everything is placed")
    ap.add_argument("--log", action="store_true")
    a = ap.parse_args()
    read = lambda f: {int(k): tuple(v[:2]) for k, v in json.load(open(f)).items()} if f else None   # noqa: E731
    try:
        r = solve(a.file, a.limit, a.workers, a.seed, a.objective, read(a.hint), None, a.log, a.partial)
    except Unsupported as e:
        r = {"outcome": "unsupported", "why": str(e)}
    placed = r.pop("placed", None)
    if a.out and placed:
        json.dump(placed, open(a.out, "w"))
    print(json.dumps(r))
    return 0


if __name__ == "__main__":
    sys.exit(main())
