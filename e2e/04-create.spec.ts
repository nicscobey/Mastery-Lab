import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Browser test list items 26-28: creating outside a class page.
const { chem } = seed;

test.describe("a teacher with classes", () => {
  test.use({ storageState: authFile("teacher") });

  test("26. New practice: choose the class, then its units", async ({ page }) => {
    await page.goto("/reviews/new");
    const classSelect = page.getByLabel("Class", { exact: true });
    await expect(classSelect).toHaveValue("");
    await expect(page.getByLabel("Unit", { exact: true })).toBeDisabled();
    await classSelect.selectOption({ label: chem.name });
    await expect(page.getByLabel("Unit", { exact: true }).locator("option")).toContainText([
      "No unit",
      "Unit 1: Atoms",
      "Unit 2: Moles",
    ]);
  });

  test("26. New skill from a class's + New lands on its skill page in that unit", async ({ page }) => {
    await page.goto(`/question-bank/new?class=${chem.id}&unit=${chem.units.gases}`);
    await expect(page.getByText(`In ${chem.name} · Unit 3: Gases`)).toBeVisible();
    await page.getByLabel("Title").fill("Ideal gas law");
    await page.getByRole("button", { name: "Create skill" }).click();
    await expect(page).toHaveURL(new RegExp(`/classes/${chem.id}/skills/[0-9a-f-]{36}$`));
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Unit 3: Gases");
    await expect(page.getByText("0 active")).toBeVisible();
  });

  test("28. the Canvas import page opens from a class", async ({ page }) => {
    await page.goto(`/question-bank/import?class=${chem.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});

test.describe("a teacher with no classes", () => {
  test.use({ storageState: authFile("newTeacher") });

  test("27. is asked to create a class first", async ({ page }) => {
    for (const url of ["/reviews/new", "/question-bank/new"]) {
      await page.goto(url);
      await expect(page.getByText("Practice and skills belong to a class. Create a class first.")).toBeVisible();
      await expect(page.getByRole("link", { name: /class/i }).filter({ hasText: /new class|create/i }).first()).toHaveAttribute(
        "href",
        "/classes/new",
      );
    }
  });
});
