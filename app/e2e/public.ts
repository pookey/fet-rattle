// The pages anyone can read without signing in (web/src/pages/public.tsx): each opens signed out and signed in, links to the others
// and to signing in, and passes an accessibility check (axe) in light and dark.
//   npx tsx e2e/public.ts [http://localhost:8080] [--shots DIR]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const base = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:8080";
const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const PAGES = [
  { path: "/features", heading: "Features", must: ["What works now", "Not done yet", "Languages"] },
  { path: "/help", heading: "Help", must: ["Starting out", "Students", "Rooms", "Generating", "FET says the timetable is impossible. What now?"] },
  { path: "/about", heading: "About", must: ["Pick what is useful to FET", "A crash in FET 7.14.1", "Filling in dates", "Sharing out teachers", "Changelog", "Faster, with the same timetables", "A changed search, with other timetables", "Where it is worse", "Explaining an impossible timetable"] },
];
const problems: string[] = [];
const errors: string[] = [];
const step = (s: string) => console.log("- " + s);
async function axe(page: Page, what: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of r.violations) problems.push(`${what}: ${v.id} (${v.impact}) ${v.help}: ${v.nodes[0]?.target.join(" ")}`);
}

const browser = await chromium.launch();
try {
  for (const scheme of ["light", "dark"] as const) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme })).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(base + "/");
    await page.getByRole("heading", { name: "Welcome to Timetabler" }).waitFor();
    for (const p of PAGES) {
      await page.goto(base + "/");
      await page.getByRole("navigation", { name: "About Timetabler" }).getByRole("link", { name: p.heading }).click();
      await page.getByRole("heading", { level: 1, name: p.heading }).waitFor();
      for (const t of p.must) await page.getByRole("heading", { name: t }).first().waitFor();
      if ((await page.title()) !== `${p.heading} · Timetabler`) problems.push(`${p.path}: the page title is "${await page.title()}"`);
      await axe(page, `${p.path} (${scheme})`);
      if (shots) await page.screenshot({ path: `${shots}/public-${p.path.slice(1)}-${scheme}.png`, fullPage: true });
      await page.getByRole("link", { name: "Sign in" }).click();
      await page.getByRole("heading", { name: "Welcome to Timetabler" }).waitFor();
    }
    step(`${PAGES.map((p) => p.path).join(", ")} open signed out from the sign-in page, and lead back to it (${scheme})`);
    // Signed in, the pages still open, and offer the app instead of signing in.
    if (scheme === "light") {
      await page.fill("#name", "Test Person");
      await page.fill("#email", `public-${Date.now()}@example.org`);
      await page.click("button:has-text('Continue')");
      await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
      for (const p of PAGES) {
        await page.getByRole("contentinfo").getByRole("link", { name: p.heading }).click();
        await page.getByRole("heading", { level: 1, name: p.heading }).waitFor();
        await page.getByRole("link", { name: "Open the app" }).click();
        await page.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
      }
      step("signed in, the app's footer links to them, and they lead back to the app");
    }
  }
  // On a phone, the header still fits on one line.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  for (const p of PAGES) {
    await phone.goto(base + p.path);
    await phone.getByRole("heading", { level: 1, name: p.heading }).waitFor();
    const h = (await phone.getByRole("link", { name: "Sign in" }).boundingBox())!.height;
    if (h > 40) problems.push(`${p.path}: "Sign in" wraps on a phone (${h}px high)`);
    await axe(phone, `${p.path} (phone)`);
  }
  step("on a phone, the header fits on one line");
  if (errors.length) problems.push("errors in the page: " + errors.join("; "));
  if (problems.length) throw new Error(problems.join("\n  "));
  console.log("Public pages check passed");
} catch (e) {
  console.error("Public pages check failed:\n  " + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
} finally {
  await browser.close();
}
