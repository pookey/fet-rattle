// W4 in a real browser against the running app (docker compose up): generating a timetable that FET solves, keeps and shows;
// one where time runs out, with the best timetable so far and where FET got stuck; and one that FET refuses, with its reasons.
// Each result screen is checked for accessibility (axe, WCAG 2.2 A and AA) in light and in dark.
//   npx tsx e2e/w4.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const ROOT = path.resolve(import.meta.dirname, "../..");
const EX = path.join(ROOT, "upstream/fet-7.14.1/examples");
const CASES = [
  // Solved by the original with 4 soft constraints not fully met.
  { kind: "solved", file: path.join(EX, "FET-5-official/Denmark/small-school.fet"), name: "small-school" },
  // The original ran out of time on this one (oracle/golden/manifest.json); 30 seconds is the app's shortest limit.
  { kind: "timed out", file: path.join(EX, "FET-5-block-planning/by-Darren-McDonald/old/Blocks_anonymous_overflow.fet"), name: "Blocks anonymous overflow" },
  { kind: "refused", file: path.join(ROOT, "oracle/cases/impossible_teacher_never_available.fet"), name: "impossible teacher never available" },
] as const;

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
    await page.waitForTimeout(200);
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

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));

await page.goto(base);
await page.fill("#name", "Test Person");
await page.fill("#email", `w4-${Date.now()}@example.org`);
await page.click("button:has-text('Continue')");
await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
const listUrl = page.url();

/** The golden seeds (oracle/golden/manifest.json): with them FET finds the original's timetable, with its soft conflicts. */
const SEEDS = [1234567, 2345678, 3456789, 4567890, 5678901, 6789012];

async function open(c: (typeof CASES)[number], seeds?: number[]) {
  await page.goto(listUrl);
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: path.basename(c.file), mimeType: "text/xml", buffer: readFileSync(c.file) });
  await page.getByRole("heading", { level: 1, name: new RegExp("^" + c.name.replaceAll(" ", "[ _]"), "i") }).waitFor();
  const url = page.url().replace(/\/$/, "");
  await page.goto(url + "/generate");
  await page.getByRole("button", { name: "30 seconds" }).click();
  if (seeds) {
    // The page always starts with new random seeds; the API takes given ones, as "Generate again with the same seeds" does.
    const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
    const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { data: { timeLimitSeconds: 30, seeds }, headers: { Origin: base } });
    if (r.status() !== 201) problems.push(`starting with seeds gave ${r.status()}`);
    await page.reload();
  } else await page.getByRole("button", { name: "Start generating" }).click();
  return url;
}

