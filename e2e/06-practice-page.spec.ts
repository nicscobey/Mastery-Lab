import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Found while testing phase 2: a practice may only use skills and periods of
// its own class, so its page offers only those.
test.use({ storageState: authFile("teacher") });
const { chem, phys } = seed;

test("a practice's page offers only its class's skills and periods", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/practice/${chem.practice.molesPractice}?tab=skills`);
  await expect(page.getByRole("button", { name: "Add Atomic structure" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Vectors" })).toHaveCount(0);
  await page.getByTestId("tab-periods").click();
  const planner = page.getByTestId("assign-planner");
  await expect(planner.getByRole("checkbox", { name: "Period 5", exact: true })).toBeVisible();
  await expect(planner.getByRole("checkbox", { name: "Period 1", exact: true })).toHaveCount(0);
});

test("a skill shared into a class can be added to that class's practice", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/skills/${chem.skills.atomic}`);
  await page.getByLabel("Share with another class").selectOption({ label: phys.name });
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText(`Shared with ${phys.name}`).first()).toBeVisible();

  await page.goto(`/classes/${phys.id}/practice/${phys.practice.vectorsPractice}?tab=skills`);
  await page.getByRole("button", { name: "Add Atomic structure" }).click();
  // Saved on its own, and added to the period that has the practice.
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove Atomic structure" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toHaveCount(0);
});
