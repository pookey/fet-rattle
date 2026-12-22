// W5 in a real browser: signing in with an OpenID Connect provider (a mock one, started here) and with a code by email,
// an administrator making an organisation, inviting people, roles changing what each person sees, and the sign-in errors.
// Starts its own server from dist/ (run `npm run build` first) with development sign-in off. Axe (WCAG 2.2 A and AA), light and dark.
//   npx tsx e2e/w5.ts [--shots DIR]
// Made-up data only. Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { OAuth2Server } from "oauth2-mock-server";
import { chromium, type Browser, type Page } from "playwright";

const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const PORT = 8095;
const base = `http://localhost:${PORT}`;
const scratch = mkdtempSync(path.join(os.tmpdir(), "w5-"));
const mailDir = path.join(scratch, "mail");

const mock = new OAuth2Server();
await mock.issuer.keys.generate("RS256");
await mock.start(0, "localhost");
let claims: Record<string, unknown> = {};
mock.service.on("beforeTokenSigning", (token) => Object.assign(token.payload, claims));

const server = spawn(process.execPath, ["dist/server/main.js"], {
  env: {
    ...process.env,
    PORT: String(PORT),
    FET_DB: path.join(scratch, "w5.db"),
    FET_DEV_SIGNIN: "false",
    FET_PUBLIC_URL: base,
    FET_MAIL_DIR: mailDir,
    FET_ADMIN_EMAILS: "admin@example.org",
    FET_OIDC: JSON.stringify([{ id: "school", name: "School account", issuer: mock.issuer.url, clientId: "timetabler", clientSecret: "made-up" }]),
  },
  stdio: ["ignore", "inherit", "inherit"],
});
for (let i = 0; ; i++) {
  if ((await fetch(base + "/api/v1/health").catch(() => null))?.ok) break;
  if (i > 100) throw new Error("the server didn't start");
  await new Promise((r) => setTimeout(r, 100));
}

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
    if (shots) await page.screenshot({ path: path.join(shots, `w5-${what.replace(/\W+/g, "-")}-${scheme}.png`), fullPage: true });
  }
}

