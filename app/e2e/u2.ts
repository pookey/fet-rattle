// U2's check, in a real browser against the running app (docker compose up): generate an example, drag a lesson to another time,
// put it back, move one from its dialog, lock its room, generate again and find it where it was moved; axe on the grid and dialog.
//   npx tsx e2e/u2.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const EXAMPLE = "2006-2007"; // FET-5-official/Romania/Pedagogic-High-School-Tg-Mures: 677 activities, solved in seconds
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
const shot = async (name: string) => shots && (await page.screenshot({ path: `${shots}/u2-${name}.png` }));
const week = () => page.getByRole("region", { name: /^Week of/ });
const idOf = async (l: ReturnType<Page["locator"]>) => Number(/Activity (\d+)/.exec((await l.getAttribute("title")) ?? "")?.[1]);
const lessonById = (id: number) => week().locator(`.lesson[title^="Activity ${id}."]`);
/** Where a lesson is shown: its hour (the row of the cell it's in) and day. */
const placeOf = (id: number) =>
  lessonById(id).evaluate((el) => {
    const td = el.closest("td")!;
    const tr = td.parentElement as HTMLTableRowElement;
    return { row: [...tr.parentElement!.children].indexOf(tr), cell: Number(td.dataset.day) };
  });
const generate = async () => {
  await page.getByRole("link", { name: "Generate" }).first().click();
  await page.click("button:has-text('30 seconds')");
  const open = page.locator("a:has-text('Open the timetable')");
  const before = (await open.count()) ? await open.first().getAttribute("href") : null;
  await page.click("button:has-text('Start generating')");
  // The page may still show the last generation's result: wait for this one's.
  let href: string | null = null;
  for (let i = 0; i < 240 && (!href || href === before); i++) {
    await page.waitForTimeout(500);
    href = (await open.count()) ? await open.first().getAttribute("href") : null;
  }
  await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
  await page.goto(new URL(href!, page.url()).href);
  await week().locator(".lesson").first().waitFor();
};

