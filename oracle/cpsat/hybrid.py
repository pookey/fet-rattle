#!/usr/bin/env python3
"""FET and CP-SAT together. Research prototype: docs/status/solver-research.md.

  hybrid.py FILE.fet --fet FET-CL [--limit 60] [--start 10] [--workers 4] [--seed 1] [--out TIMES.json]

1. FET runs with several seeds at once for --start seconds. If one finishes, that is the answer.
2. Otherwise the fullest timetable among them is repaired: free the lessons around one that isn't placed, keep the rest, let CP-SAT place as
   much as it can in that piece, and repeat ("fix and optimize", the method behind the best results on the school timetabling benchmark).
   Half of the processors do that. FET goes on searching in the others, since either may finish first.

Prints one line of JSON. The timetable is to be confirmed by check.py, like any other.
Derived from FET by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.
"""
import argparse
import glob
import json
import multiprocessing as mp
import os
import random
import shutil
import signal
import subprocess
import sys
import tempfile
import time

from ortools.sat.python import cp_model

from accepts import fets_timetable
from problem import Problem, Unsupported
from solve import Builder


class Repair:
    """One process's copy of the model, in which lessons may stay unplaced."""

    def __init__(self, path, seed):
        self.p = Problem(path)
        self.b = Builder(self.p, soft=True, partial=True)
        self.r, self.size = random.Random(seed), 40
        b = self.b
        self.vars = [{t: v.index for t, v in vs.items()} for vs, _ in b.courses]
        pb = b.m.proto.objective
        self.price = list(zip(pb.vars, pb.coeffs))
        self.need = [len(order) for _, order in b.courses]
        self.hours = [sum(self.p.acts[a].dur for a in order[0]) for _, order in b.courses]
        self.who = []                                                             # the people of each course
        for _, order in b.courses:
            acts = [self.p.acts[a] for a in order[0]]
            self.who.append({("t", t) for a in acts for t in a.teachers} | set().union(*[a.subs for a in acts]))
        self.left = [b.left[c].index for c in range(len(b.courses))]
        self.tried = [0] * len(self.need)                                         # how often each course was the one left out
        self.of = {}
        for c, w in enumerate(self.who):
            for x in w:
                self.of.setdefault(x, []).append(c)

    def missing(self, state):
        return sum((n - len(s)) * h for n, s, h in zip(self.need, state, self.hours))

    def start(self, got):
        """As much of FET's unfinished timetable as the model accepts. state: the start times of each course."""
        at = [{got[mem[0]][0] for mem in order if mem[0] in got} for _, order in self.b.courses]
        return self.solve([set() for _ in at], set(range(len(at))), 10, only=at) or ([set() for _ in at], 10 ** 12)

    def solve(self, state, free, limit, only=None, days=None):
        m = self.b.m.clone()
        pb = m.proto
        fixed0, fixed1 = [], []
        for c, vs in enumerate(self.vars):
            for t, i in vs.items():
                if only is not None:
                    if t not in only[c]:
                        fixed0.append(i)
                elif c not in free or (days is not None and t[0] not in days and len(state[c]) == self.need[c]):
                    (fixed1 if t in state[c] else fixed0).append(i)
        for ids, v in ((fixed0, 0), (fixed1, 1)):
            for i in ids:
                d = pb.variables[i].domain
                d[0] = v                                                          # a yes/no variable has the two bounds [0, 1]
                d[1] = v
        if only is None:                                                          # random costs far below one lesson, to move sideways
            for c in free:
                for t, i in self.vars[c].items():
                    pb.objective.vars.append(i)
                    pb.objective.coeffs.append(self.r.randrange(200))
            # A course that keeps being left out costs more, up to 1.9 lessons, so that another gives way for it. That moves the hole about
            # instead of trying the same spot again.
            for c in free:
                pb.objective.vars.append(self.left[c])
                pb.objective.coeffs.append(min(90000, 15000 * self.tried[c] + self.r.randrange(5000)))
        m.clear_hints()
        for c, vs in enumerate(self.vars):
            for t, i in vs.items():
                pb.solution_hint.vars.append(i)
                pb.solution_hint.values.append(int(t in (only or state)[c]))
        s = cp_model.CpSolver()
        s.parameters.absolute_gap_limit = 2000
        s.parameters.num_workers, s.parameters.max_time_in_seconds = 1, limit
        s.parameters.random_seed = self.r.randrange(1 << 30)
        s.parameters.linearization_level = 1
        st = s.solve(m)
        self.quick = st == cp_model.OPTIMAL or st == cp_model.INFEASIBLE
        if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return None
        val = s.response_proto.solution
        return [{t for t, i in vs.items() if val[i]} for vs in self.vars], sum(k * val[i] for i, k in self.price)

    def step(self, state, cost):
        """One repair. Returns (state, cost) with no more missing than before and at most a little dearer, or None."""
        open_ = [c for c, s in enumerate(state) if len(s) < self.need[c]]
        c0 = self.r.choice(open_) if open_ else self.r.randrange(len(state))
        free, days = {c0}, None
        self.tried[c0] += 1
        kind = self.r.random()
        if kind < 0.3:                                                            # whole days
            n = 2 if self.p.D > 2 else 1
            days = set(self.r.sample(range(self.p.D), min(self.p.D, n + (self.size > 80))))
            free = set(range(len(state)))
        else:                                                                     # the people of the lesson, then people they meet
            people, seen = list(self.who[c0]), set()
            self.r.shuffle(people)
            while people and len(free) < self.size:
                x = people.pop(0)
                if x in seen:
                    continue
                seen.add(x)
                for c in self.of[x]:
                    if c not in free:
                        free.add(c)
                        more = list(self.who[c] - seen)
                        self.r.shuffle(more)
                        people += more[:2]
                if kind < 0.65:
                    self.r.shuffle(people)
        new = self.solve(state, free, 1, days=days)
        self.size = min(400, self.size * 1.05) if self.quick else max(15, self.size * 0.9)
        if max(self.tried) > 12:
            self.tried = [n // 2 for n in self.tried]
        if new and (self.missing(new[0]) < self.missing(state)
                    or self.missing(new[0]) == self.missing(state) and new[1] <= cost + (20000 if open_ else 0)):
            return new
        return None


def worker(path, seed, inbox, outbox):
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    rep = Repair(path, seed)
    outbox.put(("ready", None, seed))
    state = None
    while True:
        while state is None or not inbox.empty():
            kind, what = inbox.get()
            state, cost = rep.start(what) if kind == "fet" else what
            if kind == "fet":
                outbox.put(("state", (state, cost), rep.missing(state)))
        new = rep.step(state, cost)
        if new:
            state, cost = new
        outbox.put(("state" if new else "none", new, rep.missing(state)))


SEEDS = ("s10", "s11", "s12", "s20", "s21", "s22")


class Fet:
    """One run of fet-cl in the background."""
    def __init__(self, fet, path, limit, rng):
        self.d = tempfile.mkdtemp(prefix="hybrid-")
        self.log = open(self.d + "/log", "w")
        cmd = [fet, "--inputfile=" + path, "--outputdir=" + self.d + "/out", "--timelimitseconds=%d" % max(1, limit), "--htmllevel=0"]
        cmd += ["--randomseed%s=%d" % (s, rng.randrange(1, 4294944443)) for s in SEEDS]
        self.p = subprocess.Popen(cmd, stdout=self.log, stderr=subprocess.STDOUT)

    def text(self):
        return open(self.d + "/log", errors="replace").read()

    def result(self, p, part=""):
        """The timetable; part "-highest" for the fullest one of a run that was stopped."""
        for d in glob.glob(self.d + "/out/timetables/*" + part):
            got = {}
            for f in glob.glob(d + "/*_activities.xml"):
                got = fets_timetable(p, os.path.dirname(f))
            if got:
                return got
        return {}

    def close(self):
        if self.p.poll() is None:
            self.p.kill()
            self.p.wait()
        self.log.close()
        shutil.rmtree(self.d, ignore_errors=True)


def hybrid(path, fet, limit=60, start=10, workers=4, seed=1, repair_only=False, polish=0):
    t0, rng = time.monotonic(), random.Random(seed)
    clock = lambda: round(time.monotonic() - t0, 2)                               # noqa: E731
    out = {"outcome": "unknown", "by": None, "missing": []}
    on = 0 if repair_only else (workers + 1) // 2                                 # so many go on to the end, the others make room
    runs = [Fet(fet, path, limit if i < on else start, rng) for i in range(workers)]
    procs, placed = [], None

    def finished():
        for f in runs:
            if f.p.poll() is not None and "Generation successful" in f.text():
                return f
    try:
        p = None
        while clock() < start + 2 and (any(f.p.poll() is None for f in runs[on:])):
            if finished():
                break
            time.sleep(0.05)
        p = Problem(path)
        won = finished()
        if not won and clock() < limit:
            Builder(p, soft=False, partial=True)                                  # Unsupported shows here
            best = max((f.result(p, "-highest") for f in runs[on:]), key=len)
            out["fet_placed"] = [len(best), len(p.acts)]
            ctx, outbox = mp.get_context("fork"), mp.get_context("fork").Queue()
            inboxes = [ctx.Queue() for _ in range(workers - on)]
            for i, q in enumerate(inboxes):
                pr = ctx.Process(target=worker, args=(path, seed * 100 + i, q, outbox), daemon=True)
                pr.start()
                procs.append(pr)
                q.put(("fet", best))
            now, low, rounds, until = None, None, 0, limit
            while clock() < until:
                won = finished() if low is None or low[0] else None
                if won:
                    break
                try:
                    kind, state, miss = outbox.get(timeout=0.2)
                except Exception:                                                 # nothing new yet
                    continue
                rounds += kind != "ready"
                if kind == "state" and (low is None or (miss, state[1]) < low):
                    if low is None or miss < low[0]:
                        out["missing"].append([clock(), miss])
                        if miss == 0:
                            out["complete_s"], until = clock(), min(limit, clock() + polish)
                    better, low, now = low is None or miss < low[0] or miss == 0, (miss, state[1]), state
                    if better:
                        for q in inboxes:
                            q.put(("state", state))
            out["rounds"] = rounds
            if low and low[0] == 0:
                won = None
                b = Builder(p, soft=False, partial=True)
                times = {a: t for (_, order), s in zip(b.courses, now[0]) for t, mem in zip(sorted(s), order) for a in mem}
                placed = finish(path, times, seed)
                out.update(outcome="solved" if placed else "unknown", by="repair", why=None if placed else "no rooms for these times")
        if won:
            got = won.result(p) or {}
            placed = {a: (*t, r, []) for a, (t, r) in got.items()}
            out.update(outcome="solved", by="fet")
    finally:
        for pr in procs:
            pr.kill()
            pr.join()
        for f in runs:
            f.close()
    out["seconds"] = clock()
    if placed:
        out["placed"] = placed
    return out


def finish(path, times, seed):
    """Rooms for the finished times, from the full model."""
    from solve import solve
    r = solve(path, 20, 4, seed, fix=times)
    return r.get("placed")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--fet", required=True)
    ap.add_argument("--limit", type=float, default=60)
    ap.add_argument("--start", type=float, default=10)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--repair-only", action="store_true", help="FET stops after --start seconds")
    ap.add_argument("--polish", type=float, default=0, help="seconds for breaking fewer soft constraints once all is placed")
    ap.add_argument("--out")
    a = ap.parse_args()
    try:
        r = hybrid(a.file, a.fet, a.limit, a.start, a.workers, a.seed, a.repair_only, a.polish)
    except Unsupported as e:
        r = {"outcome": "unsupported", "why": str(e)}
    placed = r.pop("placed", None)
    if a.out and placed:
        json.dump(placed, open(a.out, "w"))
    print(json.dumps(r))


if __name__ == "__main__":
    sys.exit(main())
