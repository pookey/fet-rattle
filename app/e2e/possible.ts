// "Impossible, and here's why" in a real browser against the running app (docker compose up): the steps of samples/README.md for
// both files there. Import, generate, read the reason while FET still runs, stop, remove a rule it names, generate again: solved.
//   npx tsx e2e/possible.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const CASES = [
  { file: "impossible-two-teachers", says: [/Ms Ash is only available at Monday 9:00/, /Mr Birch is only available at/], activities: 6, remove: /Mr Birch/ },
  { file: "impossible-locked-lessons", says: [/at most two of them on the same day/, /must start on Friday at 11:00/], activities: 3, remove: /Friday/ },
];

const browser = await chromium.launch();
const problems: string[] = [];
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage();
page.on("pageerror", (e) => problems.push(String(e)));
await page.goto(base);
await page.fill("#name", "Test Person");
await page.fill("#email", `possible-${Date.now()}@example.org`);
await page.click("button:has-text('Continue')");
await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
const list = page.url();

for (const c of CASES) {
  console.log("- " + c.file);
  await page.goto(list);
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: c.file + ".fet", mimeType: "text/xml", buffer: readFileSync(path.join(import.meta.dirname, "../samples", c.file + ".fet")) });
  await page.getByRole("heading", { level: 1, name: /impossible/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  await page.goto(url + "/generate");
  const t0 = Date.now();
  await page.getByRole("button", { name: "Start generating" }).click();
  await page.getByText("This timetable is impossible as it stands").waitFor({ timeout: 90_000 });
  console.log(`  the reason after ${Math.round((Date.now() - t0) / 1000)} s`);
  if (!(await page.getByText("FET is still trying").count())) problems.push(c.file + ": FET wasn't running any more");
  const rules = page.getByRole("list", { name: "Rules that clash" });
  for (const s of c.says) if (!(await rules.getByText(s).count())) problems.push(`${c.file}: no rule says ${s}, only: ${await rules.innerText()}`);
  const n = await page.getByRole("list", { name: "Activities that clash" }).locator("li").count();
  if (n !== c.activities) problems.push(`${c.file}: ${n} activities, not ${c.activities}`);
  if (shots) await page.screenshot({ path: `${shots}/${c.file}-running.png`, fullPage: true });

  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByText(/activities were placed/).waitFor({ timeout: 60_000 });
  if (!(await page.getByText("This timetable is impossible as it stands").count())) problems.push(c.file + ": the reason went away after Stop");
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => (localStorage.setItem("theme", s), (window as unknown as { __applyTheme: () => void }).__applyTheme()), scheme);
    await page.waitForTimeout(200);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    for (const v of r.violations) problems.push(`${scheme}: ${v.id} ${v.help}, first: ${v.nodes[0]?.target.join(" ")}`);
    if (shots) await page.screenshot({ path: `${shots}/${c.file}-stopped-${scheme}.png`, fullPage: true });
  }
  await page.evaluate(() => (localStorage.removeItem("theme"), (window as unknown as { __applyTheme: () => void }).__applyTheme()));

  await page.getByRole("link", { name: "Time constraints" }).last().click();
  const row = page.getByRole("row").filter({ hasText: c.remove }).last();
  await row.getByRole("button").last().click();
  if (shots) await page.screenshot({ path: `${shots}/${c.file}-remove.png` });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.goto(url + "/generate");
  await page.getByRole("button", { name: "Start generating" }).click();
  await page.getByText("Every activity has its place").waitFor({ timeout: 60_000 });
  if (await page.getByText("This timetable is impossible as it stands").count()) problems.push(c.file + ": still called impossible once solved");
}
await browser.close();
for (const p of problems) console.log("PROBLEM " + p);
if (problems.length) process.exit(1);
console.log("impossible-timetable browser check passed");
