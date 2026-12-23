// A teacher's unavailable times marked "can't" or "would rather not", with reasons (src/edit/unavailable.ts, the teachers'
// "Unavailable times" dialog) in a real browser against the running app (docker compose up), on FET's small Danish example:
// two times a teacher can't teach and one they would rather not (its one day's first, second and third hours), with reasons; what the model and the teachers' list then say;
// a generation, in which FET keeps the musts free and either keeps the wish free or lists it in its soft conflicts; and
// turning every wish off and back on. Checked for accessibility (axe) in light and dark.
//   npx tsx e2e/wishes.ts [http://localhost:8080]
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

type C = { type: string; weight: number; active: boolean; values: Record<string, unknown>; comments: string };
type M = { days: { name: string }[]; hours: { name: string }[]; teachers: { name: string }[]; activities: { id: number; teachers: string[]; active: boolean }[]; timeConstraints: C[] };

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `wishes-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  const model = async () => ((await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/model`)).json()) as { model: M }).model;
  const m0 = await model();
  // The teacher with the most hours that still fit in the two hours left free (one of them the wish), so that the wish matters.
  const hours = (t: string) => m0.activities.filter((a) => a.active && a.teachers.includes(t)).reduce((n, a) => n + (a as unknown as { duration: number }).duration, 0);
  const teacher = [...m0.teachers].filter((t) => hours(t.name) <= 2).sort((a, b) => hours(b.name) - hours(a.name))[0].name;
  // Its one day ("Daily") and four hours: the first two can't, the third would rather not.
  const d0 = m0.days[0].name;
  const [h0, h1, h2] = [m0.hours[0].name, m0.hours[1].name, m0.hours[2].name];

  step(`mark ${teacher}'s times`);
  await page.goto(url + "/data/teachers");
  await page.getByRole("button", { name: `Actions for ${teacher}` }).click();
  await page.getByRole("menuitem", { name: "Unavailable times" }).click();
  const d = page.getByRole("dialog", { name: `When ${teacher} can't teach` });
  await d.waitFor();
  await d.getByText("Can't teach", { exact: true }).click();
  await d.getByRole("button", { name: `${d0} ${h0}: free` }).click();
  await d.getByRole("button", { name: `${d0} ${h1}: free` }).click();
  await d.getByText("Would rather not", { exact: true }).first().click();
  await d.getByRole("button", { name: `${d0} ${h2}: free` }).click();
  await d.getByLabel(`Reason for ${d0} ${h0}`).fill("Teaches at another school");
  await d.getByLabel(`Reason for ${d0} ${h2}`).fill("Prefers a later start");
  await d.getByLabel("How strongly FET keeps the wishes (%)").fill("90");
  await axe(page, "unavailable times");
  await d.getByRole("button", { name: "Save" }).click();
  await d.waitFor({ state: "detached" });
  const m1 = await model();
  const na = m1.timeConstraints.filter((c) => c.type === "TeacherNotAvailableTimes" && c.values.Teacher === teacher);
  const wish = m1.timeConstraints.filter((c) => c.type === "ActivitiesPreferredTimeSlots" && c.values.Teacher === teacher);
  if (na.length !== 1 || JSON.stringify(na[0].values.Slots) !== JSON.stringify([{ day: 0, hour: 0 }, { day: 0, hour: 1 }]) || !na[0].comments.includes(`${d0} ${h0}: Teaches at another school`))
    problems.push(`not available: ${JSON.stringify(na)}`);
  const slots = wish[0]?.values.Slots as { day: number; hour: number }[] | undefined;
  if (wish.length !== 1 || wish[0].weight !== 90 || slots?.length !== m1.days.length * m1.hours.length - 1 || slots.some((s) => s.day === 0 && s.hour === 2) || !wish[0].comments.includes(`${d0} ${h2}: Prefers a later start`))
    problems.push(`wish: ${JSON.stringify(wish).slice(0, 300)}`);
  await page.getByRole("cell", { name: "2 can't, 1 rather not" }).waitFor();

  step("the dialog reads them back");
  await page.getByRole("button", { name: `Actions for ${teacher}` }).click();
  await page.getByRole("menuitem", { name: "Unavailable times" }).click();
  await d.getByLabel(`Reason for ${d0} ${h2}`).waitFor();
  if ((await d.getByLabel(`Reason for ${d0} ${h2}`).inputValue()) !== "Prefers a later start") problems.push("the wish's reason didn't read back");
  if (!(await d.getByRole("button", { name: `${d0} ${h1}: can't teach` }).count())) problems.push("a must didn't read back");
  await d.getByRole("button", { name: "Cancel" }).click();

  step("generate");
  const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { headers: { origin: base }, data: { timeLimitSeconds: 60, seeds: [1, 2, 3, 4, 5, 6] } });
  const id = ((await r.json()) as { id: string }).id;
  type J = { state: string; outcome: string; result: { placements: { activityId: number; day: number | null; hour: number | null }[]; softConflicts: { list: string[] } | null } | null };
  let j = (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json()) as J;
  for (let i = 0; i < 150 && j.state !== "finished" && j.state !== "failed"; i++) {
    await page.waitForTimeout(1000);
    j = (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json()) as J;
  }
  if (j.outcome !== "solved") problems.push(`generation: ${j.state} ${j.outcome}`);
  else {
    const mine = new Set(m1.activities.filter((a) => a.teachers.includes(teacher)).map((a) => a.id));
    const dur = new Map(m1.activities.map((a) => [a.id, (a as unknown as { duration: number }).duration]));
    const covers = (p: { activityId: number; day: number | null; hour: number | null }, day: number, hour: number) => p.day === day && p.hour !== null && p.hour <= hour && hour < p.hour + dur.get(p.activityId)!;
    const placed = j.result!.placements.filter((p) => mine.has(p.activityId));
    if (placed.some((p) => covers(p, 0, 0) || covers(p, 0, 1))) problems.push("FET placed a lesson where the teacher can't teach");
    const inWish = placed.filter((p) => covers(p, 0, 2));
    const listed = (j.result!.softConflicts?.list ?? []).filter((l) => l.includes("preferred time slots"));
    for (const p of inWish) if (!listed.some((l) => l.includes(`id=${p.activityId} `))) problems.push(`lesson ${p.activityId} is in the wish, and FET's soft conflicts don't say so`);
    console.log(`  ${placed.length} lessons of ${teacher}; ${inWish.length} in the wish`);
  }

  step("turn every wish off, and back on");
  await page.getByRole("button", { name: "Turn off every wish" }).click();
  await page.getByRole("cell", { name: "2 can't, 1 rather not (off)" }).waitFor();
  if ((await model()).timeConstraints.find((c) => c.type === "ActivitiesPreferredTimeSlots" && c.values.Teacher === teacher)?.active !== false) problems.push("the wish is still on");
  await page.getByRole("button", { name: "Turn every wish back on" }).click();
  await page.getByRole("cell", { name: "2 can't, 1 rather not" }).waitFor();
} catch (e) {
  problems.push("stopped: " + (e as Error).stack?.split("\n").slice(0, 3).join(" | "));
  await page.screenshot({ path: "/tmp/wishes-fail.png" }).catch(() => {});
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser: " + e);
console.log(`${checked} accessibility checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("wishes: all checks passed");
