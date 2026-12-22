// FET's "Generate multiple" in a real browser against the running app (docker compose up): three timetables of a small school,
// one after another; the list from the best to the worst; each one opens; the seeds follow FET's rule (src/engine/series.ts).
// Checked for accessibility (axe, WCAG 2.2 A and AA) in light and in dark.
//   npx tsx e2e/multiple.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { seriesOrder, seriesSeeds, type Series } from "../src/engine/series.js";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const FILE = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples/FET-5-official/Denmark/small-school.fet");
const COUNT = 3;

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
  await page.fill("#email", `multiple-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  await page.goto(url + "/generate");

  step("a count that isn't allowed can't be started");
  const count = page.getByRole("spinbutton", { name: "How many timetables" });
  await count.fill("0");
  await page.getByText(/Give a whole number from 1 to \d/).waitFor();
  if (!(await page.getByRole("button", { name: "Start generating" }).isDisabled())) problems.push("a count of 0 can be started");

  step(`${COUNT} timetables, 30 seconds each`);
  await page.getByRole("button", { name: "30 seconds" }).click();
  await count.fill(String(COUNT));
  await page.getByText(/the longest it can take is 1 min 30 s/).waitFor();
  await page.getByRole("button", { name: `Generate ${COUNT} timetables` }).click();
  await page.getByRole("heading", { name: `${COUNT} timetables, best first` }).waitFor({ timeout: 30_000 });
  await axe(page, "multiple running");
  await page.getByText(`${COUNT} of ${COUNT} done`).waitFor({ timeout: 300_000 });

  type J = { id: string; state: string; outcome: string | null; softTotal: string | null; progress: { placed: number } | null; settings: { series?: Series } };
  const listed = ((await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`)).json()) as J[]).filter((j) => j.settings.series);
  if (listed.length !== COUNT) problems.push(`${listed.length} jobs in the series, not ${COUNT}`);
  const first = listed.find((j) => j.settings.series!.number === 1)!;
  for (const j of listed) {
    const full = await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${j.id}`)).json();
    const want = seriesSeeds(first.settings.series!.seeds, j.settings.series!.number, COUNT);
    if (JSON.stringify(full.seeds) !== JSON.stringify(want)) problems.push(`timetable ${j.settings.series!.number}: seeds ${full.seeds}, FET's rule gives ${want}`);
    if (JSON.stringify(full.result?.seedsBefore) !== JSON.stringify(want)) problems.push(`timetable ${j.settings.series!.number}: FET says it started from ${full.result?.seedsBefore}`);
    if (j.outcome !== "solved") problems.push(`timetable ${j.settings.series!.number}: ${j.outcome}`);
  }
  step("listed best first");
  const want = seriesOrder(listed.map((j) => ({ ...j, number: j.settings.series!.number, placed: j.progress?.placed ?? 0 }))).map((j) => `Timetable ${j.number}`);
  const shown = (await page.getByRole("list").filter({ hasText: "Timetable 1" }).locator("[data-series-name]").allTextContents()).map((s) => s.trim());
  if (JSON.stringify(shown) !== JSON.stringify(want)) problems.push(`the list shows ${shown}, not ${want}`);
  console.log(`  ${listed.map((j) => `${j.settings.series!.number}: ${j.softTotal}`).join(", ")}`);
  await axe(page, "multiple done");

  step("FET's full files are kept for the best few only");
  const keep = ((await (await page.request.get(`${base}/api/v1/config`)).json()) as { seriesKeepFiles: number }).seriesKeepFiles;
  const trimmed: number[] = [];
  for (const j of listed) {
    const full = await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${j.id}`)).json();
    const files = (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${j.id}/files`)).json()) as { path: string }[];
    if (full.result?.trimmed) trimmed.push(j.settings.series!.number);
    if (full.result?.trimmed ? files.some((f) => f.path.endsWith(".html")) : !files.some((f) => f.path.endsWith(".html"))) problems.push(`timetable ${j.settings.series!.number}: ${files.length} files, trimmed ${!!full.result?.trimmed}`);
  }
  const wantTrimmed = want.slice(keep).map((w) => Number(w.split(" ")[1])).sort();
  if (JSON.stringify(trimmed.sort()) !== JSON.stringify(wantTrimmed)) problems.push(`trimmed ${trimmed}, not ${wantTrimmed} (keeping ${keep})`);
  console.log(`  keeping all files for ${keep}; trimmed: ${trimmed.join(", ") || "none"}`);

  step("each one opens, and can be kept");
  const last = want[want.length - 1];
  await page.getByRole("button", { name: new RegExp(`^${last}`) }).click();
  await page.getByRole("button", { name: new RegExp(`^${last}`) }).and(page.locator("[aria-current=true]")).waitFor();
  await page.getByText("Every activity has its place").waitFor();
  if (keep < COUNT) await page.getByText(/Only some of FET's files were kept for this one/).waitFor();
  await page.getByRole("button", { name: "Keep this timetable" }).first().click();
  await page.waitForURL(/\/view\?job=/);
  await page.locator(".lesson").first().waitFor();

  step("stopping one stops them all");
  await page.goto(url + "/generate");
  await count.fill("2");
  await page.getByRole("button", { name: "Generate 2 timetables" }).click();
  await page.getByRole("button", { name: "Stop them all" }).click();
  await page.getByText("Timetable 2: not made").waitFor({ timeout: 60_000 });
  await page.getByText(/The rest weren't made/).waitFor();
  await page.waitForTimeout(3000);
  const after = ((await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`)).json()) as J[]).filter((j) => j.settings.series?.count === 2);
  if (after.length !== 1) problems.push(`after a stop the series has ${after.length} jobs, not 1`);
} catch (e) {
  problems.push("stopped: " + String(e));
  if (shots) await page.screenshot({ path: `${shots}/multiple-failed.png`, fullPage: true });
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser error: " + e);
console.log(`${checked} axe checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("multiple: all passed");
