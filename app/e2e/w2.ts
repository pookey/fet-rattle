// W2's acceptance check, in a real browser against the running app (docker compose up): one of FET's examples of each mode
// imported, every screen opened, in light and in dark, and an accessibility check (axe, WCAG 2.2 A and AA) on each.
//   npx tsx e2e/w2.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

/** One example of each of FET's modes. All but the last carry a timetable of their own (no example of the terms mode does), so the grid shows it. */
const EXAMPLES = [
  { mode: "Days and hours", search: "FET-5-official/United-Kingdom/Hopwood/", name: "Hopwood" },
  { mode: "Mornings and afternoons", search: "mornings-afternoons/Morocco/1/farabi090909locked02", name: "farabi090909locked02" },
  { mode: "Block planning", search: "block-planning/by-Darren-McDonald/Blocks-8-overflow_data_and_timetable", name: "Blocks-8-overflow_data_and_timetable" },
  { mode: "Terms", search: "terms/1/puris_2020-2021_9_01", name: "puris_2020-2021_9_01", noTimetable: true },
];
/** A made-up file, as small as FET takes. */
const MADE_UP = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>Maths</Name></Subject></Subjects_List><Activities_List><Activity><Subject>Maths</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>1</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active></Activity></Activities_List></fet>`;
const SCREENS = [
  ["", "Overview"],
  ["generate", "Generate"],
  ["view?view=teachers", "Timetable by teacher"],
  ["view?view=students", "Timetable by students"],
  ["view?view=rooms", "Timetable by room"],
  ["data/time", "Days and hours"],
  ["data/subjects", "Subjects"],
  ["data/tags", "Activity tags"],
  ["data/teachers", "Teachers"],
  ["data/students", "Students"],
  ["data/rooms", "Rooms and buildings"],
  ["data/activities", "Activities"],
  ["data/time-constraints", "Time constraints"],
  ["data/space-constraints", "Space constraints"],
  ["history", "History"],
  ["statistics", "Statistics"],
];

const browser = await chromium.launch();
const errors: string[] = [];
const problems: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);

async function axe(page: Page, what: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  checked++;
  for (const v of r.violations) {
    problems.push(`${what}: ${v.id} (${v.impact}) ${v.help}; ${v.nodes.length} place(s), first: ${v.nodes[0]?.target.join(" ")} ${v.nodes[0]?.failureSummary?.split("\n")[1] ?? ""}`);
  }
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.locator("[aria-label='Loading']").first().waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
}

async function run(scheme: "light" | "dark") {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${scheme}: ${e}`));
  page.on("console", (m) => m.type() === "error" && !/status of (401|422)/.test(m.text()) && errors.push(`${scheme}: ${m.text()}`));
  const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/${scheme}-${name}.png` }));

  await page.goto(base);
  await settle(page);
  await axe(page, `${scheme} sign-in`);
  await shot("0-sign-in");
  await page.fill("#name", "Test Person");
  await page.fill("#email", `w2-${scheme}-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await settle(page);
  await axe(page, `${scheme} empty list`);
  await shot("1-empty");

  // Import: a file that is not FET's is refused with a message; a FET file is taken.
  const chooser = page.locator("input[type=file]").last();
  await chooser.setInputFiles({ name: "not-a-timetable.fet", mimeType: "text/xml", buffer: Buffer.from("<fet><Institution_Name>") });
  await page.getByRole("alert").filter({ hasText: "couldn't be imported" }).waitFor();
  await axe(page, `${scheme} import refused`);
  step(`${scheme}: a broken file is refused with a message`);

  for (const ex of EXAMPLES) {
    await page.goto(base);
    await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
    await page.click("text=Try an example");
    await page.fill("input[placeholder^='Search']", ex.search);
    await page.getByRole("dialog").getByRole("button", { name: new RegExp("^" + ex.name.replace(/_/g, "[ _]")) }).first().waitFor();
    if (ex === EXAMPLES[0]) {
      await axe(page, `${scheme} examples dialog`);
      await shot("2-examples");
    }
    await page.getByRole("dialog").getByRole("button", { name: new RegExp("^" + ex.name.replace(/_/g, "[ _]")) }).first().click();
    await page.getByRole("heading", { level: 1, name: new RegExp("^" + ex.name.replace(/_/g, "[ _]")) }).waitFor();
    const url = page.url().replace(/\/$/, "");
    let lessons = 0;
    for (const [path, label] of SCREENS) {
      await page.goto(path ? `${url}/${path}` : url);
      await settle(page);
      await axe(page, `${scheme} ${ex.mode} ${label}`);
      if (path.startsWith("view")) {
        lessons += await page.locator("table td .lesson").count();
        if ("noTimetable" in ex && !(await page.getByText("No timetable to show yet").count())) problems.push(`${scheme} ${ex.mode}: a file with no timetable doesn't say so`);
      }
      if (ex === EXAMPLES[0] || path === "view?view=students") await shot(`3-${ex.name}-${(path || "overview").replace(/[/?=]/g, "-")}`);
    }
    // Block planning may use days for teachers, so a teacher may have no lessons: the three views together must show some.
    if (!("noTimetable" in ex) && lessons === 0) problems.push(`${scheme} ${ex.mode}: the file's own timetable shows no lessons`);
    await page.goto(url);
    await page.getByText(ex.mode, { exact: true }).first().waitFor({ timeout: 10_000 }).catch(() => problems.push(`${scheme}: ${ex.name} doesn't show its mode, ${ex.mode}`));
    step(`${scheme}: ${ex.mode}: imported ${ex.name}, opened ${SCREENS.length} screens`);
  }

  // The list, with its cards, a card's menu, and its rename and delete dialogs.
  await page.goto(base);
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await settle(page);
  await page.locator("li.card").nth(EXAMPLES.length - 1).waitFor();
  await axe(page, `${scheme} list`);
  await shot("4-list");
  await chooser.setInputFiles({ name: "uploaded.fet", mimeType: "text/xml", buffer: Buffer.from(MADE_UP) });
  await page.getByRole("heading", { level: 1, name: "uploaded" }).waitFor();
  step(`${scheme}: a .fet file is imported by upload`);
  await page.goto(base);
  await page.getByRole("button", { name: "Actions for uploaded" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).waitFor();
  await axe(page, `${scheme} card menu`);
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Renamed upload");
  await axe(page, `${scheme} rename dialog`);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "Renamed upload" }).waitFor();
  await page.getByRole("button", { name: "Actions for Renamed upload" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await axe(page, `${scheme} delete dialog`);
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("link", { name: "Renamed upload" }).waitFor({ state: "detached" });
  step(`${scheme}: renamed and deleted a timetable`);

  await page.getByRole("button", { name: /your account/ }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).waitFor();
  await axe(page, `${scheme} account menu`);
  await page.keyboard.press("Escape");
  await context.close();
}

try {
  for (let i = 0; ; i++) {
    const ok = await fetch(base + "/api/v1/health").then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 60) throw new Error("the app doesn't answer at " + base);
    await new Promise((r) => setTimeout(r, 1000));
  }
  await run("light");
  await run("dark");
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  console.log(`${checked} accessibility checks run`);
  if (problems.length) {
    console.error(`W2 check failed, ${problems.length} problem(s):\n` + problems.map((p) => "  " + p).join("\n"));
    process.exitCode = 1;
  } else console.log("W2 check passed");
} catch (e) {
  console.error("W2 check failed:", e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
