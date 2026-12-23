// Activity planning in a real browser against the running app (docker compose up): FET's 2006-2007 example; the table and the
// teachers' table; a cell's activities; a new teacher for a cell, a swap of two cells' teachers, deleting a cell's activities,
// adding one from a cell, each checked in the table and the history; axe in light and dark on the page and the dialogs.
//   npx tsx e2e/planning.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const EXAMPLE = "2006-2007";
const problems: string[] = [];
const errors: string[] = [];
const step = (s: string) => console.log("- " + s);
async function axe(page: Page, what: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    for (const v of r.violations) problems.push(`${what} (${scheme}): ${v.id} (${v.impact}) ${v.help}: ${v.nodes[0]?.target.join(" ")}`);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|422)/.test(m.text()) && errors.push(m.text()));
const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/planning-${name}.png` }));
const table = () => page.getByRole("region", { name: "Students sets by subjects" });
const cellButton = (students: string, subject: string) => table().getByRole("button", { name: new RegExp(`^${students}, ${subject}:`) }).first();
/** After an action, the cell's dialog comes back: close it. */
const closeCell = async () => {
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Add an activity" }).waitFor();
  await page.waitForTimeout(300);
  await d.getByRole("button", { name: "Close" }).click();
  await d.waitFor({ state: "detached" });
};
const history = async (text: string) => {
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByText(text).first().waitFor();
  await page.getByRole("link", { name: "Activity planning" }).click();
  await table().waitFor();
};

try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `planning-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.click("text=Try an example");
  await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
  await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
  await page.getByRole("heading", { name: EXAMPLE }).waitFor();
  await page.getByRole("link", { name: "Activity planning" }).click();
  await table().waitFor();
  // The example's activities are of subgroups, which FET doesn't show at first: the page says so.
  await page.getByRole("button", { name: "Show the subgroups" }).click();
  // The first cell with activities: its students set and subject.
  const first = table().getByRole("button", { name: /^[^,]+, [^:]+: \d/ }).first();
  const label = (await first.getAttribute("aria-label"))!;
  const [, students, subject] = /^([^,]+), ([^:]+):/.exec(label)!;
  step(`the table shows; the first filled cell is ${students}, ${subject}: "${label}"`);
  await shot("1-table");
  await axe(page, "planning page");

  // A cell's activities, and a new teacher for them.
  await cellButton(students, subject).click();
  let d = page.getByRole("dialog");
  await d.getByRole("heading", { name: `${students} · ${subject}` }).waitFor();
  const n = await d.getByRole("list", { name: "Activities" }).locator("li").count();
  await axe(page, "cell dialog");
  await shot("2-cell");
  await d.getByRole("button", { name: "Give them a new teacher" }).click();
  d = page.getByRole("dialog");
  await d.getByText(/activit(y|ies) selected/).waitFor();
  const teacher = await d.getByLabel(/New teacher/).locator("option").nth(0).textContent();
  await axe(page, "new teacher dialog");
  await shot("3-teacher");
  const box = d.getByRole("checkbox");
  if (await box.count()) await box.first().check();
  await d.getByRole("button", { name: "Change" }).click();
  await page.getByRole("heading", { name: /^Give activities a new teacher/ }).waitFor({ state: "detached" });
  await closeCell();
  await history(`Activity planning: gave the activities of ${students} ${subject} the teacher ${teacher}`);
  if (!(await cellButton(students, subject).getAttribute("aria-label"))!.includes(teacher!)) problems.push(`after the new teacher, the cell doesn't name ${teacher}`);
  step(`gave the ${n} activities of ${students}, ${subject} the teacher ${teacher}; the cell and the history say so`);

  // Swap that cell's teachers with another subject's of the same set.
  await cellButton(students, subject).click();
  d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Swap teachers with…" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("With the students set").selectOption(students);
  const other = await page.evaluate(
    ([st, su]) => [...document.querySelectorAll<HTMLButtonElement>("[aria-label]")].map((b) => b.getAttribute("aria-label")!).find((l) => l.startsWith(`${st}, `) && !l.startsWith(`${st}, ${su}:`) && /: \d/.test(l)),
    [students, subject],
  );
  const otherSubject = /^[^,]+, ([^:]+):/.exec(other!)![1];
  await d.getByLabel("With the subject").selectOption(otherSubject);
  await page.waitForTimeout(800);
  await axe(page, "swap dialog");
  const empty = d.getByRole("checkbox");
  if (await empty.count()) await empty.first().check();
  const warning = await d.getByText("FET won't swap these").count();
  await d.getByRole("button", { name: "Swap" }).click();
  if (warning) {
    await d.getByText(/Cannot change teachers/).first().waitFor();
    await d.getByRole("button", { name: "Cancel" }).click();
    await closeCell();
    step(`swapping with ${otherSubject} was refused with FET's warning, as its cells have different teachers`);
  } else {
    await page.getByRole("heading", { name: /^Swap teachers/ }).waitFor({ state: "detached" });
    await closeCell();
    await history(`Activity planning: swapped the teachers of ${students} ${subject} and ${students} ${otherSubject}`);
    step(`swapped the teachers of ${students} ${subject} and ${otherSubject}; the history says so`);
  }

  // Delete the cell's activities, then add one from the empty cell.
  await cellButton(students, subject).click();
  d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Delete them" }).click();
  d = page.getByRole("dialog");
  await d.getByText(/activit(y|ies) selected/).waitFor();
  for (const b of await d.getByRole("checkbox").all()) await b.check();
  await page.waitForTimeout(600);
  await axe(page, "delete dialog");
  await shot("4-delete");
  await d.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("heading", { name: /^Delete activities/ }).waitFor({ state: "detached" });
  await closeCell();
  await history(`Activity planning: deleted the activities of ${students} ${subject}`);
  if (!(await cellButton(students, subject).getAttribute("aria-label"))!.endsWith(": none")) problems.push("after deleting, the cell isn't empty");
  await cellButton(students, subject).click();
  d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Add an activity" }).click();
  d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("heading", { name: "Add an activity" }).waitFor({ state: "detached" });
  await closeCell();
  await table().waitFor();
  await page.waitForTimeout(500);
  const after = (await cellButton(students, subject).getAttribute("aria-label"))!;
  if (!/: 1(;|$| )/.test(after)) problems.push(`after adding from the cell, it reads "${after}"`);
  step(`deleted the cell's activities, then added one from it, with its set and subject filled in: "${after}"`);

  // The options, the activities without teachers or students, and a teacher.
  await page.getByRole("button", { name: "Show and hide" }).click();
  await axe(page, "show and hide");
  await page.getByLabel("Subjects as rows").check();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Without teachers or students" }).click();
  await page.getByRole("dialog").getByText(/activities without/i).first().waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "Teachers" }).getByRole("button").first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Change the target hours" }).click();
  await axe(page, "target dialog");
  await page.keyboard.press("Escape");
  step("swapped the axes, listed the activities without teachers or students, opened a teacher's target");

  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("Activity planning browser check passed");
} catch (e) {
  await shot("failure");
  console.error("Activity planning check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
