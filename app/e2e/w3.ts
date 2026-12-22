// W3's check of the editing screens, in a real browser against the running app: each kind of edit made through its dialog, FET's
// refusal shown, the history with what changed, and a restore; an accessibility check (axe) on each dialog.
// (That the edits give the file FET would write is scripts/w3-check.py's part.)
//   npx tsx e2e/w3.ts [http://localhost:8080] [--shots DIR]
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
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|422)/.test(m.text()) && errors.push(m.text()));
const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/w3-${name}.png` }));
const dialog = () => page.getByRole("dialog");
const saved = async () => dialog().waitFor({ state: "detached" });
const menu = async (row: string, item: string) => {
  await page.getByRole("button", { name: `Actions for ${row}` }).first().click();
  await page.getByRole("menuitem", { name: item }).click();
};

try {
  for (let i = 0; !(await fetch(base + "/api/v1/health").then((r) => r.ok, () => false)); i++) {
    if (i > 60) throw new Error("the app doesn't answer at " + base);
    await new Promise((r) => setTimeout(r, 1000));
  }
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `w3-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.click("text=Try an example");
  await page.fill("input[placeholder^='Search']", "FET-5-official/United-Kingdom/Hopwood/");
  await page.getByRole("dialog").getByRole("button", { name: /^Hopwood/ }).first().click();
  await page.getByRole("heading", { level: 1, name: "Hopwood" }).waitFor();
  const url = page.url().replace(/\/$/, "");
  step("imported an example");

  // General
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Institution" }).fill("Made-up school");
  await axe(page, "general dialog");
  await page.getByRole("button", { name: "Save" }).click();
  await saved();
  await page.getByText("Made-up school").waitFor();
  step("changed the institution's name");

  // Teachers: add, refused duplicate, rename, remove with what goes with it
  await page.goto(`${url}/data/teachers`);
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("New teacher");
  await axe(page, "add teacher dialog");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await page.getByRole("cell", { name: "New teacher", exact: true }).waitFor();
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("New teacher");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await dialog().getByText("Could not insert item. Must be a duplicate").waitFor();
  await axe(page, "refused edit");
  await shot("refused");
  await page.getByRole("button", { name: "Cancel" }).click();
  step("added a teacher; a second of the same name is refused with FET's message");
  await menu("Adrian", "Rename");
  await page.getByRole("textbox", { name: "Name" }).fill("Adrian B");
  await page.getByRole("button", { name: "Rename" }).click();
  await saved();
  await page.getByRole("cell", { name: "Adrian B", exact: true }).waitFor();
  await menu("Adrian B", "Remove");
  await dialog().getByText("This also removes").waitFor();
  await axe(page, "remove dialog");
  await shot("remove");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await saved();
  await page.getByRole("cell", { name: "Adrian B", exact: true }).waitFor({ state: "detached" });
  step("renamed a teacher, then removed them with their activities");

  // Students: a year, a group in it, a subgroup
  await page.goto(`${url}/data/students`);
  await page.getByRole("button", { name: "Add year" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Year 99");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await menu("Year 99", "Add a group");
  await page.getByRole("textbox", { name: "Name" }).fill("Year 99 A");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await menu("Year 99 A", "Add a subgroup");
  await page.getByRole("textbox", { name: "Name" }).fill("Year 99 A1");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await page.getByRole("cell", { name: "Year 99 A1", exact: true }).first().waitFor();
  step("added a year, a group and a subgroup");

  // Activities
  await page.goto(`${url}/data/activities`);
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("combobox", { name: "Subject" }).selectOption({ index: 1 });
  await dialog().getByRole("checkbox", { name: "New teacher" }).check();
  await dialog().getByRole("textbox", { name: "Search students" }).fill("Year 99 A1");
  await dialog().getByRole("checkbox", { name: "Year 99 A1" }).check();
  await axe(page, "activity dialog");
  await shot("activity");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await page.getByRole("cell", { name: "New teacher", exact: true }).waitFor();
  step("added an activity");
  const lessonsBefore = await page.locator("tbody tr", { hasText: "New teacher" }).count();
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("combobox", { name: "Subject" }).selectOption({ index: 1 });
  await dialog().getByRole("checkbox", { name: "New teacher" }).check();
  await page.getByRole("spinbutton", { name: "Lessons a week" }).fill("3");
  await page.getByRole("spinbutton", { name: "Lesson 3: length in hours" }).fill("2");
  await dialog().getByText("Spreading the lessons over the week").waitFor();
  await axe(page, "split activity dialog");
  await shot("split-activity");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  for (let i = 0; i < 50 && (await page.locator("tbody tr", { hasText: "New teacher" }).count()) !== lessonsBefore + 3; i++) await page.waitForTimeout(200);
  if ((await page.locator("tbody tr", { hasText: "New teacher" }).count()) !== lessonsBefore + 3) problems.push("the split activity didn't add three lessons");
  step("added an activity split into three lessons a week");

  // Constraints: add one with the dialog's starting values, make it inactive, remove it
  await page.goto(`${url}/data/time-constraints`);
  await page.locator("tbody tr").first().waitFor();
  const before = await page.locator("tbody tr").count();
  const rowsBecome = async (n: number) => {
    for (let i = 0; i < 50 && (await page.locator("tbody tr").count()) !== n; i++) await page.waitForTimeout(200);
    return (await page.locator("tbody tr").count()) === n;
  };
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("textbox", { name: "Search kinds of constraint" }).fill("teacher max hours daily");
  await axe(page, "constraint kinds");
  await dialog().getByRole("button").filter({ hasText: /^Teacher max hours daily(A teacher|$)/ }).first().click();
  await page.getByRole("combobox", { name: "Teacher" }).selectOption("New teacher");
  const start = await page.getByRole("spinbutton", { name: /Max hours daily/i }).inputValue();
  if (start !== "5") problems.push(`Max hours daily starts at ${start}, FET's dialog starts at the number of hours, 5`);
  await axe(page, "constraint form");
  await shot("constraint");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await page.getByText(/New teacher/).first().waitFor();
  if (!(await rowsBecome(before + 1))) problems.push("the constraint wasn't added");
  await page.locator("tbody tr", { hasText: "New teacher" }).first().getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Make inactive" }).click();
  await page.locator("tbody tr", { hasText: "New teacher" }).getByText("No").waitFor();
  const row = page.locator("tbody tr", { hasText: "New teacher" }).first();
  await row.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await saved();
  if (!(await rowsBecome(before))) problems.push("the constraint wasn't removed");
  step("added a constraint with FET's starting values, made it inactive, removed it");
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("textbox", { name: "Search kinds of constraint" }).fill("teacher occupies max sets");
  await dialog().getByRole("button", { name: /^Teacher occupies max sets/i }).first().click();
  await page.getByRole("combobox", { name: "Teacher" }).selectOption("New teacher");
  const cells = dialog().getByRole("region").getByRole("button");
  await cells.nth(0).click();
  await cells.nth(1).click();
  await dialog().getByRole("button", { name: "New set" }).click();
  await cells.nth(10).click();
  await axe(page, "sets of times");
  await shot("sets-of-times");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  if (!(await rowsBecome(before + 1))) problems.push("the constraint with sets of times wasn't added");
  step("added a constraint with two sets of times");

  // Rooms and buildings, details, a teacher's subjects, the names of days
  await page.goto(`${url}/data/rooms`);
  await page.getByRole("button", { name: "Add" }).last().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Made-up building");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await page.getByRole("button", { name: "Add" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Room 999");
  await page.getByRole("combobox", { name: "Building" }).selectOption("Made-up building");
  await page.getByRole("spinbutton", { name: /Capacity/ }).fill("28");
  await axe(page, "room dialog");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await saved();
  await page.getByRole("cell", { name: "Room 999", exact: true }).waitFor();
  await menu("Room 999", "Make virtual");
  await page.getByRole("group", { name: /^Set 1/ }).getByRole("checkbox").nth(0).check();
  await page.getByRole("group", { name: /^Set 1/ }).getByRole("checkbox").nth(1).check();
  await page.getByRole("group", { name: /^Set 2/ }).getByRole("checkbox").nth(1).check();
  await axe(page, "virtual room dialog");
  await page.getByRole("button", { name: "Save" }).click();
  await saved();
  await page.getByText("2 sets of real rooms").first().waitFor();
  await menu("Room 999", "Make real");
  await page.getByRole("button", { name: "Make real" }).click();
  await saved();
  step("made a room virtual with two sets of real rooms, then real again");
  await menu("Room 999", "Details");
  await page.getByRole("textbox", { name: "Long name" }).fill("The made-up room");
  await page.getByRole("button", { name: "Save" }).click();
  await saved();
  await page.getByRole("cell", { name: "The made-up room", exact: true }).waitFor();
  await menu("Room 999", "Remove");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await saved();
  await page.getByRole("cell", { name: "Room 999", exact: true }).waitFor({ state: "detached" });
  step("added a building and a room, gave the room a long name, removed it");
  await page.goto(`${url}/data/teachers`);
  await menu("New teacher", "Subjects and hours");
  await page.getByRole("spinbutton", { name: /Target number/ }).fill("12");
  await dialog().getByRole("checkbox").first().check();
  await axe(page, "teacher subjects dialog");
  await page.getByRole("button", { name: "Save" }).click();
  await saved();
  await page.locator("tbody tr", { hasText: "New teacher" }).getByText("12").waitFor();
  step("gave a teacher a target number of hours and a subject");
  await page.goto(`${url}/data/time`);
  await page.getByRole("button", { name: "Change days and hours" }).click();
  await page.getByRole("textbox", { name: "Days: name 1" }).fill("Mon");
  await axe(page, "names of days dialog");
  await page.getByRole("button", { name: "Save" }).click();
  await saved();
  await page.getByRole("cell", { name: "Mon", exact: true }).waitFor();
  await page.getByRole("button", { name: "Change days and hours" }).click();
  await page.getByRole("textbox", { name: "Days: name 2" }).fill("Mon");
  await page.getByRole("button", { name: "Save" }).click();
  await dialog().getByText("Duplicate names not allowed (the day number 2 has the same name as the day number 1).").waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  step("renamed a day; a duplicate name is refused with FET's message");
  const hoursBefore = await page.locator("tbody").nth(1).locator("tr").count();
  await page.getByRole("button", { name: "Change days and hours" }).click();
  await page.getByRole("button", { name: "Add hour" }).click();
  await dialog().getByText(`Hours (${hoursBefore + 1})`).waitFor();
  await page.getByRole("group", { name: /^Days/ }).getByRole("button", { name: /^Remove/ }).last().click();
  await dialog().getByText("Some constraints no longer fit").or(dialog().getByText("Days (")).first().waitFor();
  await page.waitForTimeout(500);
  await axe(page, "days and hours dialog, one day fewer and one hour more");
  await shot("days-hours");
  await page.getByRole("button", { name: "Save" }).click();
  await saved();
  await page.getByRole("cell", { name: `Hour ${hoursBefore + 1}`, exact: true }).waitFor();
  step("took away a day and added an hour; the constraints that no longer fit are changed or removed as in FET");

  // History: what changed, and a restore
  await page.goto(`${url}/history`);
  await page.getByText("Renamed Adrian to Adrian B").waitFor();
  await page.getByRole("button", { name: /What changed in revision 3/ }).click();
  await page.getByText("+ New teacher").waitFor();
  await axe(page, "history");
  await shot("history");
  const revisions = await page.locator("ol > li").count();
  await page.locator("ol > li", { hasText: "Renamed Adrian to Adrian B" }).getByRole("button", { name: "Restore" }).click();
  await page.getByText(/Restored revision/).waitFor();
  if ((await page.locator("ol > li").count()) !== revisions + 1) problems.push("restoring didn't add a revision");
  await page.goto(`${url}/data/teachers`);
  await page.getByRole("cell", { name: "Adrian B", exact: true }).waitFor();
  step(`history shows ${revisions} revisions and what changed; restoring one brought Adrian B back`);

  // A new empty timetable, and the organisation's download
  const org = new URL(url).pathname.split("/")[2];
  await page.goto(`${base}/o/${org}`);
  await page.getByRole("button", { name: "New timetable" }).click();
  await page.getByRole("textbox", { name: "Timetable's name" }).fill("Next year");
  await page.getByRole("button", { name: "One more day" }).click();
  await axe(page, "new timetable dialog");
  await page.getByRole("button", { name: "Create timetable" }).click();
  await page.getByRole("heading", { level: 1, name: "Next year" }).waitFor();
  await page.getByRole("heading", { name: "Getting started" }).waitFor();
  await axe(page, "getting started");
  await page.getByRole("link", { name: /^Generate/ }).first().click();
  await page.getByRole("link", { name: "Add activities" }).click();
  await page.getByText(/^No activities yet/).waitFor();
  await page.getByRole("link", { name: "Overview" }).click();
  await page.goto(`${page.url().replace(/\/$/, "")}/data/time`);
  await page.getByRole("cell", { name: "Saturday", exact: true }).waitFor();
  step("started a new empty timetable with six days; its overview says what to add first, and generating asks for activities");
  await page.goto(`${base}/o/${org}/people`);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download everything (.zip)" }).click()]);
  const zip = await download.path().then((p) => import("node:fs").then((fs) => fs.readFileSync(p)));
  if (zip.subarray(0, 2).toString() !== "PK" || zip.length < 1000) problems.push("the organisation's download isn't a zip");
  await axe(page, "people page");
  step(`downloaded everything the organisation holds (${Math.round(zip.length / 1024)} KB)`);
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) {
    console.error("W3 check failed:\n" + problems.map((p) => "  " + p).join("\n"));
    process.exitCode = 1;
  } else console.log("W3 browser check passed");
} catch (e) {
  await shot("failure");
  console.error("W3 check failed:", e, problems);
  process.exitCode = 1;
} finally {
  await browser.close();
}
