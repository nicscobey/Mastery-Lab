import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Printing an assessment (docs/one-page-builder-design.md §11, step 10):
// the Print dialog, different versions with keys and the summary grid, the
// saved set, and a paper score typed for one student.
// Its own quiz each run (e2e/sheets-fixture.mjs: 3 questions, every
// reference sheet, open now in Period 2), so it has no random blocks.
const { chem, students } = seed;
const [p2] = chem.periods;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

let quiz = { testId: "", periodTestId: "" };
test.beforeAll(() => {
  const title = `Print check ${Math.random().toString(36).slice(2, 7)}`;
  quiz = JSON.parse(
    execFileSync("node", [path.join(__dirname, "sheets-fixture.mjs"), seed.teacher.email, chem.id, p2.id, title], { encoding: "utf8" }),
  );
});

test("Print…: three versions, keys and the summary grid; the set is saved", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/tests/${quiz.testId}`, { timeout: 90_000 });
  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByTestId("print-button").click();
  const dialog = page.getByTestId("print-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("print-preview").getByTestId("preview-name-lines")).toBeVisible();
  // Same version (the default): no count, one copy and one key; more copies come from the printer's dialog.
  await expect(dialog.getByTestId("print-mode-same")).toBeChecked();
  await expect(dialog.getByTestId("print-same-hint")).toHaveText("Choose how many copies in your printer’s dialog.");
  await expect(dialog.locator('input[type="number"]')).toHaveCount(1);
  await expect(dialog.getByLabel("Versions")).toBeVisible();
  await expect(dialog.getByTestId("print-plan")).toHaveText("1 copy, the same version for everyone · 1 key");

  await dialog.getByTestId("print-versions").fill("3");
  await expect(dialog.getByTestId("print-mode-versions")).toBeChecked();
  // No random blocks: versions only shuffle.
  await expect(dialog.getByTestId("print-warning")).toHaveText("These copies only differ in order.");
  await dialog.getByTestId("print-summary").check();
  await dialog.getByRole("checkbox", { name: "Space to show work" }).uncheck();
  await expect(dialog.getByTestId("print-preview").locator(".border-dashed")).toHaveCount(0);
  await expect(dialog.getByTestId("print-plan")).toHaveText("3 different versions, one per copy · 3 keys");
  await dialog.getByTestId("print-make").click();
  await expect(dialog.getByTestId("print-made")).toBeVisible();
  const copiesHref = (await dialog.getByTestId("print-open-copies").getAttribute("href"))!;
  const keysHref = (await dialog.getByTestId("print-open-keys").getAttribute("href"))!;
  await expect(dialog.getByTestId("print-open-keys")).toHaveText("3 answer keys + summary");

  // Student copies: one per version, every question, the sheets at the end, no keys.
  await page.goto(copiesHref);
  const copies = page.getByTestId("print-copy");
  await expect(copies).toHaveCount(3);
  for (const [i, version] of ["1", "2", "3"].entries()) {
    await expect(copies.nth(i)).toHaveAttribute("data-version", version);
    await expect(copies.nth(i).getByTestId("print-question")).toHaveCount(3);
    await expect(copies.nth(i).getByTestId("print-version").first()).toHaveText(`Version ${version}`);
    await expect(copies.nth(i).getByTestId("print-sheet")).toHaveCount(5);
  }
  await expect(copies.first().getByTestId("print-name-lines")).toBeVisible();
  await expect(page.getByTestId("print-key")).toHaveCount(0);
  await expect(page.getByTestId("print-now")).toBeVisible();

  // Keys: one per version, and the grid (a row per version, a column per question).
  await page.goto(keysHref);
  await expect(page.getByTestId("print-key")).toHaveCount(3);
  await expect(page.getByTestId("print-key").first().getByTestId("print-key-answer")).toHaveCount(3);
  await expect(page.getByTestId("print-key-answer").first()).toContainText(/^1\. [A-D]: Right/);
  const grid = page.getByTestId("print-summary");
  await expect(grid.locator("tbody tr")).toHaveCount(3);
  await expect(grid.locator("thead th")).toHaveCount(4);
  await expect(page.getByTestId("print-copy")).toHaveCount(0);

  // Saved: it's listed the next time.
  await page.goto(`/classes/${chem.id}/tests/${quiz.testId}`);
  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByTestId("print-button").click();
  await expect(page.getByTestId("print-sets").getByRole("listitem")).toHaveCount(1);
  await expect(page.getByTestId("print-sets")).toContainText("3 different versions, one per copy");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("print-dialog")).toHaveCount(0);
  await expect(page.getByTestId("print-button")).toBeFocused();
});

test("Same version for everyone: one copy and one key, saved as one copy", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/tests/${quiz.testId}`, { timeout: 90_000 });
  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByTestId("print-button").click();
  const dialog = page.getByTestId("print-dialog");
  await expect(dialog.getByTestId("print-mode-same")).toBeChecked();
  await dialog.getByTestId("print-make").click();
  await expect(dialog.getByTestId("print-made")).toBeVisible();
  const copiesHref = (await dialog.getByTestId("print-open-copies").getAttribute("href"))!;
  const keysHref = (await dialog.getByTestId("print-open-keys").getAttribute("href"))!;
  await page.goto(copiesHref);
  await expect(page.getByTestId("print-copy")).toHaveCount(1);
  await expect(page.getByText("student copies · 1 copy")).toBeVisible();
  await page.goto(keysHref);
  await expect(page.getByTestId("print-key")).toHaveCount(1);
  await page.goto(`/classes/${chem.id}/tests/${quiz.testId}`);
  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByTestId("print-button").click();
  await expect(page.getByTestId("print-sets").getByRole("listitem").first()).toContainText("1 copy, the same version for everyone");
});

