// Importing CSV files (web/src/pages/tt/ImportCsv.tsx, FET's File > Import): an example's files from "Download for spreadsheets"
// are imported into a new, empty timetable with the same days and hours, in FET's order, each from its data page; FET's own
// layout needs no questions. Then a subjects file of another layout (semicolons, a heading of other names), whose separator and
// columns are chosen on the page. The imported data is compared with the example's; scripts/csv-import-check.ts does that on
// every example without a browser. Axe in light and dark.
//   npx tsx e2e/importcsv.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { unzipSync } from "fflate";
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
type Model = { model: { subjects: unknown[]; activityTags: unknown[]; teachers: unknown[]; studentsSets: unknown[]; rooms: unknown[]; buildings: unknown[]; activities: unknown[]; timeConstraints: { type: string }[]; days: { name: string }[]; hours: { name: string }[] } };

const SECTIONS: [string, string, string, string][] = [
  // file, data page, button, what FET says it added
  ["activity_tags", "tags", "Import CSV", "activity tags added"],
  ["rooms_and_buildings", "rooms", "Import CSV", "rooms added"],
  ["subjects", "subjects", "Import CSV", "subjects added"],
  ["teachers", "teachers", "Import CSV", "teachers added"],
  ["students", "students", "Import CSV", "years added"],
  ["activities", "activities", "Import CSV", "container activities"],
  ["teacher_not_available", "teachers", "Import not available times", "There were added"],
];

const browser = await chromium.launch();
try {
  for (const scheme of ["light", "dark"] as const) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    const dialog = () => page.getByRole("dialog");
    await page.goto(base);
    await page.fill("#name", "Test Person");
    await page.fill("#email", `import-${scheme}-${Date.now()}@example.org`);
    await page.click("button:has-text('Continue')");
    await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
    await page.click("text=Try an example");
    await page.fill("input[placeholder^='Search']", "Tg-Mures 2006");
    await page.getByRole("button", { name: new RegExp(`^${EXAMPLE}`) }).first().click();
    await page.getByRole("heading", { name: EXAMPLE }).waitFor();
    const [, org, from] = /\/o\/([^/]+)\/t\/([^/]+)/.exec(page.url())!;
    const api = `${base}/api/v1/orgs/${org}/timetables`;
    const zip = unzipSync(new Uint8Array(await (await page.request.get(`${api}/${from}/csv`)).body()));
    const want = (await (await page.request.get(`${api}/${from}/model`)).json()) as Model;
    const made = await page.request.post(`${api}/new`, { data: { name: "Imported", days: want.model.days.map((d) => d.name), hours: want.model.hours.map((h) => h.name) }, headers: { Origin: base } });
    if (!made.ok()) throw new Error(`new timetable: ${made.status()} ${await made.text()}`);
    const tt = ((await made.json()) as { id: string }).id;

    for (const [file, section, button, says] of SECTIONS) {
      await page.goto(`${base}/o/${org}/t/${tt}/data/${section}`);
      await page.getByRole("button", { name: button, exact: true }).click();
      await dialog().locator("#csv-file").setInputFiles({ name: `${EXAMPLE}_${file}.csv`, mimeType: "text/csv", buffer: Buffer.from(zip[`${EXAMPLE}_${file}.csv`]) });
      if (file !== "teacher_not_available") await dialog().getByText("This is the layout of FET's own export").waitFor();
      await dialog().getByText(says).first().waitFor({ timeout: 30_000 });
      if (file === "activities") {
        await axe(page, `import dialog, FET's layout (${scheme})`);
        if (shots) await page.screenshot({ path: `${shots}/import-fet-${scheme}.png` });
      }
      const none = { activity_tags: want.model.activityTags, rooms_and_buildings: want.model.rooms, teacher_not_available: [] as unknown[] }[file as "activity_tags"];
      if (none && none.length === 0 && file !== "teacher_not_available") {
        // The example has none: the page says nothing would be imported.
        await dialog().getByRole("button", { name: "Import", exact: true }).click();
        await dialog().getByText("Nothing would be imported from this file").waitFor();
        await dialog().getByRole("button", { name: "Cancel" }).click();
        continue;
      }
      await dialog().getByRole("button", { name: "Import", exact: true }).click();
      await dialog().waitFor({ state: "detached", timeout: 30_000 }).catch(async (e) => {
        await page.screenshot({ path: `/tmp/import-stuck-${file}.png` });
        throw new Error(`${file}: ${await dialog().innerText()}`.slice(0, 1500) + String(e).slice(0, 100));
      });
    }
    const got = (await (await page.request.get(`${api}/${tt}/model`)).json()) as Model;
    for (const k of ["subjects", "activityTags", "teachers", "studentsSets", "rooms", "buildings", "activities"] as const) {
      if (got.model[k].length !== want.model[k].length) problems.push(`${scheme}: ${k}: ${got.model[k].length} imported, the example has ${want.model[k].length}`);
    }
    const tna = (m: Model) => m.model.timeConstraints.filter((c) => c.type === "TeacherNotAvailableTimes").length;
    if (tna(got) !== tna(want)) problems.push(`${scheme}: ${tna(got)} teachers' not available times imported, the example has ${tna(want)}`);
    step(`${scheme}: an example's seven files imported into an empty timetable: ${got.model.activities.length} activities, ${got.model.teachers.length} teachers, ${tna(got)} not available times`);

    // Another layout: semicolons, a heading with other names, chosen on the page.
    await page.goto(`${base}/o/${org}/t/${tt}/data/subjects`);
    await page.getByRole("button", { name: "Import CSV", exact: true }).click();
    await dialog().locator("#csv-file").setInputFiles({ name: "more.csv", mimeType: "text/csv", buffer: Buffer.from("Code;Subject;Notes\nX1;Latin;new\nX2;Greek;\nX3;;\n") });
    await dialog().getByLabel("Separator between fields").selectOption(";");
    await dialog().getByLabel("Column for Subject").selectOption({ label: "Column 2: Subject" });
    await dialog().getByLabel("Comments", { exact: true }).selectOption("column");
    await dialog().getByLabel("Column for Comments").selectOption({ label: "Column 3: Notes" });
    await dialog().getByText("2 subjects added").waitFor();
    await dialog().getByText("Skipped line 4: Field 'Subject' is empty.").waitFor();
    await axe(page, `import dialog, another layout (${scheme})`);
    if (shots) await page.screenshot({ path: `${shots}/import-other-${scheme}.png` });
    await dialog().getByRole("button", { name: "Import", exact: true }).click();
    await dialog().waitFor({ state: "detached" });
    await page.getByRole("cell", { name: "Latin" }).first().waitFor();
    await page.goto(`${base}/o/${org}/t/${tt}/history`);
    await page.getByText("Imported subjects from more.csv").waitFor();
    step(`${scheme}: a file of another layout, with its separator and columns chosen, and its line in the history`);
    await page.context().close();
  }
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("CSV import browser check passed");
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  await browser.close();
}
