// Choosing teachers (Choose teachers page, activity form, Generate) in a real browser against the running app: a made-up school
// where 12 classes have Art and two teachers could take any of it, as asked on FET's forum. Lists the possible teachers, shares
// the lessons out, changes one by hand, saves; then takes one teacher's choice away and lets Generate choose, and checks that the
// timetable, its page and its published link show the teachers chosen. For accessibility too (axe), in light and dark.
//   npx tsx e2e/chooseteachers.ts [http://localhost:8080] [--shots FOLDER]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";
import { choices } from "../src/edit/teacherchoice.js";
import { emptyModel, type FetModel } from "../src/translator/model.js";
import { writeFet } from "../src/translator/write.js";

const args = process.argv.slice(2);
const base = args[0]?.startsWith("http") ? args[0] : "http://localhost:8080";
const SHOTS = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
const browser = await chromium.launch();
const errors: string[] = [];
const problems: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);
const expect = (ok: boolean, what: string) => ok || problems.push(what);

function school(): string {
  const m = emptyModel();
  const e = (name: string) => ({ name, longName: "", code: "", comments: "" });
  m.institution = "Example School";
  m.hours = m.hours.slice(0, 6);
  m.subjects = ["Art", "Maths", "English"].map(e);
  m.teachers = ["Ms Reed", "Mr Finch", "Ms Wren", "Mr Heron", "Ms Swift", "Mr Crane"].map((n) => ({ ...e(n), behavior: "", target: 0, qualified: n === "Ms Reed" || n === "Mr Finch" ? ["Art"] : [] }));
  m.teachers[0].target = 9;
  m.teachers[1].target = 17;
  let id = 1;
  for (let c = 0; c < 12; c++) {
    const name = `${7 + Math.floor(c / 3)}${"ABC"[c % 3]}`;
    m.years.push(name);
    m.studentsSets.push({ ...e(name), level: 0, number: 0, below: [], categories: [], permanent: false, separator: " " });
    const add = (subject: string, teacher: string | null, n: number) => {
      const first = id;
      for (let i = 0; i < n; i++) m.activities.push({ id: id++, groupId: first, teachers: teacher ? [teacher] : [], subject, tags: [], students: [name], duration: 1, totalDuration: n, number: null, active: true, comments: "" });
      m.timeConstraints.push({ type: "MinDaysBetweenActivities", weight: 95, active: true, comments: "", values: { ConsecutiveIfSameDay: true, ActivityIds: Array.from({ length: n }, (_, i) => first + i), MinDays: 1 } });
    };
    add("Art", null, 2);
    add("Maths", c % 2 ? "Ms Wren" : "Mr Heron", 4);
    add("English", c % 2 ? "Ms Swift" : "Mr Crane", 4);
  }
  // Ms Reed works on Mondays and Tuesdays only.
  m.timeConstraints.unshift({ type: "BasicCompulsoryTime", weight: 100, active: true, comments: "", values: {} });
  m.timeConstraints.push({ type: "TeacherNotAvailableTimes", weight: 100, active: true, comments: "", values: { Teacher: "Ms Reed", Slots: [2, 3, 4].flatMap((day) => Array.from({ length: 6 }, (_, hour) => ({ day, hour }))) } });
  m.spaceConstraints.push({ type: "BasicCompulsorySpace", weight: 100, active: true, comments: "", values: {} });
  return writeFet(m);
}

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
  await page.evaluate(() => {
    localStorage.removeItem("theme");
    (window as unknown as { __applyTheme: () => void }).__applyTheme();
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${what.replaceAll(" ", "-")}.png` });
}

const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422|429)/.test(m.text()) && errors.push(m.text()));
try {
  await page.goto(base);
  await page.fill("#name", "Test Person");
  await page.fill("#email", `choose-${Date.now()}@example.org`);
  await page.click("button:has-text('Continue')");
  await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await page.locator("input[type=file]").last().setInputFiles({ name: "art.fet", mimeType: "text/xml", buffer: Buffer.from(school()) });
  await page.getByRole("heading", { level: 1, name: "art" }).waitFor();
  const url = page.url().replace(/\/$/, "");
  const [org, tt] = [url.split("/o/")[1].split("/")[0], url.split("/t/")[1].split("/")[0]];
  const get = async <T>(p: string) => (await (await page.request.get(`${base}/api/v1${p}`)).json()) as T;
  const model = async (q = "") => (await get<{ model: FetModel }>(`/orgs/${org}/timetables/${tt}/model${q}`)).model;
  const d = page.getByRole("dialog");
  const closed = () => d.waitFor({ state: "detached" });
  const hours = (m: FetModel, t: string) => m.activities.filter((a) => a.teachers.includes(t)).reduce((n, a) => n + a.duration, 0);

  step("list the possible teachers of Art");
  await page.getByRole("link", { name: "Choose teachers" }).first().click();
  await page.getByText("No lessons to choose teachers for yet").waitFor();
  await axe(page, "choose teachers empty");
  await page.getByRole("button", { name: "List possible teachers" }).click();
  await d.getByLabel("Subject").selectOption("Art");
  await d.getByText("(12 of 12 ticked)").waitFor();
  expect((await d.getByRole("button", { name: /^Remove (Ms Reed|Mr Finch)$/ }).count()) === 2, "the teachers whose subject is Art aren't picked to start with");
  await axe(page, "list possible teachers");
  await d.getByRole("button", { name: "Save" }).click();
  await closed();
  await page.locator("[data-without='12']").waitFor();
  expect(choices(await model()).length === 12, "12 activities should have a list");

  step("share them out, change one by hand, save");
  await page.getByRole("button", { name: "Share out the lessons" }).click();
  await d.getByText("Everyone's lessons fit in the times they are free").waitFor();
  // Two lessons a class; Ms Reed's target is 9, Mr Finch's 17.
  await d.getByRole("row", { name: /Ms Reed 0 8 9/ }).waitFor();
  await axe(page, "share out");
  const one = d.getByRole("combobox", { name: "Teacher of Art, 7A" });
  const was = await one.inputValue();
  const other = was === "Ms Reed" ? "Mr Finch" : "Ms Reed";
  await one.selectOption(other);
  await d.getByRole("row", { name: other === "Ms Reed" ? /Ms Reed 0 10 1 over 9/ : /Ms Reed 0 6 9/ }).waitFor();
  await d.getByRole("button", { name: "Save these teachers" }).click();
  await closed();
  let m = await model();
  expect(m.activities[0].teachers[0] === other && m.activities[1].teachers[0] === other, "7A's Art should have the teacher chosen by hand");
  expect(hours(m, "Ms Reed") + hours(m, "Mr Finch") === 24, "all 24 lessons should have a teacher");
  await axe(page, "choose teachers");

  step("the activity's own form");
  await page.getByRole("link", { name: "Activities", exact: true }).first().click();
  await page.getByRole("button", { name: "Actions for activity 1", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit all its lessons" }).click();
  expect(await d.getByLabel(/Only one of them takes it/).isChecked(), "the form should show that the app chooses");
  expect((await d.getByLabel("Comments").inputValue()) === "", "the list shouldn't show among the comments");
  await axe(page, "activity form");
  await d.getByRole("button", { name: "Remove Mr Finch" }).click();
  await d.getByRole("button", { name: "Save" }).click();
  await d.getByText("Choose at least two possible teachers").waitFor();
  await d.getByRole("button", { name: "Cancel" }).click();
  await closed();

  step("generate, and let the app choose the rest");
  const clear = await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/edits`, { headers: { origin: base }, data: { edit: { op: "shareTeachers", given: choices(m).map((c) => ({ id: c.id, teacher: null })) } } });
  expect(clear.ok(), "taking the teachers away");
  await page.getByRole("link", { name: "Generate", exact: true }).first().click();
  await page.getByText("12 of the 12 activities with several possible teachers have none yet.").waitFor();
  await page.getByRole("button", { name: "30 seconds" }).click();
  await axe(page, "generate");
  await page.getByRole("button", { name: "Start generating" }).click();
  await page.getByText("Every activity has its place").waitFor({ timeout: 60_000 });
  await page.getByText(/Teachers chosen for 12 activities/).click();
  await axe(page, "generated");
  const job = (await get<{ id: string }[]>(`/orgs/${org}/timetables/${tt}/jobs`))[0].id;
  const made = await model(`?job=${job}`);
  expect(hours(made, "Ms Reed") === 8 && hours(made, "Mr Finch") === 16, `generated hours: ${hours(made, "Ms Reed")} and ${hours(made, "Mr Finch")}`);
  expect(hours(await model(), "Ms Reed") === 0, "the data itself should not have changed");
  const j = await get<{ result: { placements: { activityId: number; day: number }[] } }>(`/orgs/${org}/jobs/${job}`);
  const reed = new Set(made.activities.filter((a) => a.teachers.includes("Ms Reed")).map((a) => a.id));
  expect(j.result.placements.filter((p) => reed.has(p.activityId)).every((p) => p.day < 2), "Ms Reed has a lesson on a day they are away");

  step("the timetable, its published link, and keeping it");
  await page.getByRole("link", { name: "Open the timetable" }).click();
  await page.getByText("Ms Reed").first().waitFor();
  await axe(page, "timetable");
  const { link } = (await (await page.request.post(`${base}/api/v1/orgs/${org}/timetables/${tt}/publish`, { headers: { origin: base }, data: { job } })).json()) as { link: string };
  const pub = await get<{ model: FetModel }>(`/p/${link}`);
  expect(hours(pub.model, "Ms Reed") === 8, "the published link should show the teachers chosen");
  const csv = await page.request.get(`${base}/api/v1/orgs/${org}/timetables/${tt}/csv?job=${job}`);
  expect(csv.ok(), "the CSV files");
  await page.request.post(`${base}/api/v1/orgs/${org}/jobs/${job}/keep`, { headers: { origin: base } });
  m = await model();
  expect(hours(m, "Ms Reed") === 8 && choices(m).length === 12, "keeping the timetable should keep its teachers and the lists");
} catch (e) {
  problems.push("stopped: " + (e as Error).stack?.split("\n").slice(0, 4).join(" | "));
  await page.screenshot({ path: "/tmp/chooseteachers-fail.png" }).catch(() => {});
} finally {
  await browser.close();
}
for (const e of errors) problems.push("browser: " + e);
console.log(`${checked} accessibility checks`);
if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  process.exit(1);
}
console.log("choose teachers: all checks passed");
