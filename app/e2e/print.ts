// The printed pages (web/src/components/PrintedWeeks.tsx) in a real browser against the running app (docker compose up): a file of
// FET's that carries its timetable, on several papers. Every lesson of every week must be on its page, no text cut off, and the
// PDF must have the sheets the page says, at the paper's size. Then the settings and logo are saved, come back after a reload, and
// are what a published link prints. Checked for accessibility (axe) in light and dark.
//   npx tsx e2e/print.ts [http://localhost:8080]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { lessonsOf, type PrintModel, type WeekView } from "../src/print/week.js";
import type { Placement } from "../src/translator/results.js";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const examples = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples");
const LOCKED = path.join(examples, "FET-5-mornings-afternoons/Algeria-old-format/3/Lycee_Salem_2_data_and_timetable.fet");
const SMALL = path.join(examples, "FET-5-official/Denmark/small-school.fet");
const browser = await chromium.launch();
const problems: string[] = [];
let checked = 0;
let weeks = 0;
const step = (s: string) => console.log("- " + s);
const expect = (ok: boolean, what: string) => void (ok || problems.push(what));

async function axe(page: Page, what: string) {
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => {
      localStorage.setItem("theme", s);
      (window as unknown as { __applyTheme: () => void }).__applyTheme();
    }, scheme);
    await page.waitForTimeout(400);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    checked++;
    for (const v of r.violations) problems.push(`${scheme} ${what}: ${v.id} (${v.impact}) ${v.help}; ${v.nodes.length} place(s), first: ${v.nodes[0]?.target.join(" ")}`);
  }
  await page.evaluate(() => localStorage.removeItem("theme"));
}

/** The PDF's pages, and the size of the first in millimetres. */
async function pdf(page: Page) {
  const text = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text)!;
  return { pages: Math.max(...[...text.matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1]))), width: (Number(box[1]) / 72) * 25.4, height: (Number(box[2]) / 72) * 25.4 };
}

