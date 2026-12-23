// Comparing two generated timetables (src/edit/movedlessons.ts, web/src/pages/tt/Compare.tsx) in a real browser against the
// running app (docker compose up): FET's small Danish example generated twice with different seeds, then the comparison,
// whose count of moved lessons is checked against the two generations' placements as the API gives them; then one teacher's
// lessons only, and a timetable compared with itself. Checked for accessibility (axe) in light and dark.
//   npx tsx e2e/compare.ts [http://localhost:8080]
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

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `compare-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  type P = { activityId: number; day: number | null; hour: number | null; room: string };
  type J = { id: string; state: string; result: { placements: P[] } | null };
  const job = async (id: string) => (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json()) as J;

  step("nothing to compare yet");
  await page.goto(url + "/compare");
  await page.getByText("Generate at least two timetables").waitFor();

  step("two generations with different seeds");
  const ids: string[] = [];
  for (const seed of [1, 2]) {
    const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { headers: { origin: base }, data: { timeLimitSeconds: 30, seeds: [seed, 2, 3, 4, 5, 6] } });
    ids.push(((await r.json()) as { id: string }).id);
    let j = await job(ids.at(-1)!);
    for (let i = 0; i < 120 && j.state !== "finished" && j.state !== "failed"; i++) {
      await page.waitForTimeout(1000);
      j = await job(ids.at(-1)!);
    }
    if (j.state !== "finished") problems.push(`generation ${seed}: ${j.state}`);
  }
  const [a, b] = await Promise.all(ids.map(job));
  const before = new Map(a.result!.placements.map((p) => [p.activityId, p]));
  const moved = b.result!.placements.filter((p) => before.get(p.activityId)!.day !== p.day || before.get(p.activityId)!.hour !== p.hour).length;
  const roomOnly = b.result!.placements.filter((p) => before.get(p.activityId)!.day === p.day && before.get(p.activityId)!.hour === p.hour && before.get(p.activityId)!.room !== p.room).length;
  if (moved === 0) problems.push("the two seeds gave the same timetable: nothing to compare");

  step("open the comparison from the latest generation");
  await page.goto(url + "/generate");
  await page.getByRole("link", { name: "Compare with another" }).click();
  await page.getByRole("heading", { name: "Compare two timetables" }).waitFor();
  const total = moved + roomOnly;
  await page.getByRole("heading", { name: `${total} lessons changed` }).waitFor();
  const counts = await page.locator("[data-counts]").innerText();
  if (!counts.includes(`${moved} moved`)) problems.push(`counts say "${counts}", the placements ${moved} moved`);
  if (roomOnly && !counts.includes(`${roomOnly} changed room only`)) problems.push(`counts say "${counts}", the placements ${roomOnly} room only`);
  const rows = await page.locator("tbody tr").count();
  if (rows !== Math.min(total, 500)) problems.push(`${rows} rows, ${total} changed`);
  await axe(page, "compare");

  step("one teacher's lessons");
  const select = page.getByLabel("Whose lessons");
  const option = await select.locator("optgroup[label=Teachers] option").first();
  const [value, text] = [await option.getAttribute("value"), await option.innerText()];
  await select.selectOption(value!);
  const n = Number(/\((\d+)\)/.exec(text)![1]);
  const name = value!.slice(2);
  await page.getByRole("heading", { name: `${n} ${n === 1 ? "lesson" : "lessons"} changed for ${name}` }).waitFor();
  const teacherRows = await page.locator("tbody tr").allInnerTexts();
  if (teacherRows.length !== n || teacherRows.some((r) => !r.includes(name))) problems.push(`${name}: ${teacherRows.length} rows, ${n} expected, each naming them`);

  step("the same timetable twice");
  await page.goto(`${url}/compare?a=${b.id}&b=${b.id}`);
  await page.getByText("That is the same timetable twice").waitFor();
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
console.log("compare: all checks passed");