// ---- solved
{
  step("a timetable FET solves");
  const url = await open(CASES[0], SEEDS);
  await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
  await page.getByText(/soft constraints? not fully met/).first().click();
  if (!(await page.getByRole("list", { name: "Soft conflicts" }).locator("li").count())) problems.push("solved: no soft conflicts listed");
  await page.getByRole("textbox", { name: "Find in the soft conflicts" }).fill("zzz-nothing-has-this");
  if (await page.getByRole("list", { name: "Soft conflicts" }).locator("li").count()) problems.push("solved: the soft conflicts filter shows lines it should hide");
  await page.getByRole("textbox", { name: "Find in the soft conflicts" }).fill("");
  await axe(page, "solved");

  step("starting again while one runs is refused; the same seeds give the same timetable");
  const org = url.split("/o/")[1].split("/")[0];
  const tt = url.split("/t/")[1].split("/")[0];
  await page.getByRole("button", { name: "Generate again with the same seeds" }).click();
  const twice = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { data: { timeLimitSeconds: 30 }, headers: { Origin: base } });
  // Either the second job is still waiting or running (refused), or it has already ended (taken).
  if (![409, 201].includes(twice.status())) problems.push(`a second start gave ${twice.status()}`);
  const jobs = async () => (await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`)).json()) as { id: string; state: string }[];
  for (let i = 0; i < 120 && (await jobs()).some((j) => j.state === "queued" || j.state === "running"); i++) await page.waitForTimeout(1000);
  const list = await jobs();
  const results = await Promise.all(list.map(async (j) => (await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${j.id}`)).json()) as { seeds: number[]; result: { placements: unknown } }));
  const [first, again] = [results[results.length - 1], results[results.length - 2]];
  if (JSON.stringify(first.seeds) !== JSON.stringify(again.seeds) || JSON.stringify(first.result.placements) !== JSON.stringify(again.result.placements)) problems.push("the same seeds gave another timetable");

  step("each engine can be chosen, and its timetable says which one made it");
  const made: Record<string, { seeds: number[]; outcome: string; result: { placements: { day: number | null }[] } }> = {};
  // The experimental one too, where FET_RATTLE_ENGINE=true.
  const { engines } = (await (await page.request.get(`${base}/api/v1/config`)).json()) as { engines: string[] };
  const all = [["original", "Original FET"], ["search", "New search"], ["rattle", "Rattle search"], ["faster", "Faster FET"]] as const;
  for (const [engine, name] of all) {
    if (!engines.includes(engine)) {
      step(`${name} isn't offered here`);
      if ((await page.getByRole("radio", { name: new RegExp("^" + name) }).count()) > 0) problems.push(`${name} isn't offered but is on the page`);
      continue;
    }
    await page.reload();
    await page.getByRole("radio", { name: new RegExp("^" + name) }).check();
    await page.getByRole("button", { name: "Start generating" }).click();
    await page.getByText(new RegExp(`of at most .* · ${name}`)).waitFor({ timeout: 30_000 });
    for (let i = 0; i < 120 && (await jobs()).some((j) => j.state === "queued" || j.state === "running"); i++) await page.waitForTimeout(1000);
    if (engine === "original") await axe(page, "engine choice");
    const last = (await jobs())[0] as { id: string; settings?: { engine?: string } };
    if (last.settings?.engine !== engine) problems.push(`choosing ${name} started ${last.settings?.engine}`);
    // The same seeds through the API, so that they can be compared.
    const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/jobs`, { data: { timeLimitSeconds: 30, seeds: SEEDS, engine }, headers: { Origin: base } });
    const { id } = (await r.json()) as { id: string };
    for (let i = 0; i < 120 && (await jobs()).some((j) => j.state === "queued" || j.state === "running"); i++) await page.waitForTimeout(1000);
    made[engine] = await (await page.request.get(`${base}/api/v1/orgs/${org}/jobs/${id}`)).json();
    if (made[engine].outcome !== "solved" || made[engine].result.placements.some((p) => p.day === null)) problems.push(`${name} didn't place everything`);
    await page.goto(`${url}/view?job=${id}`);
    await page.getByText(`Made by ${name}`).waitFor();
    await page.goto(url + "/generate");
    await page
      .getByRole("radio", { name: new RegExp("^" + name), checked: true })
      .waitFor({ timeout: 10_000 })
      .catch(() => problems.push(`${name} wasn't remembered as the last one used`));
  }
  const same = (a: string, b: string) => JSON.stringify(made[a].result.placements) === JSON.stringify(made[b].result.placements);
  if (!same("original", "faster")) problems.push("Original FET and Faster FET gave different timetables for the same seeds");
  if (made.rattle && !same("search", "rattle")) problems.push("New search and Rattle search gave different timetables for the same seeds");
  if (same("original", "search")) problems.push("New search gave the original's timetable: is it the right program?");

  step("keeping it makes a revision, and the grid shows it");
  await page.reload();
  await page.getByRole("button", { name: "Keep this timetable" }).first().click();
  await page.waitForURL(/\/view\?job=file/);
  await page.locator(".lesson").first().waitFor();
  await page.goto(url + "/history");
  await page.getByText(/Kept the timetable generated from revision 1/).first().waitFor();
}

// ---- timed out
{
  step("a timetable where time runs out");
  await open(CASES[1]);
  await page.getByText(/activities were placed/).waitFor({ timeout: 120_000 });
  await page.getByRole("heading", { name: "Where FET got stuck" }).waitFor();
  await page.getByText("The activity FET could not place next").waitFor();
  await page.getByText(/have no place in the best timetable found/).click();
  if (!(await page.getByRole("list", { name: "Activities with no place" }).locator("li").count())) problems.push("timed out: no unplaced activities listed");
  await axe(page, "timed out");
  await page.getByRole("link", { name: "Open the timetable" }).click();
  // This example has no teachers (block planning), so the grid opens on its students.
  await page.getByRole("region", { name: /^Week of / }).waitFor();
  if ((await page.getByRole("tab", { selected: true }).textContent()) !== "students") problems.push("the grid didn't open on a view with anyone in it");
  // Some grid of this example has an activity with no place, and lists it under "Not placed". In block planning the days are
  // teachers and the hours blocks, so FET's "teachers" are few; look in every view.
  let found = false;
  for (const view of ["students", "rooms"]) {
    if (found) break;
    await page.getByRole("tab", { name: view }).click();
    for (const b of await page.locator("ul button").all()) {
      await b.click();
      if (await page.getByText("Not placed", { exact: true }).count()) {
        found = true;
        break;
      }
    }
  }
  if (!found) problems.push("timed out: no grid lists an activity as not placed");
  else await axe(page, "timed out grid");
}

// ---- refused
{
  step("a timetable FET refuses");
  await open(CASES[2]);
  await page.getByText("What FET found wrong with the data").waitFor({ timeout: 60_000 });
  await page.getByText(/Cannot optimize for teacher T1/).first().waitFor();
  await axe(page, "refused");
}

await browser.close();
console.log(`${checked} accessibility checks`);
for (const p of problems) console.log("PROBLEM " + p);
for (const e of errors) console.log("ERROR " + e);
if (problems.length || errors.length) process.exit(1);
console.log("W4 browser check passed");
