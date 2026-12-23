// The Help page (web/src/pages/Help.tsx): an address with #id opens that answer, links inside an answer open others, search narrows
// the list, all answers pass axe when open, and the app's own pages link to it.
//   npx tsx e2e/help.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const problems: string[] = [];
const step = (s: string) => console.log("- " + s);
const browser = await chromium.launch();
try {
  for (const scheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push("error in the page: " + e));
    const isOpen = (id: string) => page.locator(`details#${id}`).evaluate((d) => (d as HTMLDetailsElement).open);
    await page.goto(base + "/help#home-room");
    await page.getByText("A preferred room comes first.").waitFor();
    if (await isOpen("no-room")) problems.push("an answer that wasn't asked for is open");
    const top = (await page.locator("details#home-room").boundingBox())!.y;
    if (top < 56 || top > 800) problems.push(`the answer in the address is not in view (at ${top}px)`);
    if (shots) await page.screenshot({ path: `${shots}/help-answer-${scheme}.png` });
    step(`an address with #id opens its answer (${scheme})`);

    await page.goto(base + "/help#options");
    await page.locator("details#options").getByRole("link", { name: "a virtual room" }).click();
    await page.locator("details#two-rooms").getByText("It stands for several real rooms at once").waitFor();
    if (!(await isOpen("two-rooms"))) problems.push("a link inside an answer didn't open the other answer");
    await page.locator("details#two-rooms summary").click();
    await page.waitForFunction(() => !(document.getElementById("two-rooms") as HTMLDetailsElement).open);
    step(`a link inside an answer opens another, and a click closes it (${scheme})`);

    const box = page.getByRole("searchbox", { name: "Search the questions" });
    await box.fill("gym");
    await page.getByText(/\d+ answers? found\./).waitFor();
    if (await page.locator("details#weights").count()) problems.push("search still shows an answer without the word");
    if (!(await page.locator("details#rooms-shared").count())) problems.push("search lost the answer about the gym");
    await box.fill("xyzzy");
    await page.getByText("No answers found.").waitFor();
    await box.fill("");
    step(`search narrows the list and says when nothing is found (${scheme})`);

    const shut = page.locator("details:not([open]) > summary");
    for (let n = await shut.count(); n > 0; n--) await shut.first().click();
    await page.waitForFunction(() => !document.querySelector("details:not([open])"));
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    for (const v of r.violations) problems.push(`every answer open (${scheme}): ${v.id} ${v.help}: ${v.nodes[0]?.target.join(" ")}`);
    await page.setViewportSize({ width: 390, height: 800 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push("the page scrolls sideways on a phone");
    step(`every answer open passes axe, and fits a phone (${scheme})`);
    await context.close();
  }

  // From inside the app: the header's link opens a new tab, so that work isn't lost.
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(base + "/");
  await page.fill("#name", "Test Person");
  await page.fill("#email", `help-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  const [tab] = await Promise.all([page.waitForEvent("popup"), page.getByRole("navigation", { name: "Organisation" }).getByRole("link", { name: "Help" }).click()]);
  await tab.getByRole("heading", { level: 1, name: "Help" }).waitFor();
  step("the app's header opens Help in a new tab");
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("Help page check passed");
} catch (e) {
  console.error("Help page check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
