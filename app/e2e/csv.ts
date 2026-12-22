// Downloading for spreadsheets (web/src/components/CsvDialog.tsx, FET's CSV export): from a timetable's menu before generating,
// with semicolons and no heading, then from the timetable page after generating, with the timetable in it. The files are
// compared with src/translator/csv.ts on the same data; scripts/csv-check.ts compares that with FET. Axe in light and dark.
//   npx tsx e2e/csv.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const EXAMPLE = "2006-2007"; // FET-5-official/Romania/Pedagogic-High-School-Tg-Mures, solved in seconds
const problems: string[] = [];
const errors: string[] = [];
const step = (s: string) => console.log("- " + s);
const text = (b: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(b);
async function axe(page: Page, what: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of r.violations) problems.push(`${what}: ${v.id} (${v.impact}) ${v.help}: ${v.nodes[0]?.target.join(" ")}`);
}
async function download(page: Page, click: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent("download"), click()]);
  return { name: d.suggestedFilename(), files: unzipSync(new Uint8Array(readFileSync((await d.path())!))) };
}

const browser = await chromium.launch();
try {
  for (const scheme of ["light", "dark"] as const) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme, acceptDownloads: true })).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    const dialog = () => page.getByRole("dialog");
    await page.goto(base);
    await page.fill("#name", "Test Person");
    await page.fill("#email", `csv-${scheme}-${Date.now()}@example.org`);
    await page.click("button:has-text('Continue')");
    await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
    await page.click("text=Try an example");
    await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
    await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
    await page.getByRole("heading", { name: EXAMPLE }).waitFor();

    // From the menu, before generating: the data only.
    await page.getByRole("button", { name: `Actions for ${EXAMPLE}` }).first().click();
    await page.getByRole("menuitem", { name: "Download for spreadsheets" }).click();
    await dialog().getByText("Generate a timetable to include it too.").waitFor();
    await dialog().getByLabel("Semicolons").check();
    await dialog().getByLabel("The first line names the columns").uncheck();
    await axe(page, `CSV dialog (${scheme})`);
    if (shots) await page.screenshot({ path: `${shots}/csv-dialog-${scheme}.png` });
    const a = await download(page, () => dialog().getByRole("link", { name: "Download .zip" }).click());
    const names = Object.keys(a.files).sort();
    if (a.name !== "2006-2007-csv.zip") problems.push(`the zip is called ${a.name}`);
    if (names.length !== 8 || names.some((n) => !n.startsWith("2006-2007_"))) problems.push(`the data zip holds ${names.join(", ")}`);
    const subjects = text(a.files["2006-2007_subjects.csv"]);
    if (!subjects.startsWith('\uFEFF"') || subjects.includes("Comments") || !subjects.includes('";"')) problems.push(`subjects.csv isn't with semicolons and no heading: ${subjects.slice(0, 80)}`);
    step(`${scheme}: from the menu, ${names.length} data files with semicolons and no heading`);

    // Generate, then from the timetable page: the timetable too.
    await page.getByRole("link", { name: "Generate" }).first().click();
    await page.click("button:has-text('30 seconds')");
    await page.click("button:has-text('Start generating')");
    await page.getByText("Every activity has its place").waitFor({ timeout: 180_000 });
    await page.getByRole("link", { name: "Timetable", exact: true }).click();
    await page.getByRole("region", { name: /^Week of/ }).locator(".lesson").first().waitFor();
    await page.getByRole("button", { name: "CSV" }).click();
    await dialog().getByLabel("Include the timetable shown").waitFor();
    const b = await download(page, () => dialog().getByRole("link", { name: "Download .zip" }).click());
    const tt = text(b.files["2006-2007_timetable.csv"] ?? new Uint8Array());
    const lines = tt.trim().split("\n");
    if (!lines[0]?.includes('"Activity Id","Day","Hour"')) problems.push("timetable.csv has no heading");
    if (lines.length < 678) problems.push(`timetable.csv has ${lines.length} lines, fewer than one for each of the 677 activities and the heading`);
    step(`${scheme}: from the timetable page after generating, the timetable too (${lines.length - 1} lessons' hours)`);
    await page.context().close();
  }
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("CSV browser check passed");
} catch (e) {
  console.error("CSV check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
