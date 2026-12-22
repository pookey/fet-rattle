// The generation order page (web/src/pages/tt/GenerationOrder.tsx), FET's "group activities in the initial order": add an item of two
// activities, refuse one of a single activity with FET's message, move, make inactive, comment, remove; the history says each.
// Accessibility (axe) in light and dark.
//   npx tsx e2e/order.ts [http://localhost:8080] [--shots DIR]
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

const browser = await chromium.launch();
try {
  for (const scheme of ["light", "dark"] as const) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    const dialog = () => page.getByRole("dialog");
    const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/order-${name}-${scheme}.png` }));
    const menu = async (n: number, item: string) => {
      await page.getByRole("button", { name: `Actions for item ${n}` }).click();
      await page.getByRole("menuitem", { name: item }).click();
    };
    await page.goto(base);
    await page.fill("#name", "Test Person");
    await page.fill("#email", `order-${scheme}-${Date.now()}@example.org`);
    await page.click("button:has-text('Continue')");
    await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
    await page.click("text=Try an example");
    await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
    await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
    await page.getByRole("heading", { name: EXAMPLE }).waitFor();
    const url = page.url().replace(/\/$/, "");

    await page.getByRole("link", { name: "Generation order" }).first().click();
    await page.getByRole("heading", { name: "Generation order" }).waitFor();
    await page.getByText("No items").waitFor();
    await axe(page, `generation order, empty (${scheme})`);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const boxes = dialog().getByRole("checkbox");
    await boxes.nth(4).check();
    await dialog().getByRole("button", { name: "Add", exact: true }).click();
    await dialog().getByText("Only one selected activity").waitFor();
    await boxes.nth(1).check();
    await axe(page, `add item dialog (${scheme})`);
    await shot("dialog");
    await dialog().getByRole("button", { name: "Add", exact: true }).click();
    await dialog().waitFor({ state: "detached" });
    const first = (await page.locator("ol > li").first().textContent()) ?? "";
    if (!/→/.test(first)) problems.push(`the new item doesn't list two activities: ${first}`);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await dialog().getByRole("checkbox").nth(2).check();
    await dialog().getByRole("checkbox").nth(3).check();
    await dialog().getByRole("button", { name: "Add", exact: true }).click();
    await dialog().waitFor({ state: "detached" });
    await page.locator("ol > li").nth(1).waitFor();
    step(`${scheme}: added two items; one activity alone was refused with FET's message`);

    await menu(2, "Move up");
    await page.waitForFunction((t) => document.querySelector("ol > li")?.textContent !== t, first);
    await menu(1, "Make inactive");
    await page.getByText("Inactive", { exact: true }).waitFor();
    await menu(1, "Comments");
    await dialog().getByRole("textbox", { name: "Comments" }).fill("Labs first");
    await dialog().getByRole("button", { name: "Save" }).click();
    await dialog().waitFor({ state: "detached" });
    await page.getByText("Labs first").waitFor();
    await axe(page, `generation order with items (${scheme})`);
    await shot("page");
    await menu(1, "Remove");
    await page.getByText("Labs first").waitFor({ state: "detached" });
    if ((await page.locator("ol > li").count()) !== 1) problems.push("removing an item didn't leave one item");
    step(`${scheme}: moved the second item up, made it inactive, commented it, removed it`);

    await page.goto(`${url}/history`);
    for (const t of ["Added a generation order item", "Moved generation order item 2 up", "Made generation order item 1 inactive", "Removed generation order item 1"]) await page.getByText(t).first().waitFor();
    step(`${scheme}: the history says each change`);
    await page.context().close();
  }
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("Generation order browser check passed");
} catch (e) {
  console.error("Generation order check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
