// FET's questions when adding a split activity, in a real browser against the running app (docker compose up): FET's
// 2006-2007 example; an activity of three lessons at least 2 days apart at 90%, with FET's second constraint (SecondMinDaysDialog)
// at its recommended 95%; the constraints made; and no second one when it is turned down. Checked with axe in light and dark.
//   npx tsx e2e/splitquestion.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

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
    if (shots) await page.screenshot({ path: `${shots}/${what.replaceAll(" ", "-")}-${scheme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    localStorage.removeItem("theme");
    (window as unknown as { __applyTheme: () => void }).__applyTheme();
  });
}

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
type C = { type: string; weight: number; values: { ActivityIds: number[]; MinDays: number; ConsecutiveIfSameDay: boolean } };
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `split-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.click("text=Try an example");
  await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
  await page.getByRole("button", { name: /^2006-2007/ }).first().click();
  await page.getByRole("heading", { name: "2006-2007" }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  const model = async () => (await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/model`)).json()).model as { activities: { id: number; groupId: number }[]; timeConstraints: C[] };
  await page.goto(url + "/data/activities");

  const add = async (secondOn: boolean) => {
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const d = page.getByRole("dialog", { name: "Add an activity" });
    await d.waitFor();
    await d.getByLabel("Lessons a week").fill("3");
    await d.getByLabel("At least this many days apart").fill("2");
    await d.getByLabel("How strictly (%)").first().fill("90");
    const second = d.getByRole("checkbox", { name: /Also keep them at least 1 day apart/ });
    await second.waitFor();
    if (!(await second.isChecked())) problems.push("FET's recommended answer, Yes, isn't the starting one");
    if ((await d.getByLabel("How strictly (%)").nth(1).inputValue()) !== "95") problems.push("the second weight doesn't start at FET's 95%");
    if (secondOn) await axe(page, "split question");
    else await second.uncheck();
    await d.getByRole("button", { name: "Add", exact: true }).click();
    await d.waitFor({ state: "detached" });
    await page.waitForTimeout(500);
  };

  step("three lessons at least 2 days apart at 90%, with FET's second constraint");
  await add(true);
  let m = await model();
  const first = Math.max(...m.activities.map((a) => a.id)) - 2;
  const mine = (cs: C[]) => cs.filter((c) => c.values.ActivityIds?.[0] === first && c.type === "MinDaysBetweenActivities").map((c) => [c.weight, c.values.MinDays, c.values.ActivityIds.join(" "), c.values.ConsecutiveIfSameDay]);
  const want = [[90, 2, `${first} ${first + 1} ${first + 2}`, true], [95, 1, `${first} ${first + 1} ${first + 2}`, true]];
  if (JSON.stringify(mine(m.timeConstraints)) !== JSON.stringify(want)) problems.push(`constraints ${JSON.stringify(mine(m.timeConstraints))}, not ${JSON.stringify(want)}`);

  step("again, turning the second one down");
  await add(false);
  m = await model();
  const next = Math.max(...m.activities.map((a) => a.id)) - 2;
  const theirs = m.timeConstraints.filter((c) => c.values.ActivityIds?.[0] === next && c.type === "MinDaysBetweenActivities");
  if (theirs.length !== 1 || theirs[0].values.MinDays !== 2) problems.push(`turned down: ${JSON.stringify(theirs)}`);
} catch (e) {
  problems.push("stopped: " + String(e));
  if (shots) await page.screenshot({ path: `${shots}/split-failed.png`, fullPage: true });
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser error: " + e);
console.log(`${checked} axe checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("split question browser: all passed");
