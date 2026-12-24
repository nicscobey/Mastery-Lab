import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Browser test list item 29: students see their class (Unit work since phase 6).
test.use({ storageState: authFile("student") });
const { chem } = seed;

test("29. a student opening their class sees their practice", async ({ page }) => {
  await page.goto(`/classes/${chem.periods[0].id}`);
  await expect(page).toHaveURL(`/classes/${chem.id}`);
  await expect(page.getByTestId("class-overview")).toBeVisible();
  await page.goto(`/classes/${chem.id}/work`);
  await expect(page.getByRole("main").getByText("Moles practice").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Class" }).getByRole("link")).toHaveText(["Overview", "Unit work", "My skills", "Grades"]);
});

test("29. a student can't open the teacher's class pages", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/units`);
  await expect(page).not.toHaveURL(/\/units$/);
  await page.goto(`/classes/${chem.id}/skills/${chem.skills.moleConv}`);
  await expect(page.getByText("Mole conversions")).toHaveCount(0);
});
