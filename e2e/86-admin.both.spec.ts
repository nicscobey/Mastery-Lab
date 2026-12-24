import { expect, test, type Page } from "@playwright/test";
import { seedFamily, type Family } from "./family-seed";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// Roles (docs/roles-design.md): an admin invites teachers on the Admin page;
// nobody else can open it. Observers: 86-observers.

let f: Family;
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

test("an admin sees who's in the school, invites a teacher and cancels it; others can't open Admin", async ({ page, browserName }) => {
  await signIn(page, f.admin.email);
  await closeTour(page);
  await page.getByRole("navigation", { name: "Main" }).last().getByRole("link", { name: "Admin" }).first().click();
  const admin = page.getByTestId("admin-page");
  await admin.getByRole("searchbox", { name: "Find a person" }).fill(f.teacherEmail);
  await expect(admin.getByTestId("people")).toContainText("Ms. Rivera");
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
