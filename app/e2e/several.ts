// One constraint for several teachers or students sets at once (edit addConstraintForEach, the constraint dialog's "Several")
// in a real browser against the running app (docker compose up), on FET's small Danish example: "Teacher max hours daily" for
// the teachers of a subject, chosen with the quick choice; then "Teacher not available" for every teacher, which FET refuses as
// a duplicate for a teacher who has one already, so none is added; then "Students set max hours daily" for all years.
// Checked against the model the API gives, and for accessibility (axe) in light and dark.
//   npx tsx e2e/several.ts [http://localhost:8080]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const FILE = path.resolve(import.meta.dirname, "../../upstream/fet-7.14.1/examples/FET-5-official/Denmark/small-school.fet");
const browser = await chromium.launch();
const errors: string[] = [];
const problems: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);

async function axe(page: Page, what: string) {
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => {
      localStorage.setItem("theme", s);
      (window as unknown as { __applyTheme: () => void }).__applyTheme();
    }, scheme);
    await page.waitForTimeout(500);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    checked++;
    for (const v of r.violations) problems.push(`${scheme} ${what}: ${v.id} (${v.impact}) ${v.help}; ${v.nodes.length} place(s), first: ${v.nodes[0]?.target.join(" ")}`);
  }
  await page.evaluate(() => {
    localStorage.removeItem("theme");
    (window as unknown as { __applyTheme: () => void }).__applyTheme();
  });
}

type C = { type: string; weight: number; values: Record<string, unknown>; comments: string };
type M = { teachers: { name: string }[]; subjects: { name: string }[]; studentsSets: { name: string; level: number }[]; activities: { subject: string; teachers: string[] }[]; timeConstraints: C[] };

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `several-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "small-school.fet", mimeType: "text/xml", buffer: readFileSync(FILE) });
  await page.getByRole("heading", { level: 1, name: /^small.school/i }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  const model = async () => ((await (await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/model`)).json()) as { model: M }).model;
  const m0 = await model();
  const add = async (kind: RegExp) => {
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Search kinds of constraint").fill("");
    await d.getByRole("button", { name: kind }).first().click();
    return page.getByRole("dialog");
  };

  step("teacher max hours daily for the teachers of a subject");
  await page.goto(url + "/data/time-constraints");
  let d = await add(/^Teacher max hours daily/);
  await d.getByLabel("Several teachers, one constraint each").check();
  const subject = m0.subjects.find((s) => new Set(m0.activities.filter((a) => a.subject === s.name).flatMap((a) => a.teachers)).size >= 2)!.name;
  const want = m0.teachers.map((t) => t.name).filter((t) => m0.activities.some((a) => a.subject === subject && a.teachers.includes(t)));
  await d.getByLabel("Choose the teachers of a subject").selectOption(subject);
  await d.getByText(`(${want.length} chosen)`).waitFor();
  await d.getByLabel("Max hours daily", { exact: false }).first().fill("3");
  await axe(page, "several teachers");
  await d.getByRole("button", { name: `Add ${want.length} constraints` }).click();
  await d.waitFor({ state: "detached" });
  const m1 = await model();
  const added = m1.timeConstraints.slice(m0.timeConstraints.length);
  if (JSON.stringify(added.map((c) => [c.type, c.values.Teacher, c.values.MaxHoursDaily])) !== JSON.stringify(want.map((t) => ["TeacherMaxHoursDaily", t, 3])))
    problems.push(`added ${JSON.stringify(added.map((c) => [c.type, c.values.Teacher, c.values.MaxHoursDaily]))}, wanted ${want.join(",")} at 3`);

  step("not available for every teacher, refused for one that has it already");
  // The example has none: one teacher gets theirs first, through the API.
  const has = m1.teachers[1].name;
  const r = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/edits`, {
    headers: { origin: base },
    data: { edit: { op: "addConstraint", space: false, constraint: { type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: "", values: { Teacher: has, Slots: [{ day: 0, hour: 0 }] } } } },
  });
  if (!r.ok()) problems.push(`adding ${has}'s not available times: ${r.status()}`);
  const m1b = await model();
  await page.reload();
  d = await add(/^Teacher not available/);
  await d.getByLabel("Several teachers, one constraint each").check();
  await d.getByRole("button", { name: "All teachers" }).click();
  await d.getByRole("button", { name: `Add ${m1.teachers.length} constraints` }).click();
  {
    await d.getByText(`${has}: Constraint NOT added - duplicate`).waitFor();
    const m2 = await model();
    if (m2.timeConstraints.length !== m1b.timeConstraints.length) problems.push("some were added although one was refused");
    await d.getByRole("button", { name: "Cancel" }).click();
  }

  step("students set max hours daily for all years");
  d = await add(/^Students set max hours daily/);
  await d.getByLabel("Several students sets, one constraint each").check();
  await d.getByRole("button", { name: "All years" }).click();
  const years = m1b.studentsSets.filter((s) => s.level === 0).map((s) => s.name);
  await d.getByLabel("Max hours daily", { exact: false }).first().fill("3");
  await d.getByRole("button", { name: years.length > 1 ? `Add ${years.length} constraints` : "Add" }).click();
  await d.waitFor({ state: "detached" });
  const m3 = await model();
  const y = m3.timeConstraints.slice(m1b.timeConstraints.length).map((c) => c.values.Students);
  if (JSON.stringify(y) !== JSON.stringify(years)) problems.push(`years ${JSON.stringify(y)}, wanted ${JSON.stringify(years)}`);
  await page.goto(url + "/history");
  await page.getByText(`Added a time constraint for each of ${want.length}`).waitFor();
} catch (e) {
  problems.push("stopped: " + (e as Error).message.split("\n")[0]);
  await page.screenshot({ path: "/tmp/several-fail.png" }).catch(() => {});
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser: " + e);
console.log(`${checked} accessibility checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("several: all checks passed");
