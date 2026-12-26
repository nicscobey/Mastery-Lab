import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedManySchools, type ManySchools } from "./schools-seed";
import { seed } from "./seed-data";

// Many schools (docs/many-schools-design.md): STEMwise staff add a school and
// invite its first admin; the admin sets its name, logo, color and choices;
// its sign-in page has them; someone at two schools changes between them.

test.describe.configure({ mode: "serial" });

let f: ManySchools;
let school = "";
let code = "";
let at = "";
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedManySchools(`s86-${browserName}`);
  school = `Lakeside ${f.tag} School`;
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
/** Pictures to look at by hand: SCHOOLS_SHOTS=folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.SCHOOLS_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${name}.png`), fullPage: true });
}
/** Nothing runs off the side on a phone; then back to a computer. */
async function look(page: Page, name: string) {
  await expect(page.locator("main [aria-busy=true]")).toHaveCount(0);
  await shot(page, name);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, `${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
}
const menu = (page: Page) => page.getByTestId("schools-menu").filter({ visible: true });
const navy = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-navy").trim()).catch(() => "a new page is opening");

test("1. only STEMwise staff can open the staff pages", async ({ page }) => {
  await signIn(page, f.admin.email);
  await page.goto("/staff");
  await expect(page).not.toHaveURL(/staff/);
  await expect(menu(page)).toHaveCount(0);
});

test("2. staff add a school, and nobody is emailed", async ({ page }) => {
  await signIn(page, f.staff.email);
  await menu(page).locator("summary").click();
  await look(page, "schools-menu");
  await menu(page).locator("summary").click();
  await menu(page).locator("summary").click();
  await menu(page).getByRole("button", { name: /STEMwise staff/ }).click();
  await expect(page).toHaveURL(/\/staff$/);
  await expect(page.getByRole("heading", { level: 1, name: "STEMwise staff" })).toBeVisible();
  // A real school waits for its agreement and an admin.
  await page.getByRole("button", { name: "+ Add a school" }).click();
  const form = page.getByTestId("add-school");
  await form.getByLabel("School name").fill(`Waiting ${f.tag} Academy`);
  await form.getByLabel(/School email ends in/).fill("gmail.com");
  await form.getByRole("button", { name: "Add the school" }).click();
  await expect(form.getByRole("alert")).toContainText("can’t be a school’s".replace("’", "'").replace("’", "'"));
  await form.getByLabel(/School email ends in/).fill(`@waiting-${f.tag}.test`);
  await shot(page, "add-school");
  await form.getByRole("button", { name: "Add the school" }).click();
  await expect(page.getByTestId("school-added")).toContainText("Until then, no student can be added.");
  await shot(page, "school-added");
  await page.getByTestId("school-added").getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(`Waiting ${f.tag} Academy isn’t open yet.`)).toBeVisible();
  // A practice one opens right away.
  await page.getByRole("button", { name: "+ Add a school" }).click();
  await form.getByLabel("School name").fill(school);
  await form.getByLabel(/practice school/).check();
  await form.getByRole("button", { name: "Add the school" }).click();
  await page.getByTestId("school-added").getByRole("button", { name: "Open its page" }).click();
  await expect(page.getByRole("heading", { level: 1, name: school })).toBeVisible();
  await page.goto("/staff");
  await expect(page.getByTestId("staff-schools")).toContainText(school);
  await look(page, "staff");
});

test("3. staff put in the agreement, and invite the first admin", async ({ page }) => {
  await signIn(page, f.staff.email);
  await page.goto("/staff");
  await page.getByTestId("staff-schools").getByRole("link", { name: new RegExp(`Waiting ${f.tag}`) }).click();
  await page.getByRole("button", { name: "Add the signed copy" }).click();
  const paper = page.getByTestId("agreement");
  await paper.getByLabel(/Signed copy/).setInputFiles({ name: "signed.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n${" ".repeat(200)}\n%%EOF`) });
  await paper.getByLabel("Day it was signed").fill("2026-12-01");
  await paper.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("staff-school")).toContainText("Signed Dec 1, 2026");
  await expect(page.getByTestId("staff-school")).toContainText("No admin has joined.");
  await look(page, "staff-school");

  await page.goto("/staff");
  await page.getByTestId("staff-schools").getByRole("link", { name: new RegExp(school) }).click();
  await page.getByRole("button", { name: "+ Invite an admin" }).click();
  await page.getByTestId("invite-admin").getByLabel("Their email").fill(f.first.email);
  await page.getByTestId("invite-admin").getByRole("button", { name: "Make the invitation" }).click();
  const words = await page.getByTestId("invite-words").innerText();
  code = words.match(/code: ([0-9a-f]{32})/)![1];
  await shot(page, "invite-admin");
  await page.getByTestId("admin-invited").getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(`${f.first.email}, invited.`)).toBeVisible();
  at = (await page.getByRole("link", { name: /^\/at\// }).innerText()).trim();
  for (const [tab, name] of [["record", "staff-record"], ["people", "staff-people"], ["problems-and-ideas", "staff-help"]] as const) {
    await page.goto(`/staff/${tab}`);
    await expect(page.getByTestId("staff-page")).toBeVisible();
    await look(page, name);
  }
  await page.goto("/staff/record");
  await expect(page.getByTestId("staff-record")).toContainText(`Invited ${f.first.email} as an admin of ${school}`);
});

test("4. the first admin joins, and sets the school's look", async ({ page }) => {
  await signIn(page, f.first.email);
  await page.goto("/invite");
  await page.getByRole("textbox").first().fill(code);
  await page.locator("main form button[type=submit]").click();
  await expect(page).not.toHaveURL(/invite/);
  await page.goto("/admin/school");
  await closeTour(page);
  await expect(page.getByTestId("admin-page")).toContainText(school);
  await look(page, "your-school");
  await page.goto("/admin/school/look");
  const form = page.getByTestId("school-look");
  await form.getByLabel("Short name, for phones").fill("Lakeside");
  await form.getByRole("button", { name: "Gold" }).click();
  await expect(form.getByRole("status")).toContainText("too light for white words");
  await form.getByRole("button", { name: "Teal" }).click();
  await expect(form.getByRole("status")).toContainText("Easy to read");
  await form.getByLabel("Logo picture").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="28" fill="#0b4f5c"/></svg>') });
  await expect(form.locator("img").first()).toBeVisible();
  await look(page, "look-form");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page).toHaveURL(/\/admin\/school$/);
  await expect.poll(() => navy(page)).toBe("#0b4f5c");
  await page.reload();
  await expect.poll(() => navy(page)).toBe("#0b4f5c");
  await look(page, "your-school-teal");
});