try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `u2-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.click("text=Try an example");
  await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
  await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
  await page.getByRole("heading", { name: EXAMPLE }).waitFor();
  await generate();
  step("imported an example and generated it");

  // Drag the teacher's first lesson; while it's dragged, the times it can't start at say why. Drop it on the first free time
  // that it can start at.
  const first = week().locator(".lesson").first();
  const id = await idOf(first);
  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 20, { steps: 5 });
  const blocked = await week().locator("tbody td[title]").evaluateAll((tds) => tds.map((td) => td.getAttribute("title")).filter((t) => t && !/activities at the same time/.test(t)));
  // The first free time it can start at, by hour then day.
  const free = week().locator("tbody td[data-day]:not(:has(.lesson)):not([title])").first();
  const { to, toHour } = await free.evaluate((td) => ({ to: Number((td as HTMLElement).dataset.day), toHour: [...td.parentElement!.parentElement!.children].indexOf(td.parentElement!) }));
  const target = (await free.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.getByText("You moved 1 lesson and locked it there.").waitFor();
  await lessonById(id).getByLabel("Moved").waitFor();
  const at = await placeOf(id);
  if (at.row !== toHour || at.cell !== to) problems.push(`the dragged lesson shows at ${JSON.stringify(at)}, not hour ${toHour} of day ${to}`);
  await axe(page, "grid with a moved lesson");
  await shot("1-dragged");
  step(`dragged activity ${id} to hour ${toHour + 1} of day ${to + 1} (${blocked.length} times marked as not possible while dragging${blocked.length ? `, such as "${blocked[0]}"` : ""}); it shows there, marked as moved, and the page says to generate again`);

  await lessonById(id).click();
  await page.getByRole("dialog").waitFor();
  await axe(page, "lesson dialog");
  await shot("2-dialog");
  await page.getByRole("button", { name: "Put it back and unlock its time" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByText(/^You moved/).waitFor({ state: "detached" });
  step("put it back from its dialog");

  // Move it from the dialog to the first hour of a day it isn't on, where nothing stops it starting; the others say why not.
  const home = await placeOf(id);
  await lessonById(id).click();
  const days = await page.getByRole("dialog").getByLabel("Day").locator("option").count();
  await page.getByRole("dialog").getByLabel("Hour").selectOption({ index: 0 });
  let day = -1;
  const reasons: string[] = [];
  for (let d = days - 1; d >= 0 && day < 0; d--) {
    if (home.row === 0 && home.cell === d) continue;
    await page.getByRole("dialog").getByLabel("Day").selectOption({ index: d });
    if (await page.getByRole("button", { name: "Move and lock" }).isEnabled()) day = d;
    else reasons.push((await page.getByRole("dialog").locator("p.text-rose-700").textContent()) ?? "no reason given");
  }
  if (day < 0) throw new Error("the lesson can't be moved to the first hour of any other day: " + reasons.join("; "));
  await page.getByRole("button", { name: "Move and lock" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByText("You moved 1 lesson and locked it there.").waitFor();
  const hasRoom = await (async () => {
    await lessonById(id).click();
    const b = page.getByRole("button", { name: "Lock its room" });
    if (!(await b.count())) return (await page.keyboard.press("Escape"), false);
    await b.click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    return true;
  })();
  step(`moved it to the first hour of day ${day + 1} from its dialog${reasons.length ? ` (refused on ${reasons.length} other days: ${reasons[0]})` : ""}${hasRoom ? ", and locked its room" : ""}`);

  await generate();
  const after = await placeOf(id);
  if (after.row !== 0 || after.cell !== day) problems.push(`after generating again, activity ${id} is at ${JSON.stringify(after)}, not the first hour of day ${day + 1}`);
  if (await page.getByText(/^You moved/).count()) problems.push("after generating again, the page still says a lesson was moved");
  await lessonById(id).getByLabel("Locked").waitFor();
  await lessonById(id).click();
  await page.getByRole("dialog").getByText(hasRoom ? "its time and its room" : "its time", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await shot("3-generated");
  step("generated again: the lesson is where it was moved, locked");

  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByText(`Moved activity ${id} and locked it there`).first().waitFor();
  step("the history says what was moved");

  // The move's lock stays; unlock everything.
  await page.getByRole("link", { name: "Timetable", exact: true }).click();
  await lessonById(id).getByLabel("Locked").waitFor();
  const lockDialog = async () => {
    await page.getByRole("button", { name: "Lock or unlock" }).click();
    return page.getByRole("dialog");
  };
  let d = await lockDialog();
  await d.getByRole("radio", { name: "Unlock" }).click();
  await axe(page, "lock or unlock dialog");
  await d.getByRole("button", { name: "Unlock lessons" }).click();
  await d.waitFor({ state: "detached" });
  await lessonById(id).getByLabel("Locked").waitFor({ state: "detached" });
  step("unlocked every lesson");

  // Lock the first day's lessons only (FET's "Lock all activities of the selected days").
  d = await lockDialog();
  await d.getByText("Lessons on some days").click();
  await d.locator('input[type="checkbox"]').first().check();
  await shot("3b-lock-days");
  await d.getByRole("button", { name: "Lock lessons" }).click();
  await d.waitFor({ state: "detached" });
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByText("Locked the times and rooms of the lessons on one day").first().waitFor();
  await page.getByRole("link", { name: "Timetable", exact: true }).click();
  await week().locator(".lesson").first().waitFor();
  const byDay = await week().locator("td[data-day]").evaluateAll((tds) =>
    tds.map((td) => ({ day: Number((td as HTMLElement).dataset.day), locked: [...td.querySelectorAll(".lesson")].map((l) => !!l.querySelector("[aria-label='Locked']")) })),
  );
  const onDay1 = byDay.filter((c) => c.day === 0).flatMap((c) => c.locked);
  const later = byDay.filter((c) => c.day > 0).flatMap((c) => c.locked);
  if (!onDay1.length) problems.push("the teacher shown has no lessons on the first day, so locking by day wasn't checked");
  if (!onDay1.every(Boolean)) problems.push(`after locking the first day, not every lesson on it is locked: ${JSON.stringify(onDay1)}`);
  if (later.some(Boolean)) problems.push("after locking the first day, a lesson on another day is locked");
  d = await lockDialog();
  await d.getByRole("radio", { name: "Unlock" }).click();
  await d.getByRole("button", { name: "Unlock lessons" }).click();
  await d.waitFor({ state: "detached" });
  step(`locked the lessons of the first day only (${onDay1.length} lessons on it locked, none of ${later.length} on other days), then unlocked them`);

  // Lock the last lessons of the students' days (FET's "Lock all activities which end each students set's day"), then unlock them.
  const lockedNow = async () => (await week().locator(".lesson").evaluateAll((ls) => ls.map((l) => !!l.querySelector("[aria-label='Locked']")))) as boolean[];
  d = await lockDialog();
  await d.getByText("Last lessons of the students' days").click();
  await axe(page, "lock dialog, end of the students' days");
  await d.getByRole("button", { name: "Lock lessons" }).click();
  await d.waitFor({ state: "detached" });
  await week().locator("[aria-label='Locked']").first().waitFor();
  const ends = await lockedNow();
  if (ends.every(Boolean)) problems.push("locking the ends of the students' days locked every lesson shown");
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByText("Locked the times and rooms of the last lessons of the students' days").first().waitFor();
  await page.getByRole("link", { name: "Timetable", exact: true }).click();
  await week().locator(".lesson").first().waitFor();
  d = await lockDialog();
  await d.getByRole("radio", { name: "Unlock" }).click();
  await d.getByText("Last lessons of the students' days").click();
  await d.getByRole("button", { name: "Unlock lessons" }).click();
  await d.waitFor({ state: "detached" });
  await week().locator("[aria-label='Locked']").first().waitFor({ state: "detached" });
  step(`locked the last lessons of the students' days (${ends.filter(Boolean).length} of ${ends.length} lessons shown), then unlocked them`);

  // FET's advanced filter: lock only the activity of the first lesson shown, by a regular expression on its description; then
  // unlock it the same way. Axe in light and dark with the list of what the filter picks.
  const one = await idOf(week().locator(".lesson").first());
  d = await lockDialog();
  await d.getByText("Lessons an advanced filter picks").click();
  await d.getByRole("combobox", { name: "Row 1: how" }).selectOption("regexp");
  await d.getByRole("textbox", { name: "Row 1: text" }).fill(`^ *${one} - `);
  await d.getByText(/^1 activity picked/).waitFor();
  await d.getByText(/This adds 1 time and \d+ space locks/).waitFor();
  await axe(page, "lock dialog, advanced filter");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(500); // the colours fade over
  await axe(page, "lock dialog, advanced filter, dark");
  await shot("5-filter-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await shot("5-filter");
  await d.getByRole("button", { name: "Lock lessons" }).click();
  await d.waitFor({ state: "detached" });
  await lessonById(one).getByLabel("Locked").waitFor();
  const filterLocked = (await lockedNow()).filter(Boolean).length;
  if (filterLocked !== (await lessonById(one).count())) problems.push(`the filter for activity ${one} locked ${filterLocked} lessons shown`);
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByText("Locked the times and rooms of the lessons an advanced filter picks").first().waitFor();
  await page.getByRole("link", { name: "Timetable", exact: true }).click();
  await week().locator(".lesson").first().waitFor();
  d = await lockDialog();
  await d.getByRole("radio", { name: "Unlock" }).click();
  await d.getByText("Lessons an advanced filter picks").click();
  await d.getByRole("combobox", { name: "Row 1: what it searches" }).selectOption("detailed");
  await d.getByRole("combobox", { name: "Row 1: how" }).selectOption("regexp");
  await d.getByRole("textbox", { name: "Row 1: text" }).fill(`\\nId=${one}\\n`);
  await d.getByText(/This takes out 1 time and \d+ space locks/).waitFor();
  await d.getByRole("button", { name: "Unlock lessons" }).click();
  await d.waitFor({ state: "detached" });
  await lessonById(one).getByLabel("Locked").waitFor({ state: "detached" });
  step(`locked activity ${one} alone with FET's advanced filter (a regular expression on its description), then unlocked it by its detailed description`);

  // A copy for next year.
  await page.getByRole("button", { name: `Actions for ${EXAMPLE}` }).first().click();
  await page.getByRole("menuitem", { name: "Make a copy" }).click();
  await axe(page, "copy dialog");
  await shot("4-copy");
  await page.getByLabel("Name of the copy").fill("2007-2008");
  await page.getByRole("button", { name: "Make the copy" }).click();
  await page.getByRole("heading", { level: 1, name: "2007-2008" }).waitFor();
  await page.getByText("677").first().waitFor();
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByText(`Copied from ${EXAMPLE}, revision`).first().waitFor();
  step("made a copy for next year: a new timetable with the same 677 activities, whose history says where it came from");

  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("U2 browser check passed");
} catch (e) {
  await shot("failure");
  console.error("U2 check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
