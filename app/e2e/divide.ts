// Dividing a year into groups in the browser (web/src/pages/tt/DivideYear.tsx), as FET's "Divide year" dialog: a new timetable,
// a year with an activity for one of its groups, divided by two categories; then divided again without that group, which says what
// it removes and asks first. Accessibility (axe) in light and dark.
//   npx tsx e2e/divide.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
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
    const menu = async (row: string, item: string) => {
      await page.getByRole("button", { name: `Actions for ${row}` }).first().click();
      await page.getByRole("menuitem", { name: item }).click();
    };
    const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/divide-${name}-${scheme}.png` }));
    await page.goto(base);
    await page.fill("#name", "Test Person");
    await page.fill("#email", `divide-${scheme}-${Date.now()}@example.org`);
    await page.click("button:has-text('Continue')");
    await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
    await page.getByRole("button", { name: "New timetable" }).click();
    await page.getByRole("textbox", { name: "Timetable's name" }).fill("Divided");
    await page.getByRole("button", { name: "Create timetable" }).click();
    await page.getByRole("heading", { level: 1, name: "Divided" }).waitFor();
    const url = page.url().replace(/\/$/, "");

    await page.goto(`${url}/data/students`);
    await page.getByRole("button", { name: "Add year" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Year 7");
    await page.getByRole("button", { name: "Add", exact: true }).last().click();
    await dialog().waitFor({ state: "detached" });
    await menu("Year 7", "Divide into groups");
    await dialog().getByRole("textbox", { name: "Category 1" }).fill("A\nB\nC");
    await dialog().getByRole("textbox", { name: "Category 2" }).fill("French\nGerman");
    await dialog().getByText("Makes 5 groups and 6 subgroups.").waitFor();
    await dialog().getByText("Subgroups such as Year 7 A French, Year 7 A German, Year 7 B French.").waitFor();
    await axe(page, `divide dialog (${scheme})`);
    await shot("dialog");
    await dialog().getByRole("textbox", { name: "Category 2" }).fill("French\nA");
    await dialog().getByText("Duplicate names not allowed (A appears a second time in category number 2, division number 2).").waitFor();
    await axe(page, `divide dialog refusing (${scheme})`);
    await dialog().getByRole("textbox", { name: "Category 2" }).fill("French\nGerman");
    await dialog().getByText("Makes 5 groups and 6 subgroups.").waitFor();
    await dialog().getByRole("button", { name: "Divide the year" }).click();
    await dialog().waitFor({ state: "detached" });
    for (const n of ["Year 7 A", "Year 7 German", "Year 7 C German"]) await page.getByRole("cell", { name: n, exact: true }).first().waitFor();
    step(`${scheme}: divided a new year by two categories into 5 groups and 6 subgroups; a duplicate division is refused with FET's message`);

    // An activity for Year 7 C, then divide without C.
    await page.goto(`${url}/data/subjects`);
    await page.getByRole("button", { name: "Add" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Maths");
    await page.getByRole("button", { name: "Add", exact: true }).last().click();
    await dialog().waitFor({ state: "detached" });
    await page.goto(`${url}/data/activities`);
    await page.getByRole("button", { name: "Add" }).click();
    await page.getByRole("combobox", { name: "Subject" }).selectOption("Maths");
    await dialog().getByRole("checkbox", { name: "Year 7 C", exact: true }).check();
    await dialog().getByRole("button", { name: "Add", exact: true }).click();
    await dialog().waitFor({ state: "detached" });
    await page.goto(`${url}/data/students`);
    await menu("Year 7", "Divide into groups");
    await dialog().getByRole("textbox", { name: "Category 1" }).fill("A\nB");
    await dialog().getByText("Groups: Year 7 C.").waitFor();
    await dialog().getByText(/With them go 1 activity/).waitFor();
    await axe(page, `divide dialog removing (${scheme})`);
    await shot("removing");
    await dialog().getByRole("button", { name: "Divide the year" }).click();
    await dialog().getByText("Tick the box above to confirm").waitFor();
    await dialog().getByRole("checkbox", { name: "Yes, divide Year 7 again and remove these" }).check();
    await dialog().getByRole("button", { name: "Divide the year" }).click();
    await dialog().waitFor({ state: "detached" });
    await page.getByRole("cell", { name: "Year 7 C", exact: true }).waitFor({ state: "detached" });
    await page.goto(`${url}/data/activities`);
    await page.getByText(/^No activities yet/).waitFor();
    await page.goto(`${url}/history`);
    await page.getByText("Divided year Year 7 into groups by 2 categories").first().waitFor();
    step(`${scheme}: divided it again without C: the dialog listed Year 7 C, its subgroups and its activity, asked first, and removed them`);
    await page.context().close();
  }
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("Divide year browser check passed");
} catch (e) {
  console.error("Divide year check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