async function person(b: Browser) {
  const ctx = await b.newContext({ deviceScaleFactor: shots ? 2 : 1, viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push("page error: " + e.message));
  return page;
}

async function withSchool(page: Page, who: Record<string, unknown>) {
  claims = who;
  await page.goto(base);
  await page.getByRole("link", { name: "Continue with School account" }).click();
  await page.waitForLoadState("networkidle");
}

function lastCode(to: string): string {
  const mails = readdirSync(mailDir).sort().map((f) => JSON.parse(readFileSync(path.join(mailDir, f), "utf8"))).filter((m) => m.to === to);
  return /is (\d{6})\./.exec(mails[mails.length - 1].text)![1];
}

try {
  step("the sign-in page offers the school account and a code by email, and no development sign-in");
  const admin = await person(browser);
  await admin.goto(base);
  await admin.getByRole("heading", { name: "Welcome to Timetabler" }).waitFor();
  expect(await admin.getByRole("link", { name: "Continue with School account" }).isVisible(), "no school-account button");
  expect(await admin.getByRole("button", { name: "Email me a sign-in code" }).isVisible(), "no email-code button");
  expect((await admin.getByLabel("Your name").count()) === 0, "development sign-in is showing");
  await axe(admin, "sign-in");

  step("a school account whose email isn't verified is refused, with the reason");
  await withSchool(admin, { email: "someone@example.org", email_verified: false });
  await admin.getByText("You weren't signed in").waitFor();
  expect(new URL(admin.url()).search === "", "the error stays in the address");
  await axe(admin, "sign-in error");

  step("the administrator signs in with the school account and makes an organisation");
  await withSchool(admin, { email: "admin@example.org", email_verified: true, name: "Ada Admin" });
  await admin.getByRole("heading", { name: "You're not in an organisation yet" }).waitFor();
  await axe(admin, "no organisation");
  await admin.getByRole("link", { name: "Make an organisation" }).click();
  await admin.getByLabel("New organisation's name").fill("A made-up school");
  await admin.getByRole("button", { name: "Make organisation" }).click();
  await admin.getByRole("link", { name: "A made-up school" }).click();
  await admin.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await admin.goto(base + "/admin");
  await admin.getByRole("cell", { name: "A made-up school", exact: true }).waitFor();
  await axe(admin, "admin");

  step("the owner invites an editor and a viewer");
  await admin.getByRole("link", { name: "A made-up school" }).click();
  await admin.getByRole("link", { name: "People" }).click();
  for (const [email, role] of [["ed@example.org", "Editor"], ["vi@example.org", "Viewer"]]) {
    await admin.getByLabel("Email").fill(email);
    await admin.getByLabel("Role", { exact: true }).selectOption({ label: role });
    await admin.getByRole("button", { name: "Invite", exact: true }).click();
    await admin.getByText(`We emailed ${email} an invitation.`).waitFor();
  }
  await admin.getByRole("heading", { name: "Invited, not signed in yet" }).waitFor();
  expect((await admin.getByRole("button", { name: /^Cancel invitation/ }).count()) === 2, "two invitations aren't listed");
  await axe(admin, "people (owner)");

  step("the viewer signs in with a code by email and can only look");
  const viewer = await person(browser);
  await viewer.goto(base);
  await viewer.getByLabel("Email").fill("vi@example.org");
  await viewer.getByRole("button", { name: "Email me a sign-in code" }).click();
  await viewer.getByLabel("Code").waitFor();
  await axe(viewer, "code");
  await viewer.getByLabel("Code").fill(lastCode("vi@example.org"));
  await viewer.getByRole("button", { name: "Sign in" }).click();
  await viewer.getByRole("heading", { name: "Timetables", exact: true }).waitFor();
  await viewer.getByText("No timetables yet").waitFor();
  expect((await viewer.getByRole("button", { name: /Import \.fet file/ }).count()) === 0 || !(await viewer.getByRole("button", { name: /Import \.fet file/ }).isVisible()), "a viewer is offered importing");
  await viewer.getByRole("link", { name: "People" }).click();
  await viewer.getByRole("heading", { name: "Members" }).waitFor();
  expect((await viewer.getByRole("button", { name: "Invite", exact: true }).count()) === 0, "a viewer is offered inviting");
  expect((await viewer.getByRole("button", { name: "Leave" }).count()) === 1, "a viewer can't leave");
  await axe(viewer, "people (viewer)");

  step("the owner makes the viewer an editor, and the viewer can import");
  await admin.reload();
  const changed = admin.waitForResponse((r) => r.request().method() === "PATCH");
  await admin.getByLabel("Role of vi", { exact: true }).selectOption("editor");
  const r = await changed;
  expect(r.ok(), `changing a role: ${r.status()} ${await r.text()}`);
  expect(r.request().postData() === '{"role":"editor"}', "the role sent wasn't editor: " + r.request().postData());
  await viewer.goto(base);
  await viewer.getByRole("button", { name: /Import \.fet file/ }).waitFor();

  step("the last owner can't step down, and deleting needs the name typed");
  expect(await admin.getByLabel("Role of Ada Admin").isDisabled(), "the last owner's role can be changed");
  await admin.getByRole("button", { name: "Delete organisation" }).click();
  const del = admin.getByRole("button", { name: "Delete for good" });
  expect(await del.isDisabled(), "deleting without the name typed");
  await axe(admin, "delete organisation");
  await admin.getByRole("button", { name: "Keep it" }).click();

  step("signing out goes back to the sign-in page");
  await viewer.getByRole("button", { name: /your account/ }).click();
  await viewer.getByRole("menuitem", { name: "Sign out" }).click();
  await viewer.getByRole("heading", { name: "Welcome to Timetabler" }).waitFor();
} catch (e) {
  if (shots) for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(shots, `w5-failed-${i}.png`) });
  problems.push("stopped: " + (e as Error).message.split("\n")[0]);
} finally {
  await browser.close();
  server.kill();
  await mock.stop();
  rmSync(scratch, { recursive: true, force: true });
}

console.log(`${checked} axe checks`);
if (problems.length) {
  console.log("Problems:\n" + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
console.log("W5 browser check passed");
