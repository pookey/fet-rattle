// FET's "Spread the activities evenly over the week" and "Remove redundant constraints" in the browser (web/src/pages/tt/SpreadTools.tsx),
// on one of FET's examples: the preview lists what goes and what is added, spreading changes the constraints, the history says so.
// Accessibility (axe) in light and dark.
//   npx tsx e2e/spread.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const EXAMPLE = "2006-2007"; // FET-5-official/Romania/Pedagogic-High-School-Tg-Mures
const problems: string[] = [];
const errors: string[] = [];
const step = (s: string) => console.log("- " + s);
async function axe(page: Page, what: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of r.violations) problems.push(`${what}: ${v.id} (${v.impact}) ${v.help}: ${v.nodes[0]?.target.join(" ")}`);
}
const count = async (page: Page, title: string) => Number(((await page.getByRole("dialog").getByText(new RegExp(`^${title} \\(\\d+\\)$`)).textContent()) ?? "").match(/\((\d+)\)/)![1]);

const browser = await chromium.launch();
try {
  for (const scheme of ["light", "dark"] as const) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    const dialog = () => page.getByRole("dialog");
    const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/spread-${name}-${scheme}.png` }));
    await page.goto(base);
    await page.fill("#name", "Test Person");
    await page.fill("#email", `spread-${scheme}-${Date.now()}@example.org`);
    await page.click("button:has-text('Continue')");
    await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
    await page.click("text=Try an example");
    await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
    await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
    await page.getByRole("heading", { name: EXAMPLE }).waitFor();
    const url = page.url().replace(/\/$/, "");

    await page.goto(`${url}/data/time-constraints`);
    await page.getByRole("button", { name: "Spread split lessons" }).click();
    await dialog().getByText(/^Added \(\d+\)$/).waitFor();
    const removed = await count(page, "Removed");
    const added = await count(page, "Added");
    await dialog().getByRole("checkbox", { name: "Split in 2: at least 2 days apart" }).check();
    await dialog().getByRole("spinbutton", { name: "Weight for 2 parts" }).fill("90");
    await page.waitForFunction((n) => {
      const t = [...document.querySelectorAll("[role=dialog] p")].map((p) => p.textContent ?? "").find((x) => /^Added \(\d+\)$/.test(x));
      return t && Number(t.match(/\d+/)![0]) > n;
    }, added);
    const added2 = await count(page, "Added");
    await axe(page, `spread dialog (${scheme})`);
    await shot("dialog");
    await dialog().getByRole("spinbutton", { name: "All parts on different days" }).fill("101");
    await dialog().getByText("Invalid weight (percentage) for all split activities - must be real number >=0.0 and <=100.0").waitFor();
    await dialog().getByRole("spinbutton", { name: "All parts on different days" }).fill("95");
    await dialog().getByText(/^Added \(\d+\)$/).waitFor();
    await page.waitForTimeout(600);
    await dialog().getByRole("button", { name: "Spread the lessons" }).click();
    await dialog().waitFor({ state: "detached" });
    step(`${scheme}: spread the split lessons of ${EXAMPLE}: ${removed} min days constraints replaced by ${added}, ${added2} with "2 parts 2 days apart"; a weight over 100% refused with FET's message`);

    await page.getByRole("button", { name: "Remove redundant" }).click();
    await dialog().getByText(/^Made 0% \(\d+\)$/).waitFor();
    const redundant = await count(page, "Made 0%");
    await axe(page, `redundant dialog (${scheme})`);
    await dialog().getByRole("button", { name: "Make them 0%" }).click();
    if (redundant) await dialog().waitFor({ state: "detached" });
    else {
      await dialog().getByText("There are no redundant constraints of type min days or min half days between activities").waitFor();
      await dialog().getByRole("button", { name: "Cancel" }).click();
    }
    step(`${scheme}: remove redundant constraints listed ${redundant}${redundant ? " and made them 0%" : ", and said so with FET's message"}`);

    await page.goto(`${url}/history`);
    await page.getByText("Spread the split lessons over the week (all parts on different days at 95%, 2 parts 2 days apart at 90%)").first().waitFor();
    step(`${scheme}: the history says how the lessons were spread`);
    await page.context().close();
  }
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("Spread browser check passed");
} catch (e) {
  console.error("Spread check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
