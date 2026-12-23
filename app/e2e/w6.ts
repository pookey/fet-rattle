// W6 in real browsers against the running app (docker compose up): two people with one timetable open see each other and
// each other's changes without reloading; a generation's files as a zip; publishing a link, opening it signed out (also on
// a phone's screen), printing every week, and stopping it. Axe (WCAG 2.2 A and AA) in light and dark.
//   npx tsx e2e/w6.ts [http://localhost:8080] [--shots DIR]
// Made-up data only. Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const FILE = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples/FET-5-official/Denmark/small-school.fet");
const SEEDS = [1234567, 2345678, 3456789, 4567890, 5678901, 6789012];
const tag = Date.now().toString(36);

const browser = await chromium.launch();
const problems: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);
const expect = (ok: boolean, what: string) => {
  if (!ok) problems.push(what);
};

async function axe(page: Page, what: string) {
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => {
      localStorage.setItem("theme", s);
      (window as unknown as { __applyTheme?: () => void }).__applyTheme?.();
    }, scheme);
    await page.waitForTimeout(400); // buttons fade between colours
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    checked++;
    for (const v of r.violations) problems.push(`${what} (${scheme}): ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    if (shots) await page.screenshot({ path: path.join(shots, `w6-${what.replace(/\W+/g, "-")}-${scheme}.png`), fullPage: true });
  }
}

async function person(b: Browser, name: string, email: string, viewport = { width: 1440, height: 900 }) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push(`${name}: page error: ${e.message}`));
  if (email) {
    await page.goto(base);
    await page.fill("#name", name);
    await page.fill("#email", email);
    await page.click("button:has-text('Continue')");
    await page.waitForLoadState("networkidle");
  }
  return page;
}

const api = async (page: Page, method: string, url: string, data?: unknown) => {
  const r = await page.request.fetch(`${base}/api/v1${url}`, { method, data, headers: { Origin: base } });
  return { status: r.status(), body: await r.json().catch(() => null) };
};

try {
  step("two people open the same timetable and see each other");
  const ada = await person(browser, "Ada Owner", `w6-ada-${tag}@example.org`);
  const org = (await api(ada, "GET", "/me")).body.orgs[0].id;
  const up = await ada.request.post(`${base}/api/v1/orgs/${org}/timetables?name=small-school.fet`, { data: readFileSync(FILE), headers: { Origin: base, "Content-Type": "application/octet-stream" } });
  const tt = (await up.json()).id;
  await api(ada, "POST", `/orgs/${org}/invitations`, { email: `w6-ben-${tag}@example.org`, role: "editor" });
  const ben = await person(browser, "Ben Editor", `w6-ben-${tag}@example.org`);
  const ttUrl = `${base}/o/${org}/t/${tt}`;
  await ada.goto(ttUrl + "/data/teachers");
  await ben.goto(ttUrl + "/data/teachers");
  await ben.getByRole("img", { name: "Also here: Ada Owner" }).waitFor();
  await ada.getByRole("img", { name: "Also here: Ben Editor" }).waitFor();

  step("a change by one shows for the other without reloading, with who made it");
  const rev = (await api(ada, "GET", `/orgs/${org}/timetables/${tt}`)).body.headRevision;
  const add = await api(ada, "POST", `/orgs/${org}/timetables/${tt}/edits`, { base: rev, edit: { op: "add", what: "teacher", name: "A made-up teacher" } });
  expect(add.status === 201, `adding a teacher: ${add.status}`);
  await ben.getByText("Ada Owner added teacher A made-up teacher").waitFor();
  await ben.getByText("A made-up teacher", { exact: true }).first().waitFor();
  expect(await ben.getByText(`revision ${rev + 1}`).isVisible(), "the revision number didn't move on");
  await axe(ben, "together");

  step("a generation started by one shows its progress and result for the other");
  const job = (await api(ada, "POST", `/orgs/${org}/timetables/${tt}/jobs`, { timeLimitSeconds: 60, seeds: SEEDS })).body.id;
  await ben.goto(ttUrl + "/generate");
  await ben.getByRole("link", { name: "All FET's files (.zip)" }).waitFor({ timeout: 90_000 });
  const zip = await ben.request.get(`${base}/api/v1/orgs/${org}/jobs/${job}/zip`);
  expect(zip.headers()["content-type"] === "application/zip" && (await zip.body()).length > 10_000, "the zip is missing or small");

  step("the owner publishes it; signed out, the link shows it, on a desk and on a phone");
  await ada.goto(`${ttUrl}/view?job=${job}`);
  await ada.getByRole("button", { name: "Publish", exact: true }).click();
  const link = await ada.getByRole("link", { name: /\/p\// }).getAttribute("href");
  expect(!!link, "no link shown after publishing");
  await ben.goto(`${ttUrl}/view?job=${job}`);
  await ben.getByText("This timetable is published.").waitFor();
  expect((await ben.getByRole("button", { name: "Stop publishing" }).count()) === 0, "an editor is offered to stop publishing");
  const visitor = await person(browser, "visitor", "");
  await visitor.goto(link!);
  await visitor.getByRole("tab", { name: "Teachers" }).waitFor();
  expect((await visitor.locator(".lesson").count()) > 0, "the published page shows no lessons");
  await axe(visitor, "published");
  const phone = await person(browser, "phone", "", { width: 390, height: 844 });
  await phone.goto(link!);
  await phone.getByRole("tab", { name: "Students" }).click();
  await phone.locator(".lesson").first().waitFor();
  await axe(phone, "published on a phone");

  step("printing every teacher's week, a page each");
  await ada.goto(`${ttUrl}/view?job=${job}`);
  await ada.getByRole("link", { name: "Print all" }).click();
  await ada.getByRole("heading", { name: /^Print/ }).waitFor();
  const model = (await api(ada, "GET", `/orgs/${org}/timetables/${tt}/model`)).body.model;
  await ada.getByLabel("Leave out anyone with no lessons").uncheck();
  const weeks = await ada.locator("[aria-label^='Week of']").count();
  expect(weeks === model.teachers.length, `${weeks} weeks for ${model.teachers.length} teachers`);
  await axe(ada, "print");
  await ada.evaluate(() => {
    localStorage.setItem("theme", "dark");
    (window as unknown as { __applyTheme?: () => void }).__applyTheme?.();
  });
  await ada.emulateMedia({ media: "print" });
  const pdf = await ada.pdf({ landscape: true, format: "A4" }).catch(() => null);
  if (pdf && shots) await import("node:fs").then((fs) => fs.writeFileSync(path.join(shots, "w6-print.pdf"), pdf));
  expect(!pdf || pdf.length > 5_000, "printing made nothing");
  await ada.emulateMedia({ media: "screen" });

  step("stopping publishing: the link shows nothing");
  await ada.goto(`${ttUrl}/view?job=${job}`);
  await ada.getByRole("button", { name: "Stop publishing" }).click();
  await ada.getByRole("button", { name: "Publish", exact: true }).waitFor();
  await visitor.reload();
  await visitor.getByText("Nothing to show here").waitFor();
  await axe(visitor, "link stopped");
} catch (e) {
  problems.push("stopped: " + (e as Error).message.split("\n")[0]);
  if (shots) for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(shots, `w6-failed-${i}.png`) });
} finally {
  await browser.close();
}

console.log(`${checked} axe checks`);
if (problems.length) {
  console.log("Problems:\n" + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
console.log("W6 browser check passed");