/** What each week on the page shows, and whether any of it is cut off, as it is printed. */
async function sheets(page: Page) {
  await page.emulateMedia({ media: "print" });
  const seen = await page.evaluate(() => {
    return {
      sheets: document.querySelectorAll(".sheet").length,
      long: document.querySelectorAll(".sheet-long").length,
      weeks: [...document.querySelectorAll(".sheet-week")].map((w) => ({
        of: w.getAttribute("aria-label")!.replace("Week of ", ""),
        lessons: w.querySelectorAll(".sheet-lesson").length,
        cut: !w.closest(".sheet-long") && [w, w.querySelector(".sheet-grid")!, ...w.querySelectorAll(".sheet-lesson")].some((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1),
      })),
    };
  });
  await page.emulateMedia({ media: null });
  return seen;
}

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on("pageerror", (e) => problems.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|404)/.test(m.text()) && problems.push(m.text()));
const headers = { Origin: base };
const call = async (method: string, url: string, data?: unknown, type?: string) => {
  const r = await page.request.fetch(`${base}/api/v1${url}`, { method, headers: { ...headers, ...(type ? { "Content-Type": type } : {}) }, data: data as Buffer });
  if (!r.ok()) throw new Error(`${method} ${url}: ${r.status()} ${await r.text()}`);
  return r.json();
};
try {
  await call("POST", "/dev/sign-in", { email: `print-${Date.now()}@example.org`, name: "Test Person" });
  const org = (await call("GET", "/me")).orgs[0].id as string;
  const add = async (file: string) => (await call("POST", `/orgs/${org}/timetables?name=made-up.fet`, readFileSync(file), "application/octet-stream")).id as string;

  const tt = await add(LOCKED);
  const model = (await call("GET", `/orgs/${org}/timetables/${tt}/model`)).model as PrintModel & { timeConstraints: { type: string; values: Record<string, number> }[] };
  const placements: Placement[] = [];
  for (const c of model.timeConstraints) if (c.type === "ActivityPreferredStartingTime") placements.push({ activityId: c.values.ActivityId, day: c.values.Day, hour: c.values.Hour, room: "", realRooms: [] });
  const lists: Record<string, { name: string }[]> = { teachers: model.teachers, students: model.studentsSets };

  for (const [view, paper, turned, per] of [["teachers", "A4", "landscape", "1"], ["students", "A3", "landscape", "1"], ["teachers", "Letter", "portrait", "3"], ["teachers", "A4", "landscape", "4"]] as const) {
    step(`${view} on ${paper} ${turned}, ${per} to a sheet`);
    await page.goto(`${base}/o/${org}/t/${tt}/print?view=${view}`);
    await page.getByLabel("Paper").selectOption(paper);
    await page.getByLabel("Turned").selectOption(turned);
    await page.getByLabel("Weeks on a sheet").selectOption(per);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const s = await sheets(page);
    const want = lists[view].map((x) => ({ of: x.name, lessons: lessonsOf(model, placements, view as WeekView, x.name).length })).filter((x) => x.lessons);
    expect(JSON.stringify(s.weeks.map((w) => ({ of: w.of, lessons: w.lessons }))) === JSON.stringify(want), `${view}: the weeks or their lessons aren't the timetable's`);
    weeks += s.weeks.length;
    for (const w of s.weeks) expect(!w.cut, `${view} ${paper} ${per}: something of ${w.of} is cut off`);
    expect(s.sheets === Math.ceil(want.length / Number(per)), `${s.sheets} sheets for ${want.length} weeks, ${per} to a sheet`);
    expect((await page.getByText("will run on to another sheet").count()) === (s.long ? 1 : 0), `${s.long} long sheets, but the page doesn't say so rightly`);
    const p = await pdf(page);
    expect(s.long ? p.pages > s.sheets : p.pages === s.sheets, `${p.pages} pages printed for ${s.sheets} sheets, ${s.long} of them long`);
    const [w, h] = { A4: [297, 210], A3: [420, 297], Letter: [215.9, 279.4] }[paper];
    expect(Math.abs(p.width - w) < 1 && Math.abs(p.height - h) < 1, `${paper}: a page is ${p.width.toFixed(1)} by ${p.height.toFixed(1)} mm`);
    console.log(`  ${s.weeks.length} weeks on ${s.sheets} sheets (${s.long} long), ${p.pages} pages`);
  }

  step("settings, a logo, and choosing whose");
  const small = await add(SMALL);
  const job = (await call("POST", `/orgs/${org}/timetables/${small}/jobs`, { timeLimitSeconds: 60 })).id as string;
  for (let i = 0; i < 90 && !["finished", "failed"].includes((await call("GET", `/orgs/${org}/jobs/${job}`)).state); i++) await page.waitForTimeout(1000);
  await page.goto(`${base}/o/${org}/t/${small}/print?job=${job}&view=teachers`);
  await page.getByLabel("School's name").fill("Made-up School");
  await page.getByLabel("Under the name").fill("Autumn term");
  await page.getByLabel("Note at the foot").fill("Ask the office");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 30"><rect width="60" height="30" fill="teal"/></svg>`;
  await page.locator("input[type=file]").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await page.locator(".sheet-logo").first().waitFor();
  await page.getByRole("button", { name: "Save for everyone" }).click();
  await page.getByRole("button", { name: "Saved" }).waitFor();
  await axe(page, "print");
  await page.reload();
  await page.locator(".sheet-week").first().waitFor();
  const first = await page.locator(".sheet-week").first().innerText();
  for (const t of ["Made-up School", "Autumn term", "Ask the office"]) expect(first.includes(t), `"${t}" isn't on the page after a reload`);
  const all = await page.locator(".sheet-week").count();
  await page.getByText(`Printing all ${all}`).click();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await page.getByText("Nothing is chosen to print.").waitFor();
  await page.getByLabel("Whose weeks to print").getByRole("checkbox").first().check();
  await page.locator(".sheet-week").first().waitFor();
  expect((await page.locator(".sheet-week").count()) === 1, "choosing one teacher doesn't print one week");

  step("one week by its dates");
  const calendar = {
    terms: [{ name: "Autumn", start: "2026-09-07", end: "2026-12-18", firstWeek: null }],
    closed: [{ name: "School trip", start: "2026-09-16", end: "2026-09-16" }],
    // The file's first five days are Monday to Friday here; its others are on no weekday.
    days: model.days.map((d, i) => ({ name: d.name, week: 0, weekday: i < 5 ? i + 1 : null, bell: 0 })),
    bells: [{ name: "Usual", hours: model.hours.map((h, i) => ({ name: h.name, start: `${9 + i}:00`.padStart(5, "0"), end: `${9 + i}:45`.padStart(5, "0") })) }],
  };
  await call("PUT", `/orgs/${org}/timetables/${tt}/calendar`, { version: 0, calendar });
  await page.goto(`${base}/o/${org}/t/${tt}/print?view=teachers&week=2026-09-14`);
  await page.locator(".sheet-week").first().waitFor();
  await page.waitForTimeout(500);
  const dated = await page.locator(".sheet-week").first().innerText();
  for (const t of ["14 Sep", "18 Sep", "School trip", "09:00–09:45"]) expect(dated.includes(t) || dated.includes(t.replace(/^(\d+) (Sep)$/, "$2 $1")), `"${t}" isn't on a week printed by its dates: ${dated.slice(0, 300)}`);
  const byDate = await sheets(page);
  for (const w of byDate.weeks) {
    const n = lessonsOf(model, placements, "teachers", w.of).filter((l) => l.day !== null && l.day < 5 && l.day !== 2).length;
    expect(!w.cut && w.lessons === n, `${w.of} has ${w.lessons} lessons in the week of 14 September, not ${n}`);
  }

  step("the published link prints the same way");
  const link = (await call("POST", `/orgs/${org}/timetables/${small}/publish`, { job })).link as string;
  const visitor = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  visitor.on("pageerror", (e) => problems.push(String(e)));
  await visitor.goto(`${base}/p/${link}?view=teachers`);
  await visitor.locator(".lesson").first().waitFor();
  await visitor.waitForTimeout(500);
  const one = await sheets(visitor);
  expect(one.weeks.length === 1 && one.weeks[0].lessons > 0 && !one.weeks[0].cut, `one chosen teacher prints as ${JSON.stringify(one)}`);
  expect((await visitor.locator(".sheet-week").textContent())!.includes("Made-up School"), "the published page isn't headed with the saved name");
  expect(await visitor.locator(".sheet-logo").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), "the published page has no logo");
  expect((await pdf(visitor)).pages === 1, "one chosen teacher isn't one page");
  await visitor.getByLabel("Show all at once").check();
  await visitor.waitForTimeout(500);
  expect((await sheets(visitor)).sheets === all && (await pdf(visitor)).pages === all, "all at once isn't a page each");
  await axe(visitor, "published, all at once, on a phone");
} catch (e) {
  problems.push("stopped: " + (e as Error).message.split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
}
console.log(`${weeks} weeks and ${checked} axe checks`);
if (problems.length) {
  console.log(`${problems.length} problem(s):\n` + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
console.log("The printed pages check passed.");