test("5. choices for classes, with one Undo", async ({ page }) => {
  await signIn(page, f.first.email);
  await page.goto("/admin/school/choices");
  const form = page.getByTestId("school-choices");
  await form.getByLabel("Late work", { exact: true }).selectOption("off");
  await form.getByLabel("Stars", { exact: true }).selectOption("off");
  await look(page, "choices");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByTestId("choices-saved")).toBeVisible();
  await page.reload();
  await expect(form.getByLabel("Late work", { exact: true })).toHaveValue("off");
  await page.getByRole("button", { name: "Undo the last change" }).click();
  await expect(form.getByLabel("Late work", { exact: true })).toHaveValue("none");
  await page.goto("/admin/school/calendar");
  await expect(page.getByTestId("admin-page").locator("h1")).toBeVisible();
  await look(page, "calendar");
  await page.goto("/admin/school/office");
  await look(page, "office");
});

test("6. the school's own sign-in page has its look, and signing in there works", async ({ page }) => {
  await page.goto(at);
  await expect(page.getByTestId("school-sign-in")).toBeVisible();
  await expect(page.locator("header")).toContainText(school);
  await expect.poll(() => navy(page)).toBe("#0b4f5c");
  await look(page, "sign-in");
  await page.getByLabel("Email").fill(f.first.email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/at\//);
  await page.context().clearCookies();
  await page.goto("/at/no-such-school");
  await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
});

test("7. someone at two schools changes between them; the other school's things are out of sight", async ({ page }) => {
  // Staff invite the school's own teacher as an admin there too.
  await signIn(page, f.staff.email);
  await page.goto("/staff");
  await page.getByTestId("staff-schools").getByRole("link", { name: new RegExp(school) }).click();
  await page.getByRole("button", { name: "+ Invite an admin" }).click();
  await page.getByTestId("invite-admin").getByLabel("Their email").fill(f.teacherEmail);
  await page.getByTestId("invite-admin").getByRole("button", { name: "Make the invitation" }).click();
  const second = (await page.getByTestId("invite-words").innerText()).match(/code: ([0-9a-f]{32})/)![1];

  await signIn(page, f.teacherEmail);
  await page.goto("/classes");
  await page.getByRole("link", { name: f.courseName }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/classes\/[0-9a-f-]{36}/);
  const classUrl = new URL(page.url()).pathname;
  await page.goto("/invite");
  await page.getByRole("textbox").first().fill(second);
  await page.locator("main form button[type=submit]").click();
  await expect(page).not.toHaveURL(/invite/);
  // The new school is open now: their class is at the other one.
  await page.goto("/classes");
  await expect(page.locator("main")).not.toContainText(f.courseName);
  await expect.poll(() => navy(page)).toBe("#0b4f5c");
  await page.goto(classUrl);
  await expect(page).toHaveURL(/other-school/);
  await expect(page.locator("main")).toContainText(`${f.courseName} is at`);
  await look(page, "other-school");
  await page.getByRole("button", { name: /^Go to/ }).click();
  await expect(page).toHaveURL(new RegExp(classUrl));
  await expect(page.locator("main")).toContainText(f.courseName);
  await expect.poll(() => navy(page)).toBe("#003260");
  await menu(page).locator("summary").click();
  await menu(page).getByRole("button", { name: new RegExp(school) }).click();
  await expect.poll(() => navy(page)).toBe("#0b4f5c");
  // Their student stays with their own school, and never sees the menu.
  await signIn(page, f.student.email);
  await expect(menu(page)).toHaveCount(0);
  await expect.poll(() => navy(page)).toBe("#003260");
});

test("8. turned off, nobody at the school alone can sign in; on again, they can", async ({ page }) => {
  await signIn(page, f.staff.email);
  await page.goto("/staff");
  await page.getByTestId("staff-schools").getByRole("link", { name: new RegExp(school) }).click();
  await page.getByRole("button", { name: "Turn off…" }).click();
  const off = page.getByTestId("turn-off-school");
  await off.getByLabel("Why").fill("Only a test");
  await off.getByLabel(/To be sure/).fill("Something else");
  await off.getByRole("button", { name: "Turn off the school" }).click();
  await expect(off.getByRole("alert")).toContainText("exactly as it is");
  await off.getByLabel(/To be sure/).fill(school);
  await shot(page, "turn-off");
  await off.getByRole("button", { name: "Turn off the school" }).click();
  await expect(page.getByText(`${school} is turned off.`)).toBeVisible();
  const other = await (await page.context().browser()!.newContext()).newPage();
  await other.goto("/login");
  await other.getByLabel("Email").fill(f.first.email);
  await other.getByLabel("Password").fill(seed.password);
  await other.locator('form button[type="submit"]').click();
  await expect(other.getByText("Your school’s STEMwise is turned off")).toBeVisible();
  await expect(other.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await shot(other, "signed-out");
  await other.context().close();
  await page.getByRole("button", { name: "Turn it back on" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Turn it back on" }).click();
  await expect(page.getByText(`${school} is turned off.`)).toHaveCount(0);
  await signIn(page, f.first.email);
});

test("9. an admin sends a problem on to staff, who never see the name", async ({ page }) => {
  const words = `The grades page is blank ${f.tag}`;
  await signIn(page, f.teacherEmail);
  await page.getByRole("button", { name: "Help", exact: true }).filter({ visible: true }).click();
  const panel = page.getByTestId("help-panel").filter({ visible: true });
  await panel.getByRole("button", { name: /broken|wrong|work/i }).first().click();
  await panel.getByRole("textbox").fill(words);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByText("Sent. Thank you!")).toBeVisible();

  await signIn(page, f.admin.email);
  await page.goto("/admin/problems-and-ideas");
  // Whichever school they were at when they sent it, only its own admins have it.
  const row = page.getByTestId("help-list").getByRole("button", { name: new RegExp(words) });
  if ((await row.count()) === 0) {
    await signIn(page, f.first.email);
    await page.goto("/admin/problems-and-ideas");
  }
  await row.click();
  await page.getByTestId("pass-on").getByRole("button", { name: "Send to STEMwise staff" }).click();
  await expect(page.getByTestId("pass-on")).toContainText("STEMwise staff have this.");
  await look(page, "pass-on");

  await signIn(page, f.staff.email);
  await page.goto("/staff/problems-and-ideas");
  const note = page.getByTestId("staff-help").locator("li").filter({ hasText: words });
  await expect(note).toContainText("From a teacher at");
  await expect(note).not.toContainText("Rivera");
  await note.getByRole("button", { name: "Mark done" }).click();
  await expect(note.getByRole("button", { name: "Not done yet" })).toBeVisible();
});
