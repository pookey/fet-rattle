// Finding a time for teachers to meet (src/edit/meeting.ts, web/src/pages/tt/Meeting.tsx) in a real browser against the running
// app (docker compose up): FET's small Danish example is generated, then teachers are chosen by hand and by subject. The number
// free at each time is checked against the generation's placements as the API gives them, counted here on their own. Then
// a time nobody can make, a longer meeting, a teacher made unavailable after the generation, and the copied list. Checked for
// accessibility (axe) in light and dark.
//   npx tsx e2e/meeting.ts [http://localhost:8080] [folder for screenshots]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const FILE = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples/FET-5-official/Denmark/small-school.fet");
const browser = await chromium.launch();
const errors: string[] = [];
const problems: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);

async function axe(page: Page, what: string) {
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => {
      localStorage.setItem("theme", s);
      (window as unknown as { __applyTheme: () => void }).__applyTheme();
    }, scheme);
    await page.waitForTimeout(500);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    checked++;
    for (const v of r.violations) problems.push(`${scheme} ${what}: ${v.id} (${v.impact}) ${v.help}; ${v.nodes.length} place(s), first: ${v.nodes[0]?.target.join(" ")}`);
  }
  await page.evaluate(() => {
    localStorage.removeItem("theme");
    (window as unknown as { __applyTheme: () => void }).__applyTheme();
  });
}

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `meeting-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  type P = { activityId: number; day: number | null; hour: number | null; room: string };
  type J = { id: string; state: string; result: { placements: P[] } | null };
  const job = async (id: string) => (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json()) as J;

  step("nothing to look in yet");
  await page.goto(url + "/meet");
  await page.getByText("No timetable to look in yet").waitFor();

  step("generate, and choose teachers");
  const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { headers: { origin: base }, data: { timeLimitSeconds: 30, seeds: [1, 2, 3, 4, 5, 6] } });
  const id = ((await r.json()) as { id: string }).id;
  let j = await job(id);
  for (let i = 0; i < 60 && j.state !== "finished" && j.state !== "failed"; i++) {
    await page.waitForTimeout(1000);
    j = await job(id);
  }
  if (!j.result) throw new Error(`the generation ${j.state}`);
  type M = { model: { hours: unknown[]; days: unknown[]; subjects: { name: string }[]; teachers: { name: string }[]; activities: { id: number; subject: string; teachers: string[]; duration: number }[]; timeConstraints: { type: string; values: { Teacher?: string; Slots?: { day: number; hour: number }[] } }[] } };
  const { model } = (await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/model?rev=1`)).json()) as M;
  const acts = new Map(model.activities.map((a) => [a.id, a]));
  const extra: { teacher: string; day: number; hour: number }[] = [];
  const isFree = (t: string, day: number, hour: number) =>
    !j.result!.placements.some((p) => p.day === day && p.hour! <= hour && hour < p.hour! + acts.get(p.activityId)!.duration && acts.get(p.activityId)!.teachers.includes(t)) &&
    !model.timeConstraints.some((c) => c.type === "TeacherNotAvailableTimes" && c.values.Teacher === t && c.values.Slots!.some((s) => s.day === day && s.hour === hour)) &&
    !extra.some((x) => x.teacher === t && x.day === day && x.hour === hour);
  const check = async (who: string[], length: number, what: string) => {
    const want: number[] = [];
    for (let h = 0; h + length <= model.hours.length; h++)
      for (let d = 0; d < model.days.length; d++) want.push(who.filter((t) => Array.from({ length }, (_, i) => isFree(t, d, h + i)).every(Boolean)).length);
    const got = await page.locator("[data-free]").evaluateAll((l) => l.map((e) => Number((e as HTMLElement).dataset.free)));
    if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${what}: the page has ${got.join(" ")} free, the placements ${want.join(" ")}`);
    return want;
  };
  await page.goto(url + "/meet");
  await page.getByText("Who is meeting?").waitFor();
  await axe(page, "nobody chosen");
  const names = model.teachers.map((t) => t.name);
  // Two teachers with a time in common, so that the page has something to suggest.
  const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b]));
  const pair = pairs.find(([a, b]) => model.hours.some((_, h) => isFree(a, 0, h) && isFree(b, 0, h)));
  if (!pair) throw new Error("no two teachers share a free time in this example");
  for (const n of pair) await page.getByRole("checkbox", { name: n, exact: true }).check();
  await page.getByRole("heading", { name: /^Both are free at/ }).waitFor();
  const want = await check(pair, 1, pair.join(" and "));
  const n = want.filter((x) => x === 2).length;
  await page.getByRole("heading", { name: `Both are free at ${n} ${n === 1 ? "time" : "times"}` }).waitFor();
  await page.locator("[data-best] button").first().click();
  if ((await page.locator("[data-opened] svg[aria-label=Free]").count()) !== 2) problems.push("the first time suggested doesn't show both free");
  await axe(page, "two teachers");
  if (process.argv[3]) await page.screenshot({ path: path.join(process.argv[3], "meeting-two.png"), fullPage: true });

  step("copy the list");
  await page.getByRole("button", { name: "Copy the list" }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  if (!text.startsWith(`Times to meet for ${pair.join(", ")}:`) || text.trim().split("\n").length !== n + 1) problems.push(`copied: ${text}`);

  step("a longer meeting");
  await page.getByLabel("How long").selectOption("2");
  await page.getByText("for 2 periods from each time").waitFor();
  await check(pair, 2, "two periods");
  await page.getByLabel("How long").selectOption("1");

  step("someone made unavailable after the generation");
  const at = want.indexOf(2);
  const slot = { day: at % model.days.length, hour: Math.floor(at / model.days.length) };
  const old = model.timeConstraints.find((c) => c.type === "TeacherNotAvailableTimes" && c.values.Teacher === pair[0])?.values.Slots ?? [];
  const e = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/edits`, {
    headers: { origin: base },
    data: { base: 1, edit: { op: "teacherTimes", teacher: pair[0], must: [...old, slot].map((s) => ({ ...s, reason: "" })), wish: [], wishWeight: 95, wishActive: true } },
  });
  if (!e.ok()) problems.push(`the edit was refused: ${await e.text()}`);
  extra.push({ teacher: pair[0], ...slot });
  await page.reload();
  await page.locator("[data-free]").first().waitFor();
  await check(pair, 1, "after the edit");

  step("everyone who teaches a subject, then all teachers");
  const subject = model.subjects.find((s) => new Set(model.activities.filter((a) => a.subject === s.name).flatMap((a) => a.teachers)).size > 1)?.name ?? model.activities[0].subject;
  const of = names.filter((t) => model.activities.some((a) => a.subject === subject && a.teachers.includes(t)));
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByLabel("Add teachers by subject or class").selectOption(`s:${subject}`);
  await page.getByText(`${of.length} chosen`).waitFor();
  await check(of, 1, `teachers of ${subject}`);
  await page.getByLabel("Add teachers by subject or class").selectOption("all");
  await page.getByText(`${names.length} chosen`).waitFor();
  const most = Math.max(...(await check(names, 1, "all teachers")));
  if (most > 0 && most < names.length) await page.getByRole("heading", { name: /^No time suits everyone/ }).waitFor();
  await page.locator("[data-free]").first().click();
  await axe(page, "all teachers");
  if (process.argv[3]) await page.screenshot({ path: path.join(process.argv[3], "meeting-all.png"), fullPage: true });
} catch (e) {
  problems.push("stopped: " + (e as Error).message.split("\n")[0]);
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser: " + e);
console.log(`${checked} accessibility checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("meeting: all checks passed");
