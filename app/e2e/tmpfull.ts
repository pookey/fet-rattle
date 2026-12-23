// A full temporary folder (src/server/disk.ts, filesCutShort) in a real browser against the running app, started with a worker
// whose temporary folder is too small for FET's HTML level 6 on FET's small Danish example (3 MB, where level 2 writes about
// 1.1 MB and level 6 about 2.6 MB):
//   docker compose -f compose.yaml -f e2e/tmpfull.compose.yaml up -d --no-build
//   npx tsx e2e/tmpfull.ts [http://localhost:8080]
// A generation at level 2 has every activity placed; one at level 6 fails with the message, keeps none of FET's files, and the
// next generation at level 2 works again. Checked for accessibility (axe) in light and dark.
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
}

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `tmpfull-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.evaluate(() => localStorage.removeItem("fet-output"));
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  type J = { id: string; state: string; outcome: string; error: string | null; result: unknown; settings: { output?: Record<string, unknown> } };
  const jobsNow = async () => (await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`)).json()) as J[];
  const files = async (id: string) => ((await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}/files`)).json()) as unknown[]).length;
  await page.goto(url + "/generate");
  const level = async (label: string) => {
    await page.getByRole("button", { name: "Settings for FET's files" }).click();
    const dialog = page.getByRole("dialog", { name: "Settings for FET's files" });
    await dialog.getByLabel("HTML level").selectOption({ label });
    await dialog.getByRole("button", { name: "Save" }).click();
  };
  const generate = async () => {
    await page.getByRole("button", { name: "30 seconds" }).click();
    await page.getByRole("button", { name: "Start generating" }).click();
  };

  step("level 2 fits");
  await generate();
  await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
  let [job] = await jobsNow();
  if (job.state !== "finished" || job.outcome !== "solved") problems.push(`level 2: ${job.state} ${job.outcome}`);
  const kept = await files(job.id);
  if (kept < 40) problems.push(`level 2 kept ${kept} files`);

  step("level 6 doesn't");
  await level("Level 6: overloaded CSS (style the cell of each subject, tag, teacher or students set)");
  await generate();
  await page.getByText(/didn't fit in the server's temporary folder/).first().waitFor({ timeout: 120_000 });
  [job] = await jobsNow();
  job = (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${job.id}`)).json()) as J;
  if (job.state !== "failed" || job.outcome !== "error" || job.result !== null) problems.push(`level 6: ${job.state} ${job.outcome} ${JSON.stringify(job.result)?.slice(0, 80)}`);
  if (!job.error?.includes("HTML level")) problems.push(`level 6 error: ${job.error}`);
  if ((await files(job.id)) !== 0) problems.push("level 6 kept files that were cut short");
  await axe(page, "files cut short");

  step("level 2 again");
  await level("Level 2: normal CSS (the default)");
  await generate();
  for (let i = 0; i < 120; i++) {
    [job] = await jobsNow();
    if (job.state === "finished" || job.state === "failed") break;
    await page.waitForTimeout(1000);
  }
  if (job.state !== "finished" || job.outcome !== "solved") problems.push(`level 2 again: ${job.state} ${job.outcome} ${job.error}`);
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
console.log("tmpfull: all checks passed");
