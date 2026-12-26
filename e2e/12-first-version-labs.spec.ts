import { expect, test } from "@playwright/test";
import { FIRST_VERSIONS } from "../lib/labs/first-versions";
import { closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// The labs that are first versions (lib/labs/first-versions.ts): a teacher can
// preview them and not add them; for a student they aren't there, whatever
// address is typed. No 3D here, so the cloud checks run it (the labs
// themselves open in e2e/39-first-version-labs.spec.ts, on the Mac).

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("first versions are Coming soon in the picker, with a Preview and no Add", async ({ page }) => {
    await page.goto(`/classes/${seed.chem.id}/units`);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
    await page.getByRole("button", { name: /^Lab here/ }).click();
    for (const lab of FIRST_VERSIONS) {
      const card = page.getByTestId("lab-picker-card").filter({ has: page.getByText(lab.name, { exact: true }) });
      await expect(card.getByText("Coming soon"), lab.id).toBeVisible();
      await expect(card.getByRole("link", { name: "Preview" })).toHaveAttribute("href", `/labs/${lab.id}/lab?mode=guided&preview=1`);
      await expect(card.getByTestId("lab-picker-add")).toHaveCount(0);
    }
  });

  test("a first version's page offers both previews", async ({ page }) => {
    await page.goto("/labs/gas-laws");
    await expect(page.getByRole("heading", { name: "Gas laws" })).toBeVisible();
    await expect(page.getByTestId("lab-preview-guided")).toBeVisible();
    await expect(page.getByTestId("lab-preview-free_play")).toBeVisible();
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  for (const lab of FIRST_VERSIONS) {
    test(`${lab.id}: a student can't open it, even with a preview address`, async ({ page }) => {
      for (const path of [`/labs/${lab.id}`, `/labs/${lab.id}/lab?mode=guided`, `/labs/${lab.id}/lab?mode=guided&preview=1&dev=1`]) {
        await page.goto(path);
        await expect(page.getByText("This page could not be found"), path).toBeVisible();
        await expect(page.getByTestId("lab-briefing")).toHaveCount(0);
        await expect(page.getByTestId("enter-lab")).toHaveCount(0);
      }
    });
  }
});
