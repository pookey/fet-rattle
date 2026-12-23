// "Find a rule" in a real browser against the running app (docker compose up), on FET's small Danish example: a need described in
// other words than FET's; the couples' form, which must refuse a wrong choice and then write its constraints; a need whose
// constraint opens filled in, is refused while a choice is missing, and is then added; the same needs inside the "Add" dialog of
// the constraints; a link to one need; a question nothing answers. Then a generation: the couple must share no shift.
// Checked against the model the API gives, for accessibility (axe) in light and dark, and for no sideways scrolling on a phone.
//   npx tsx e2e/findrule.ts [http://localhost:8080] [folder for screenshots]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shots = process.argv[3];
const FILE = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples/FET-5-official/Denmark/small-school.fet");
const browser = await chromium.launch();
const errors: string[] = [];
const problems: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);

async function axe(page: Page, what: string) {
  if (shots) await page.screenshot({ path: `${shots}/${what.replaceAll(" ", "-")}.png` });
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

type C = { type: string; weight: number; values: Record<string, unknown> };
type M = { hours: { name: string }[]; days: unknown[]; teachers: { name: string }[]; subjects: { name: string }[]; activities: { id: number; teachers: string[]; tags: string[]; duration: number; active: boolean }[]; timeConstraints: C[] };

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `findrule-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  const api = `${base}/api/v1/orgs/${org}/timetables/${tt}`;
  const model = async () => ((await (await page.request.get(`${api}/model`)).json()) as { model: M }).model;
  const m0 = await model();
  // Two teachers with lessons, and none together.
  const busy = m0.teachers.map((t) => t.name).filter((t) => m0.activities.some((a) => a.active && a.teachers.includes(t)));
  const load = (t: string) => m0.activities.filter((a) => a.active && a.teachers.includes(t)).reduce((n, a) => n + a.duration, 0);
  const couple = busy.flatMap((a, i) => busy.slice(i + 1).map((b) => [a, b])).filter(([a, b]) => !m0.activities.some((x) => x.teachers.includes(a) && x.teachers.includes(b))).sort((x, y) => load(x[0]) + load(x[1]) - load(y[0]) - load(y[1]))[0];

  step("the page, and a need in other words than FET's");
  await page.getByRole("link", { name: "Find a rule" }).click();
  await page.getByRole("heading", { name: "What do you need?" }).waitFor();
  await axe(page, "find a rule");
  const box = page.getByRole("textbox", { name: "What do you need?" });
  await box.fill("husband and wife with small kids must not work the same shift");
  const first = page.locator("main li").first().getByRole("button").first();
  if (!/same shift/.test((await first.textContent()) ?? "")) problems.push(`the first need found is "${await first.textContent()}"`);
  await first.click();
  await axe(page, "a need");

  step("the couples' form");
  await page.locator("main li").getByRole("button", { name: "Set it up" }).click();
  let d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Add", exact: true }).click();
  await d.getByText("Choose at least two teachers").waitFor();
  for (const t of couple) await d.getByRole("checkbox", { name: t, exact: true }).check();
  await axe(page, "couples form");
  await d.getByRole("button", { name: "Add", exact: true }).click();
  await d.waitFor({ state: "detached" });
  await page.getByText("It counts from the next time you generate").waitFor();
  const m1 = await model();
  const apart = m1.timeConstraints.slice(m0.timeConstraints.length);
  if (apart.length !== 2 * m0.days.length || apart.some((c) => c.type !== "ActivitiesMaxActivityTagsFromSetInSelectedTimeSlots" || c.values.MaxTags !== 1)) problems.push(`the couples' form added ${apart.map((c) => c.type)}`);
  const cut = Math.min(...apart.flatMap((c) => c.values.Slots as { hour: number }[]).map((s) => s.hour).filter((h) => h > 0 && apart.some((c) => (c.values.Slots as { hour: number }[])[0].hour === h)));

  step("a need whose constraint opens filled in");
  await box.fill("give a teacher one day off a week");
  await page.getByRole("button", { name: /day off/i }).first().click();
  await page.getByRole("button", { name: "One teacher, or several" }).click();
  d = page.getByRole("dialog");
  await axe(page, "filled in rule");
  await d.getByLabel("Teacher", { exact: true }).first().selectOption(busy[0]);
  await d.getByRole("button", { name: "Add", exact: true }).click();
  await d.waitFor({ state: "detached" });
  const off = (await model()).timeConstraints.at(-1)!;
  if (off.type !== "TeacherMaxDaysPerWeek" || off.values.Teacher !== busy[0] || off.values.MaxDaysPerWeek !== Math.max(1, m0.days.length - 1)) problems.push(`the day off is ${JSON.stringify(off)}`);

  step("a rule with no lessons chosen is refused");
  await box.fill("two lessons at the same time");
  await page.locator("main li").getByRole("button", { name: /at the same time/ }).first().click();
  await page.locator("main li button.btn-secondary").first().click();
  d = page.getByRole("dialog");
  const n = (await model()).timeConstraints.length;
  await d.getByRole("button", { name: "Add", exact: true }).click();
  await d.getByText(/^Choose the activities/).waitFor();
  if ((await model()).timeConstraints.length !== n) problems.push("a constraint without lessons was added");
  await d.getByRole("button", { name: "Cancel" }).click();

  step("the same needs in the Add dialog");
  await page.goto(url + "/data/time-constraints");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Search kinds of constraint").fill("science at 9 in the morning not late");
  await d.getByText("In everyday words").waitFor();
  await axe(page, "add dialog");
  await page.keyboard.press("Escape");

  step("a link to one need, and nothing found");
  await page.goto(url + "/find-rule?need=students-gaps");
  await page.locator("#need-students-gaps").waitFor();
  await box.fill("zebra quantum pineapple");
  await page.getByText("Nothing here is close to that.").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await box.fill("couple");
  await page.locator("main li").first().getByRole("button").first().click();
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push("the page scrolls sideways on a phone");
  await axe(page, "phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  step(`a generation: ${couple.join(" and ")} share no shift`);
  const r = await page.request.post(`${api}/jobs`, { headers: { origin: base }, data: { timeLimitSeconds: 60, seeds: [1, 2, 3, 4, 5, 6] } });
  if (!r.ok()) problems.push(`starting a generation: ${r.status()} ${await r.text()}`);
  else {
    const id = ((await r.json()) as { id: string }).id;
    type Job = { state: string; outcome?: string; result?: { placements: { activityId: number; day: number | null; hour: number | null }[] } };
    let job: Job = { state: "queued" };
    for (let i = 0; i < 90 && job.state !== "finished" && job.state !== "failed"; i++) {
      await page.waitForTimeout(1000);
      job = (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json()) as Job;
    }
    if (job.outcome !== "solved") problems.push(`generation: ${job.state} ${job.outcome}`);
    const placed = (job.result?.placements ?? []).filter((p) => p.day !== null);
    const shifts = (t: string) => new Set(placed.flatMap((p) => { const a = m1.activities.find((x) => x.id === p.activityId)!; return a.teachers.includes(t) ? Array.from({ length: a.duration }, (_, i) => `${p.day}.${p.hour! + i >= cut ? 2 : 1}`) : []; }));
    const [a, b] = couple.map(shifts);
    if (!a.size || !b.size) problems.push(`no timetable to check`);
    const both = [...a].filter((x) => b.has(x));
    if (both.length) problems.push(`they share the shifts ${both}`);
    console.log(`  shifts: ${a.size} and ${b.size}, shared ${both.length}`);
  }
} catch (e) {
  problems.push("stopped: " + (e as Error).message.split("\n").slice(0, 4).join(" "));
  await page.screenshot({ path: "/tmp/findrule-fail.png" }).catch(() => {});
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser: " + e);
console.log(`${checked} accessibility checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("findrule: all checks passed");
