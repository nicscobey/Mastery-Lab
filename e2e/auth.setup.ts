import { expect, test as setup } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Signs in each seeded account once and saves its cookies for the tests.
for (const who of ["teacher", "student", "lena", "newTeacher", "oneTeacher", "importTeacher"] as const) {
  setup(`sign in: ${who}`, async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(seed[who].email);
    await page.getByLabel("Password").fill(seed.password);
    await page.locator('form button[type="submit"]').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.context().storageState({ path: authFile(who) });
  });
}
