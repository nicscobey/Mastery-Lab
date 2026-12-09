import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, unit } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Phase 8a: the test builder (docs/redesign-phase-8-plan.md). The teacher
// makes a quiz in Chemistry's Unit 2 from + Add to unit, writes a question
// only on the test, picks two from a skill, adds a random block, writes one
// saved to a skill (held out of practice), sets points and the time limit,
// and publishes. These tests change data, so they run in this order.
const { chem } = seed;
const cls = `/classes/${chem.id}`;
const QUIZ = "Moles check-in";
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: true });
const totals = (page: Page) => page.getByTestId("test-totals");
const items = (page: Page) => page.getByTestId("test-item");

/** No form of "master" on the page (CLAUDE.md wording rule). */
async function noMasterWord(page: Page) {
  await expect(page.locator("body")).not.toContainText(/master/i);
}

async function writeQuestion(page: Page, prompt: string, saveTo: "Only on this test" | "Add to an existing skill", skill?: string) {
  const form = page.getByTestId("write-question");
  await page.getByRole("tab", { name: "Write new" }).click();
  await form.getByLabel("Question").fill(prompt);
  for (const [i, letter] of ["A", "B", "C", "D"].entries()) {
    await form.getByLabel(`Choice ${letter}`, { exact: true }).fill(`${prompt} choice ${i + 1}`);
  }
  await form.getByLabel("Choice B is correct").check();
  await form.getByLabel(saveTo).check();
  if (skill) await form.getByLabel("Skill", { exact: true }).selectOption({ label: skill });
  await form.getByRole("button", { name: "Save and add to test" }).click();
  await expect(items(page).filter({ hasText: prompt })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("+ Add to unit → New test here makes a draft quiz in that unit", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
    await page.getByRole("menuitem", { name: /^New test here/ }).click();
    await expect(page).toHaveURL(/\/tests\/new\?unit=/);
    await expect(page.getByRole("heading", { level: 1, name: "New test", exact: true })).toBeVisible();
    await expect(page.getByText(/^In Chemistry .* · Unit 2: Moles$/)).toBeVisible();
    await page.getByLabel("Name").fill(QUIZ);
    await page.getByRole("button", { name: "Create and add questions" }).click();

    await expect(page).toHaveURL(/\/tests\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: QUIZ })).toBeVisible();
    await expect(page.getByRole("main").getByText("Draft", { exact: true })).toBeVisible();
    await expect(page.getByText("Not assigned yet. Publish the quiz to assign it to periods.")).toBeVisible();
    await expect(totals(page)).toContainText("0 questions · 0 points");
    // Publishing an empty test says what's missing.
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Add at least one question before publishing.");
    await noMasterWord(page);
  });

  test("builder: write, pick, random block, held question, points, settings, publish", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await page.getByRole("link", { name: QUIZ, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: QUIZ })).toBeVisible();

    // Only on this test.
    await writeQuestion(page, "Which unit is the mole?", "Only on this test");
    await expect(page.getByRole("heading", { level: 3, name: "Only on this test" })).toBeVisible();
    await expect(totals(page)).toContainText("1 question · 1 point");

    // Pick two from a skill, with how the class does on them in practice.
    await page.getByRole("tab", { name: "Pick" }).click();
    await page.getByLabel("Skill", { exact: true }).selectOption({ label: "Mole conversions" });
    await expect(page.getByText(/Correct in practice/).first()).toBeVisible();
    const boxes = page.getByRole("region", { name: "Add questions" }).getByRole("checkbox");
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole("button", { name: "Add 2 questions" }).click();
    await expect(totals(page)).toContainText("3 questions · 3 points");
    await expect(page.getByRole("heading", { level: 3, name: "Mole conversions" })).toBeVisible();

    // A random block can't ask for more than the skill has.
    await page.getByRole("tab", { name: "Random" }).click();
    await page.getByLabel("Skill", { exact: true }).selectOption({ label: "Molar mass" });
    await page.getByLabel("How many").fill("11");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("This skill has only 10 questions to draw from.");
    await page.getByLabel("How many").fill("3");
    await page.getByLabel("Points each").fill("2");
    await page.getByRole("button", { name: "Add random block" }).click();
    await expect(items(page).filter({ hasText: "3 random from Molar mass" })).toBeVisible();
    await expect(totals(page)).toContainText("6 questions · 9 points");

    // Saved to a real skill: held out of practice until the test closes.
    await writeQuestion(page, "How many grams in a mole of carbon?", "Add to an existing skill", "Molar mass");
    await expect(items(page).filter({ hasText: "How many grams in a mole of carbon?" })).toContainText(
      "Held out of practice until this test closes",
    );
    await expect(totals(page)).toContainText("7 questions · 10 points");

    // Points on the first question.
    const first = items(page).filter({ hasText: "Which unit is the mole?" });
    await first.getByRole("spinbutton").fill("3");
    await first.getByRole("spinbutton").press("Enter");
    await expect(totals(page)).toContainText("7 questions · 12 points");

    // Settings.
    const settings = page.getByTestId("test-settings");
    await settings.getByLabel("Time limit (minutes)").fill("45");
    await settings.getByRole("button", { name: "Save settings" }).click();
    await expect(settings.getByText("Saved")).toBeVisible();
    await expect(page.getByText(/45 min · 7 questions · 12 points/)).toBeVisible();

    // Reload: everything was saved.
    await page.reload();
    await expect(totals(page)).toContainText("7 questions · 12 points");
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("main").getByText("Published", { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("Not assigned yet.", { exact: true })).toBeVisible();
    await noMasterWord(page);
    await shot(page, "test-builder");
  });

  test("Units tab: the quiz in its unit with a Quiz tag and the Tests filter; no hidden skill", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    const moles = unit(page, "Unit 2: Moles");
    const row = moles.locator("li").filter({ has: page.getByRole("link", { name: QUIZ, exact: true }) });
    await expect(row).toContainText("Quiz");
    await expect(row).toContainText("45 min");
    await expect(row).toContainText("Not assigned yet");
    await expect(page.getByText("Only on this test")).toHaveCount(0);

    const show = page.getByRole("group", { name: "Show" });
    await show.getByRole("button", { name: "Tests", exact: true }).click();
    await expect(page.getByRole("link", { name: QUIZ, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Moles practice", exact: true })).toHaveCount(0);
    await show.getByRole("button", { name: "All", exact: true }).click();
  });

  test("a test that was never assigned can be removed", async ({ page }) => {
    await page.goto(`${cls}/tests/new`);
    await page.getByLabel("Name").fill("Throwaway quiz");
    await page.getByRole("button", { name: "Create and add questions" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Throwaway quiz" })).toBeVisible();
    acceptConfirm(page, /^Remove Throwaway quiz from this class\?/);
    await page.getByRole("button", { name: "Remove from class" }).click();
    await expect(page).toHaveURL(new RegExp(`${cls}/units$`));
    await expect(page.getByRole("link", { name: "Throwaway quiz", exact: true })).toHaveCount(0);
  });
});
