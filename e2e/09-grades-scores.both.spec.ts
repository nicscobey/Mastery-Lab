import { expect, test, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Fill in empty scores and Curve scores, in an item's menu on Grades
// (docs/grade-changes-design.md). Each test takes back what it changed.
const { earth } = seed;
const { ada, gia, lee, mo } = earth.students;
const [e1] = earth.periods;
const url = `/classes/${earth.id}/grades?period=${e1.id}`;

const button = (page: Page) => page.getByRole("button", { name: "Options for Rocks practice" });
const menu = (page: Page) => page.getByTestId("column-menu");
const box = (page: Page) => page.getByTestId("change-scores");
const score = (page: Page, name: string) => page.getByTestId("grades-row").filter({ hasText: name }).getByTestId("grades-cell-text").first();
const preview = (page: Page) => box(page).getByTestId("score-preview").locator("tbody tr");

async function choose(page: Page, name: string | RegExp) {
  await expect(button(page)).toBeEnabled();
  await settled(page);
  await button(page).click();
  await menu(page).getByRole("menuitem", { name }).click();
}

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });
  test.describe.configure({ mode: "serial" });

  test("fill in a missing score: a preview, then the score, what it was, and Undo", async ({ page }) => {
    await page.goto(url);
    await choose(page, "Fill in empty scores…");
    await expect(box(page)).toContainText(`Rocks practice · ${e1.label}`);
    await expect(preview(page)).toHaveCount(1);
    await expect(preview(page)).toContainText(mo.name);
    await box(page).getByRole("textbox", { name: "Score" }).fill("");
    await expect(box(page)).toContainText("Type a number from 0 to 100.");
    await expect(box(page).getByRole("button", { name: "Apply" })).toBeDisabled();
    await box(page).getByRole("textbox", { name: "Score" }).fill("50");
    await expect(preview(page).getByRole("cell")).toHaveText(["0%", "50%"]);
    await expect(score(page, mo.name), "nothing is saved before Apply").toHaveText("Missing");
    await box(page).getByRole("button", { name: "Apply to 1 score" }).click();
    await expect(box(page)).toHaveCount(0);
    await expect(score(page, mo.name)).toContainText("50%");
    await expect(score(page, mo.name)).toContainText("Filled in · was Missing");
    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await expect(score(page, mo.name)).toHaveText("Missing");
  });

  test("curve: everyone with a score, never over 100% unless allowed; taken back from the menu", async ({ page }) => {
    await page.goto(url);
    await choose(page, /^Curve scores…/);
    // Ada 85, Gia 100; Mo has none.
    const add = box(page).getByRole("textbox", { name: "Add" });
    await add.fill("10");
    await expect(preview(page).filter({ hasText: ada.name }).getByRole("cell")).toHaveText(["85%", "95%"]);
    await expect(preview(page).filter({ hasText: gia.name }).getByRole("cell")).toHaveText(["100%", "100%"]);
    await expect(preview(page).filter({ hasText: mo.name })).toHaveCount(0);
    await box(page).getByRole("checkbox", { name: "Allow more than 100%" }).check();
    await expect(preview(page).filter({ hasText: gia.name }).getByRole("cell").last()).toHaveText("110%");
    await box(page).getByRole("radio", { name: /Make the highest score 100%/ }).check();
    await expect(box(page)).toContainText("The highest score is already 100%.");
    await box(page).getByRole("radio", { name: "Add the same to every score" }).check();
    await box(page).getByRole("checkbox", { name: "Allow more than 100%" }).uncheck();
    await box(page).getByRole("button", { name: /^Apply to \d scores$/ }).click();
    await expect(box(page)).toHaveCount(0);
    await expect(score(page, ada.name)).toContainText("Curved · was 85%");
    await expect(score(page, lee.name)).toContainText("Curved");
    await expect(score(page, mo.name)).toHaveText("Missing");
    await page.reload();
    await expect(score(page, ada.name)).toContainText("95%");
    await choose(page, /^Undo curve/);
    await expect(score(page, ada.name)).toHaveText("85%");
    await expect(score(page, ada.name)).not.toContainText("Curved");
  });
});
