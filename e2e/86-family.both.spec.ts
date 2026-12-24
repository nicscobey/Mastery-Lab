import { expect, test, type Page } from "@playwright/test";
import { seedFamily, type Family } from "./family-seed";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// Roles (docs/roles-design.md): a student makes an observer code in their
// Profile, an observer enters it, and sees the student's classes, what's due,
// grades and skill levels, read-only; nobody else can open that student's page. An
// admin invites teachers on the Admin page; nobody else can open it.

test.describe.configure({ mode: "serial" });

let f: Family;
let code = "";
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedFamily(`f86-${browserName}`);
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. a student makes an observer code in their Profile", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto("/profile");
  const box = page.getByTestId("family-access");
  await expect(box).toContainText("No one yet");
  await box.getByTestId("make-family-code").click();
  code = (await box.getByTestId("family-code").innerText()).trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  await expect(box).toContainText("This is the only time you'll see it");
  await expect(box.getByTestId("make-family-code")).toHaveText("Make a new code");
});

test("2. a new account enters the code, and goes straight to their one student", async ({ page }) => {
  await signIn(page, f.parent.email);
  await closeTour(page);
  await page.getByTestId("parent-way-in").click();
  await expect(page).toHaveURL(/\/family$/);
  // A wrong code first: a plain message.
  await page.getByLabel("Observer code").fill("ZZZZZZ");
  await page.getByRole("button", { name: "Add student" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That code didn't work" })).toBeVisible();
  await page.getByLabel("Observer code").fill(code.toLowerCase());
  await page.getByRole("button", { name: "Add student" }).click();
  await expect(page).toHaveURL(new RegExp(`/family/${f.student.id}$`));

  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/family/${f.student.id}$`));
  const kim = page.getByTestId("family-student-page");
  await expect(kim.getByTestId("family-due")).toContainText("Moles practice");
  await expect(kim.getByTestId("family-classes")).toContainText("Ms. Rivera");
  await expect(kim.getByTestId("family-classes")).toContainText("No grade yet");
  await expect(page.getByTestId("student-switch")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/parent|family/i);
  // Nothing to do but look: no Classes or Labs in the navigation.
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link", { name: "Labs" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Classes" })).toHaveCount(0);

  const detail = page.getByTestId("family-student-page");
  await expect(detail.getByRole("heading", { name: "Kim Park" })).toBeVisible();
  // Four tabs: classes, what's due, last week, and skills. The open one is in the address, so a reload keeps it.
  const tabs = detail.getByRole("navigation", { name: "Kim Park" });
  await expect(tabs.getByRole("link")).toHaveText(["Classes", "Coming up", "Last week", "Skills"]);
  await expect(tabs.getByRole("link", { name: "Classes" })).toHaveAttribute("aria-current", "page");
  await expect(detail.getByTestId("family-classes")).toContainText(f.courseName);
  await tabs.getByRole("link", { name: "Coming up" }).click();
  await expect(tabs.getByRole("link", { name: "Coming up" })).toHaveAttribute("aria-current", "page");
  await expect(detail.getByRole("heading", { name: "Coming up" })).toBeVisible();
  await tabs.getByRole("link", { name: "Last week" }).click();
  await expect(detail.getByRole("heading", { name: "Last week" })).toBeVisible();
  await expect(detail).toContainText("Nothing was due last week.");
  await tabs.getByRole("link", { name: "Skills" }).click();
  await expect(detail.getByTestId("family-class")).toBeVisible();
  await page.reload();
  await expect(tabs.getByRole("link", { name: "Skills" })).toHaveAttribute("aria-current", "page");
  await expect(detail.getByTestId("family-class")).toContainText("Counting moles");
  await expect(detail.getByTestId("family-class")).toContainText("Developing");
  // Never the word "master".
  expect(await page.locator("body").innerText()).not.toMatch(/master/i);
  // Phone width: nothing runs off the side.
  await page.setViewportSize({ width: 375, height: 800 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("3. the student sees who is linked; a used code doesn't work again; a stranger can't open the student's page", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto("/profile");
  await expect(page.getByTestId("family-parents")).toContainText("Jordan Park");

  await page.context().clearCookies();
  await signIn(page, f.stranger.email);
  await page.goto("/family");
  await page.getByLabel("Observer code").fill(code);
  await page.getByRole("button", { name: "Add student" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That code didn't work" })).toBeVisible();
  await page.goto(`/family/${f.student.id}`);
  await expect(page.getByTestId("family-student-page")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
});

test("4. an admin sees who's in the school, invites a teacher and cancels it; others can't open Admin", async ({ page, browserName }) => {
  await signIn(page, f.admin.email);
  await closeTour(page);
  await page.getByRole("navigation", { name: "Main" }).last().getByRole("link", { name: "Admin" }).first().click();
  const admin = page.getByTestId("admin-page");
  await admin.getByRole("searchbox", { name: "Find a person" }).fill(f.parent.email);
  await expect(admin.getByTestId("people")).toContainText("Follows Kim Park");
  await admin.getByRole("searchbox", { name: "Find a person" }).fill("");
  const email = `new-${browserName}-${Date.now()}@school.test`;
  await admin.getByRole("button", { name: "+ Invite" }).click();
  await page.getByLabel("Teacher's email").fill(email);
  await page.getByRole("button", { name: "Invite teacher" }).click();
  await expect(page.getByTestId("invite-code")).toHaveText(/^[0-9a-f]{32}$/);
  await page.keyboard.press("Escape");
  await admin.getByRole("button", { name: "See invitations" }).click();
  const row = page.getByTestId("waiting-invites").getByRole("listitem").filter({ hasText: email });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Cancel invitation" }).click();
  await expect(row).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, f.parent.email);
  await page.goto("/admin");
  await expect(page).not.toHaveURL(/\/admin/);
  await expect(page.getByTestId("admin-page")).toHaveCount(0);
});
