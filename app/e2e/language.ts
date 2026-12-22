// FET's files in another language (src/engine/fetlang.ts) in a real browser against the running app (docker compose up):
// choosing German in "Settings for FET's files", a generation of FET's small Danish example, and what the app reads back:
// every activity placed, the soft conflicts as in English but in FET's German, FET's pages in German. Then Japanese, through
// "Generate again" with the same seeds: the same placements. Checked for accessibility (axe) in light and dark.
//   npx tsx e2e/language.ts [http://localhost:8080]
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
  await page.fill("#email", `language-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.evaluate(() => localStorage.removeItem("fet-output"));
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  type Soft = { broken: number; total: string; list: string[] };
  type J = { id: string; state: string; outcome: string; seeds: number[]; result: { softConflicts: Soft | null; placements: unknown[]; warnings: string[] } | null; settings: { output?: Record<string, unknown> } };
  const job = async (id: string) => (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json()) as J;
  const latest = async () => job(((await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`)).json()) as J[])[0].id);
  const file = async (id: string, name: RegExp) => {
    const list = (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}/files`)).json()) as { path: string }[];
    const f = list.find((x) => name.test(x.path));
    return f ? await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}/files/${f.path}`)).text() : "";
  };
  await page.goto(url + "/generate");

  step("in US English first, to compare");
  await page.getByRole("button", { name: "30 seconds" }).click();
  await page.getByRole("button", { name: "Start generating" }).click();
  await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
  const en = await latest();

  step("choose German");
  await page.getByRole("button", { name: "Settings for FET's files" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings for FET's files" });
  await dialog.getByLabel(/^Language of FET's timetables/).selectOption({ label: "de Deutsch" });
  await dialog.getByText("1 changed from FET's defaults.").waitFor();
  await axe(page, "language chosen");
  await dialog.getByRole("button", { name: "Save" }).click();

  step("generate in German, with the same seeds");
  // Started through the API, to give it the first run's seeds.
  const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { headers: { origin: base }, data: { timeLimitSeconds: 30, seeds: en.seeds, output: { language: "de" } } });
  const deId = ((await r.json()) as { id: string }).id;
  await page.goto(`${url}/generate`);
  await page.getByText("FET's files in Deutsch").first().waitFor({ timeout: 120_000 });
  let de = await job(deId);
  for (let i = 0; i < 120 && de.state !== "finished" && de.state !== "failed"; i++) {
    await page.waitForTimeout(1000);
    de = await job(deId);
  }
  if (de.state !== "finished" || de.outcome !== "solved") problems.push(`German: ${de.state} ${de.outcome}`);
  const s = de.result?.softConflicts;
  const se = en.result!.softConflicts!;
  if (!s || s.broken !== se.broken || s.total !== se.total || s.list.length !== se.list.length) problems.push(`German soft conflicts ${JSON.stringify(s)}`);
  if (!s?.list[0]?.includes("Zeiteinschränkung")) problems.push(`the soft conflicts aren't in German: ${s?.list[0]}`);
  if (JSON.stringify(de.result?.placements) !== JSON.stringify(en.result?.placements)) problems.push("German placements differ from US English with the same seeds");
  if ((de.result?.warnings.length ?? 0) !== en.result!.warnings.length) problems.push(`German warnings ${de.result?.warnings.length}, English ${en.result!.warnings.length}`);
  const index = await file(deId, /_index\.html$/);
  if (!/Lehrer/.test(index)) problems.push("FET's index page isn't in German");
  await page.goto(`${url}/generate`);
  await page.getByText(/soft constraints? not fully met/).first().click();
  await page.getByText(/Zeiteinschränkung/).first().waitFor();
  await axe(page, "german result");

  step("Japanese");
  const r2 = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { headers: { origin: base }, data: { timeLimitSeconds: 30, seeds: en.seeds, output: { language: "ja" } } });
  const jaId = ((await r2.json()) as { id: string }).id;
  let ja = await job(jaId);
  for (let i = 0; i < 120 && ja.state !== "finished" && ja.state !== "failed"; i++) {
    await page.waitForTimeout(1000);
    ja = await job(jaId);
  }
  if (ja.state !== "finished" || ja.result?.softConflicts?.broken !== se.broken) problems.push(`Japanese: ${ja.state} ${JSON.stringify(ja.result?.softConflicts)}`);
  if (JSON.stringify(ja.result?.placements) !== JSON.stringify(en.result?.placements)) problems.push("Japanese placements differ");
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
console.log("language: all checks passed");
