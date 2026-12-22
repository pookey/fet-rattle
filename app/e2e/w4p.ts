// W4p in a real browser against the running app: pupils added by hand and from a CSV file, the subgroups the app works out,
// a change and a removal, history, and a pupil's own week after generating. Axe (WCAG 2.2 A and AA) in light and dark.
//   npx tsx e2e/w4p.ts [http://localhost:8080] [--shots DIR]
// Made-up data only. Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const act = (id: number, subject: string, group: string) =>
  `<Activity><Teacher>T ${subject}</Teacher><Subject>${subject}</Subject><Students>${group}</Students><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>${id}</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments></Comments></Activity>`;
const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<fet version="7.14.0"><Mode>Official</Mode><Institution_Name>A made-up school</Institution_Name><Comments></Comments>
<Days_List><Number_of_Days>2</Number_of_Days><Day><Name>Monday</Name></Day><Day><Name>Tuesday</Name></Day></Days_List>
<Hours_List><Number_of_Hours>3</Number_of_Hours><Hour><Name>1</Name></Hour><Hour><Name>2</Name></Hour><Hour><Name>3</Name></Hour></Hours_List>
<Subjects_List><Subject><Name>English</Name><Comments></Comments></Subject><Subject><Name>Art</Name><Comments></Comments></Subject><Subject><Name>Music</Name><Comments></Comments></Subject></Subjects_List>
<Teachers_List><Teacher><Name>T English</Name><Target_Number_of_Hours>0</Target_Number_of_Hours><Qualified_Subjects></Qualified_Subjects><Comments></Comments></Teacher><Teacher><Name>T Art</Name><Target_Number_of_Hours>0</Target_Number_of_Hours><Qualified_Subjects></Qualified_Subjects><Comments></Comments></Teacher><Teacher><Name>T Music</Name><Target_Number_of_Hours>0</Target_Number_of_Hours><Qualified_Subjects></Qualified_Subjects><Comments></Comments></Teacher></Teachers_List>
<Students_List><Year><Name>Y10</Name><Number_of_Students>0</Number_of_Students><Comments></Comments>
<Group><Name>10A</Name><Number_of_Students>0</Number_of_Students><Comments></Comments></Group>
<Group><Name>10B</Name><Number_of_Students>0</Number_of_Students><Comments></Comments></Group>
<Group><Name>Art</Name><Number_of_Students>0</Number_of_Students><Comments></Comments></Group>
<Group><Name>Music</Name><Number_of_Students>0</Number_of_Students><Comments></Comments></Group></Year></Students_List>
<Activities_List>${act(1, "English", "10A")}${act(2, "English", "10B")}${act(3, "Art", "Art")}${act(4, "Music", "Music")}</Activities_List>
<Time_Constraints_List><ConstraintBasicCompulsoryTime><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsoryTime></Time_Constraints_List>
<Space_Constraints_List><ConstraintBasicCompulsorySpace><Weight_Percentage>100</Weight_Percentage><Active>true</Active><Comments></Comments></ConstraintBasicCompulsorySpace></Space_Constraints_List>
</fet>
`;
const CSV = "Name,Code,Year,Tutor group,Option\nAda Example,E1,Y10,10A,Art\nBen Example,E2,Y10,10B,Art\nCal Example,E3,Y10,10B,Music\n";

const browser = await chromium.launch();
const problems: string[] = [];
const errors: string[] = [];
let checked = 0;
const step = (s: string) => console.log("- " + s);

async function axe(page: Page, what: string) {
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => {
      localStorage.setItem("theme", s);
      (window as unknown as { __applyTheme: () => void }).__applyTheme();
    }, scheme);
    await page.waitForTimeout(200);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    checked++;
    for (const v of r.violations) problems.push(`${scheme} ${what}: ${v.id} (${v.impact}) ${v.help}; first: ${v.nodes[0]?.target.join(" ")}`);
    if (shots) await page.screenshot({ path: `${shots}/${what.replaceAll(" ", "-")}-${scheme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    localStorage.removeItem("theme");
    (window as unknown as { __applyTheme: () => void }).__applyTheme();
  });
}

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/status of (401|409|422)/.test(m.text()) && errors.push(m.text()));
await page.goto(base);
await page.fill("#name", "Test Person");
await page.fill("#email", `w4p-${Date.now()}@example.org`);
await page.click("button:has-text('Continue')");
await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
await page.locator("input[type=file]").last().setInputFiles({ name: "made-up-pupils.fet", mimeType: "text/xml", buffer: Buffer.from(FILE) });
await page.getByRole("heading", { level: 1, name: /made-up-pupils/ }).waitFor();
const url = page.url().replace(/\/$/, "");