test("a paper score for one student: counted, noted with the version", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/tests/${quiz.testId}/periods/${p2.id}`, { timeout: 90_000 });
  const avery = page.getByTestId("test-result-row").filter({ hasText: students.avery.name });
  await avery.getByTestId("student-manage").locator("summary").click();
  const form = avery.getByTestId("paper-score");
  await form.getByLabel("Score (%)").fill("80");
  await form.getByLabel("Version (optional)").fill("2");
  await form.getByRole("button", { name: "Save paper score" }).click();
  await expect(form.getByRole("status")).toHaveText("✓ Saved");
  await page.reload();
  const row = page.getByTestId("test-result-row").filter({ hasText: students.avery.name });
  await expect(row.getByTestId("result-score")).toContainText("80%");

  // A second paper score, past the one attempt allowed: kept, and Results says which counts.
  await row.getByTestId("student-manage").locator("summary").click();
  const again = row.getByTestId("paper-score");
  await again.getByLabel("Score (%)").fill("60");
  await again.getByRole("button", { name: "Save paper score" }).click();
  await expect(again.getByRole("status")).toHaveText("✓ Saved");
  await page.reload();
  const twice = page.getByTestId("test-result-row").filter({ hasText: students.avery.name });
  await expect(twice.getByTestId("result-score")).toContainText("80%");
  await expect(twice).toContainText("2 attempts");
  await expect(twice.getByTestId("result-counted")).toHaveText("Attempt 1 (on paper, version 2) counts (the highest)");

  // Its page: scored on paper, no answers online, and which attempt counts.
  await twice.getByRole("link", { name: "View paper" }).click();
  await expect(page.getByTestId("paper-summary")).toContainText("Scored on paper: 60%");
  await expect(page.getByTestId("paper-on-paper")).toBeVisible();
  const attempts = page.getByTestId("paper-attempts");
  await expect(attempts.locator("li")).toHaveText([/Attempt 1 \(on paper, version 2\).*80%.*Counts/, /Attempt 2 \(on paper\).*60%/]);
  await expect(attempts.getByTestId("attempt-counts-badge")).toHaveCount(1);
});
