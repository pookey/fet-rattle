// FET's settings for its files (src/engine/fetoutput.ts) in a real browser against the running app (docker compose up): the
// settings dialog, a generation with some changed, and FET's files as those settings make them. Then the settings are kept for
// the next generation, and go back to FET's defaults. Checked for accessibility (axe, WCAG 2.2 A and AA) in light and dark.
//   npx tsx e2e/fetoutput.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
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
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `fetoutput-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.evaluate(() => localStorage.removeItem("fet-output"));
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  await page.goto(url + "/generate");
  await page.getByText("FET's default settings for its HTML timetables and other files.").waitFor();

  step("the settings dialog");
  await page.getByRole("button", { name: "Settings for FET's files" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings for FET's files" });
  await dialog.waitFor();
  await axe(page, "fet output dialog");
  await dialog.getByLabel("HTML level").selectOption({ label: "Level 0: no CSS (smallest files, no CSS file)" });
  await dialog.getByRole("checkbox", { name: "Days vertical" }).uncheck();
  if (!(await dialog.getByRole("checkbox", { name: /^XML timetables/ }).isDisabled())) problems.push("the XML timetables, which the app reads, can be turned off");
  await dialog.getByLabel("Kind of timetable").selectOption({ label: "Teachers timetables, days horizontal and vertical" });
  await dialog.getByRole("checkbox", { name: "Subjects codes" }).check();
  await dialog.getByRole("button", { name: "Use these for every kind" }).click();
  await dialog.getByText("20 changed from FET's defaults.").waitFor();
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.getByText("20 settings changed from FET's defaults.").waitFor();

  step("a generation with them");
  await page.getByRole("button", { name: "30 seconds" }).click();
  await page.getByRole("button", { name: "Start generating" }).click();
  await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
  await page.getByText(/20 of FET's file settings changed/).waitFor();
  type J = { id: string; settings: { output?: Record<string, unknown> } };
  const [job] = (await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`)).json()) as J[];
  const out = job.settings.output ?? {};
  if (out.htmllevel !== 0 || out.writetimetablesdaysvertical !== false || out.subjectsdayshvprintsubjectscodes !== true || Object.keys(out).length !== 20) problems.push(`settings kept: ${JSON.stringify(out)}`);
  const files = ((await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${job.id}/files`)).json()) as { path: string }[]).map((f) => f.path);
  if (files.some((f) => f.endsWith("_days_vertical.html"))) problems.push("FET wrote days vertical timetables");
  if (files.some((f) => f.endsWith(".css"))) problems.push("FET wrote a CSS file at HTML level 0");
  if (!files.some((f) => f.endsWith("_teachers_days_horizontal.html"))) problems.push("FET wrote no teachers' timetable");
  const teachers = files.find((f) => f.endsWith("_teachers_days_horizontal.html"))!;
  const page1 = await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${job.id}/files/${teachers.split("/").map(encodeURIComponent).join("/")}`)).text();
  if (/<link[^>]+stylesheet/.test(page1)) problems.push("the teachers' page links a stylesheet at level 0");
  console.log(`  ${files.length} files`);

  step("kept for the next one, and back to FET's defaults");
  await page.reload();
  await page.getByText("20 settings changed from FET's defaults.").waitFor();
  await page.getByRole("button", { name: "Settings for FET's files" }).click();
  await dialog.getByRole("button", { name: "Back to FET's defaults" }).click();
  await dialog.getByText("All as FET's defaults.").waitFor();
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.getByText("FET's default settings for its HTML timetables and other files.").waitFor();
  await axe(page, "fet output generate page");
} catch (e) {
  problems.push("stopped: " + String(e));
  if (shots) await page.screenshot({ path: `${shots}/fetoutput-failed.png`, fullPage: true });
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser error: " + e);
console.log(`${checked} axe checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("fet output browser: all passed");