step("the pupils page, empty");
await page.getByRole("link", { name: "Pupils" }).click();
await page.getByText("No pupils in Y10 yet").waitFor();
await axe(page, "pupils empty");

step("a pupil added by hand, with a new class");
await page.getByRole("button", { name: "Add a pupil" }).click();
await page.getByLabel("Name", { exact: true }).fill("Dee Example");
await page.getByRole("checkbox", { name: "10A" }).check();
await page.getByLabel("A class that isn't listed yet").fill("Drama");
await page.getByRole("button", { name: "Add", exact: true }).click();
await axe(page, "pupil dialog");
await page.getByRole("button", { name: "Save" }).click();
await page.getByRole("cell", { name: "Dee Example", exact: true }).waitFor();
await page.getByText("Y10: 10A + Drama").waitFor();

step("an empty class list is refused");
await page.getByRole("button", { name: "Add a pupil" }).click();
await page.getByLabel("Name", { exact: true }).fill("Nobody");
await page.getByRole("button", { name: "Save" }).click();
await page.getByText("Choose at least one class").waitFor();
await page.getByRole("button", { name: "Cancel" }).click();

step("three pupils from a CSV file; Dee, not in the file, is left out of the year");
await page.getByRole("button", { name: "Upload CSV" }).click();
await page.getByLabel("The file").setInputFiles({ name: "pupils.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
await page.getByText("3 pupils in 1 year").waitFor();
await axe(page, "upload dialog");
await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
await page.getByRole("cell", { name: "Cal Example", exact: true }).waitFor();
const subgroups = await page.getByRole("list", { name: "Subgroups for FET" }).locator("li").allTextContents();
if (JSON.stringify(subgroups.sort()) !== JSON.stringify(["Y10: 10A + Art1", "Y10: 10B + Art1", "Y10: 10B + Music1"])) problems.push(`subgroups: ${subgroups}`);
if (await page.getByRole("cell", { name: "Dee Example", exact: true }).count()) problems.push("Dee is still listed");
await axe(page, "pupils list");

step("a change of class, and a removal");
await page.getByRole("button", { name: "Change Cal Example" }).click();
await page.getByRole("checkbox", { name: "Music" }).uncheck();
await page.getByRole("checkbox", { name: "Art" }).check();
await page.getByRole("button", { name: "Save" }).click();
await page.getByText("Y10: 10B + Art2").waitFor();
await page.getByRole("button", { name: "Remove Ada Example" }).click();
await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
await page.getByRole("cell", { name: "Ada Example", exact: true }).waitFor({ state: "detached" });

step("history, then generating and Cal's own week");
await page.goto(url + "/history");
await page.getByText("Changed the pupils of Y10 (2 now)").first().waitFor();
await page.goto(url + "/generate");
await page.getByRole("button", { name: "30 seconds" }).click();
await page.getByRole("button", { name: "Start generating" }).click();
await page.getByText("Every activity has its place").waitFor({ timeout: 120_000 });
await page.getByRole("link", { name: "Open the timetable" }).click();
await page.getByRole("tab", { name: "pupils" }).click();
await page.getByRole("button", { name: "Cal Example" }).click();
await page.getByRole("heading", { name: "Cal Example" }).waitFor();
const lessons = await page.getByRole("region", { name: "Week of Cal Example" }).locator(".lesson").allTextContents();
// Cal is in 10B and Art: English with 10B and Art, and not 10A's English or Music.
if (lessons.length !== 2 || !lessons.some((l) => l.startsWith("English")) || !lessons.some((l) => l.startsWith("Art"))) problems.push(`Cal's week: ${lessons}`);
await axe(page, "pupil week");

await browser.close();
console.log(`${checked} accessibility checks`);
for (const p of problems) console.log("PROBLEM " + p);
for (const e of errors) console.log("ERROR " + e);
if (problems.length || errors.length) process.exit(1);
console.log("W4p browser check passed");
