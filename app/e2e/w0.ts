// W0's acceptance check, in a real browser against the running app (docker compose up):
// sign in, import one of FET's examples, generate it through the worker, see the timetable, and find FET's result files stored.
//   npx tsx e2e/w0.ts [http://localhost:8080] [--shots DIR]
import { chromium } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const EXAMPLE = "2006-2007"; // FET-5-official/Romania/Pedagogic-High-School-Tg-Mures: 677 activities, solved in seconds

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !m.text().includes("401") && errors.push(m.text()));
const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/${name}.png` }));
const step = (s: string) => console.log("- " + s);

try {
  for (let i = 0; ; i++) {
    const ok = await fetch(base + "/api/v1/health").then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 60) throw new Error("the app doesn't answer at " + base);
    await new Promise((r) => setTimeout(r, 1000));
  }
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `w0-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  step("signed in with the development sign-in");

  await page.click("text=Try an example");
  await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
  await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
  await page.getByRole("heading", { name: EXAMPLE }).waitFor();
  await page.getByText("677").first().waitFor();
  step("imported FET's example: 677 activities");
  await shot("w0-1-imported");

  await page.getByRole("link", { name: "Generate" }).first().click();
  await page.click("button:has-text('30 seconds')");
  await page.click("button:has-text('Start generating')");
  await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
  step("generated through the worker: every activity placed");
  await shot("w0-2-generated");

  await page.click("summary:has-text('files FET wrote')");
  const files = await page.locator("details li").count();
  if (files < 50) throw new Error(`only ${files} result files are stored`);
  step(`${files} result files stored`);

  await page.click("a:has-text('Open the timetable')");
  await page.locator("table td div.rounded-md").first().waitFor();
  const cells = await page.locator("table td div.rounded-md").count();
  step(`the timetable grid shows ${cells} lessons for the first teacher`);
  await shot("w0-3-grid");
  if (errors.length) throw new Error("errors in the page: " + errors.join("; "));
  console.log("W0 check passed");
} catch (e) {
  await shot("w0-failure");
  console.error("W0 check failed:", e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
