// The check for impossible timetables: reading its answers, when it ends, and its limits. The solver itself is tested by
// oracle/cpsat/check_why.py; here a small shell script stands in for it.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { proveSeconds, readFinding, startCheck, type CheckRequest } from "../src/engine/possible.js";
import { contextOf } from "../src/translator/describe.js";
import { emptyModel, type Constraint, type FetModel } from "../src/translator/model.js";
import { plainly } from "../src/translator/plainly.js";
import { endCheck } from "../src/worker/main.js";

const c = (type: string, values: Constraint["values"], weight = 100): Constraint => ({ type, weight, active: true, comments: "", values });
const all = Array.from({ length: 5 }, (_, day) => Array.from({ length: 12 }, (_, hour) => ({ day, hour }))).flat();
const act = (id: number) => ({ id, subject: "Maths", teachers: ["T1"], students: ["9A"], tags: [], duration: 1, totalDuration: 1, groupId: 0, number: null, active: true, comments: "" });
const model: FetModel = {
  ...emptyModel(),
  activities: [act(1), act(2), act(3)] as FetModel["activities"],
  timeConstraints: [c("BasicCompulsoryTime", {}), c("TeacherNotAvailableTimes", { Teacher: "T1", Slots: all.filter((s) => s.day > 0) }), c("MinDaysBetweenActivities", { ConsecutiveIfSameDay: true, ActivityIds: [1, 2, 3], MinDays: 1 }, 95)],
};
const RESULT = JSON.stringify({ outcome: "impossible", rules: [{ part: "time", index: 2, type: "MinDaysBetweenActivities" }], activities: [1, 2, 3], smallest: true });

let dir: string;
beforeAll(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "possible-test-"))));
afterAll(() => rmSync(dir, { recursive: true }));
const start = (script: string, more: Partial<CheckRequest> = {}) => startCheck({ fet: "<fet/>", model, workDir: dir, timeLimitSeconds: 30, command: ["sh", "-c", script], delaySeconds: 0, ...more });

describe("rules in words", () => {
  const say = (k: Constraint) => plainly(contextOf(model), k);
  it("says when someone is there, or how much", () => {
    expect(say(model.timeConstraints[1])).toBe("T1 is only available at 12 of the week's 60 times, on 1 day.");
    expect(say(c("TeacherNotAvailableTimes", { Teacher: "T1", Slots: all }))).toBe("T1 is never available.");
    expect(say(c("TeacherNotAvailableTimes", { Teacher: "T1", Slots: all.slice(2) }))).toBe("T1 is only available at D1 H1 and D1 H2.");
    expect(say(c("StudentsSetNotAvailableTimes", { Students: "9A", Slots: all.slice(0, 1) }))).toBe("9A is not available at D1 H1.");
  });
  it("tells a strict spread from a looser one", () => {
    expect(say(model.timeConstraints[2])).toMatch(/1, 2 and 3 .* at most two of them on the same day, and only back to back/);
    expect(say({ ...model.timeConstraints[2], weight: 100 })).toBe("Activities 1, 2 and 3 must all be on different days.");
  });
  it("uses FET's own description for the rest", () => {
    expect(say(c("TeacherMaxHoursDaily", { Teacher: "T1", MaxHoursDaily: 3 }))).toMatch(/Teacher=T1 · .*3/);
  });
});

describe("the check's answer", () => {
  it("names the rules of the model", () => {
    const f = readFinding(RESULT, model);
    expect(f).toMatchObject({ outcome: "impossible", activities: [1, 2, 3], smallest: true });
    expect(f.rules![0].text).toMatch(/Activities 1, 2 and 3/);
  });
  it("is refused when it points at another rule than it names", () => {
    expect(() => readFinding(RESULT.replace('"index":2', '"index":1'), model)).toThrow(/TeacherNotAvailableTimes/);
  });
  it("is dropped when FET could place what it called impossible", () => {
    expect(readFinding('{"outcome":"disagreed"}', model).outcome).toBe("failed");
  });
});

describe("running it", () => {
  it("gives the finding", async () => {
    const k = start(`echo '{"stage": "proved"}'; echo '${RESULT}'`);
    await k.done;
    expect(k.proved()).toBe(true);
    expect(k.finding()!.outcome).toBe("impossible");
  });
  it("reports a crash and a missing program as failed, not as a finding", async () => {
    for (const k of [start("echo oops >&2; exit 3"), start("", { command: ["/no/such/program"] })]) {
      await k.done;
      expect(k.finding()!.outcome).toBe("failed");
    }
  });
  it.runIf(process.platform === "linux")("ends when it uses too much memory", async () => {
    const k = start("sleep 30", { memoryMb: 0.1 });
    await k.done;
    expect(k.finding()).toEqual({ outcome: "failed", why: "it needed too much memory for this timetable" });
  });
  it("isn't started when FET is done first, and is off without a program", async () => {
    const k = start(`echo '${RESULT}'`, { delaySeconds: 60 });
    k.stop();
    await k.done;
    expect(k.finding()).toBeNull();
    expect(start("", { command: [] }).finding()).toBeNull();
  });
  it("never looks for a proof for more than a quarter of a long run", () => {
    expect([30, 120, 600].map(proveSeconds)).toEqual([8, 30, 30]);
  });
});

describe("when FET ends", () => {
  const no = () => false;
  it("a timetable from FET wins over the check", async () => {
    const k = start(`echo '${RESULT}'`);
    await k.done;
    expect(await endCheck(k, "solved", no, () => {})).toBeNull();
  });
  it("after a time-out the check gets the rest of its time", async () => {
    let reports = 0;
    const f = await endCheck(start(`sleep 1.5; echo '${RESULT}'`), "timed out", no, () => reports++);
    expect(f!.outcome).toBe("impossible");
    expect(reports).toBeGreaterThan(0);
  });
  it("Stop ends the check too", async () => {
    const t0 = Date.now();
    expect(await endCheck(start("sleep 30"), "timed out", () => true, () => {})).toBeNull();
    expect(await endCheck(start("sleep 30"), "interrupted", no, () => {})).toBeNull();
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
