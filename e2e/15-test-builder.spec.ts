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
const [p2, p3] = chem.periods;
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

/** A date three days from now at 15:00, for a datetime-local field. */
function inThreeDays(hour = 15) {
  const d = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  d.setHours(hour, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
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

  test("held question: the Units count leaves it out; the skill page marks it until released", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await expect(unit(page, "Unit 2: Moles").getByRole("link", { name: "Molar mass", exact: true }).locator("..")).toContainText("10 questions");
    await unit(page, "Unit 2: Moles").getByRole("link", { name: "Molar mass", exact: true }).click();
    await expect(page.getByTestId("skill-active")).toHaveText("10 active(1 held for a test)");
    const row = page.locator("li").filter({ has: page.getByTestId("held-note") });
    await expect(row.getByTestId("held-note")).toHaveText(`Held for ${QUIZ} (not assigned yet)`);
    await noMasterWord(page);
  });

  test("assign to periods: rows with counts and settings, edit, release results, archive", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await page.getByRole("link", { name: QUIZ, exact: true }).click();
    const form = page.getByTestId("test-assign-form");
    await expect(form).toBeVisible();
    // Graded by default; no Completion option.
    await expect(form.getByRole("radio", { name: /^Graded/ })).toBeChecked();
    await expect(form.getByText("Completion")).toHaveCount(0);
    // The class's course defaults (built in: scores right after they submit, the periodic table).
    await expect(form.getByRole("radio", { name: "Right after they submit" })).toBeChecked();
    await expect(form.getByRole("checkbox", { name: "Periodic table" })).toBeChecked();
    await form.getByLabel("Closing time", { exact: true }).fill(inThreeDays());
    await form.getByRole("checkbox", { name: "Periodic table" }).check();
    await form.getByRole("radio", { name: "When you release them" }).check();
    // Only Periods 2 and 3 (other specs may have added periods to this class).
    for (const box of await form.getByRole("checkbox", { name: /^Period \d/ }).all()) {
      const name = (await box.getAttribute("aria-label")) ?? (await box.evaluate((el) => el.closest("label")?.textContent ?? ""));
      if (!name.includes(p2.label) && !name.includes(p3.label)) await box.uncheck();
    }
    await form.getByRole("button", { name: "Assign to 2 periods" }).click();

    const rows = page.getByTestId("test-period-row");
    await expect(rows).toHaveCount(2);
    const row2 = rows.filter({ hasText: p2.label });
    await expect(row2.getByTestId("test-period-counts")).toContainText("not started · 0 in progress · 0 submitted");
    await expect(row2).toContainText("Results: when you release them · answers not shown · sheets: Periodic table");
    await expect(rows.filter({ hasText: p3.label })).toBeVisible();

    // Edit one period: a later close time and show answers.
    await row2.getByText("Edit dates and settings").click();
    const edit = row2.getByTestId("test-period-edit");
    await edit.getByLabel("Closing time", { exact: true }).fill(inThreeDays(16));
    await edit.getByLabel(/^Show answers/).check();
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit.getByText("Saved.")).toBeVisible();
    await expect(row2).toContainText("answers shown");

    // Release results (manual), then it's marked released.
    acceptConfirm(page, `Release results in ${p3.label}? Students who have submitted see their scores now.`);
    await rows.filter({ hasText: p3.label }).getByRole("button", { name: "Release results" }).click();
    await expect(rows.filter({ hasText: p3.label })).toContainText("(released)");

    // Archive in Period 3, then bring it back.
    acceptConfirm(page, /^Archive this test in /);
    await rows.filter({ hasText: p3.label }).getByRole("button", { name: "Archive" }).click();
    await expect(rows.filter({ hasText: p3.label })).toContainText("Archived");
    await rows.filter({ hasText: p3.label }).getByRole("button", { name: "Unarchive" }).click();
    await expect(rows.filter({ hasText: p3.label }).getByRole("button", { name: "Archive" })).toBeVisible();

    // Assigned: Remove gives way to Archive, and Back to draft is gone.
    await expect(page.getByRole("button", { name: "Remove from class" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to draft" })).toHaveCount(0);
    await noMasterWord(page);
    await shot(page, "test-periods");
  });

  test("held question: the skill page says until it closes, and Release to practice ends the hold", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByRole("link", { name: "Molar mass", exact: true }).click();
    const row = page.locator("li").filter({ has: page.getByTestId("held-note") });
    await expect(row.getByTestId("held-note")).toHaveText(`Held for ${QUIZ} until it closes`);
    await row.locator("summary").click();
    acceptConfirm(page, `Students may see this question in practice before they take ${QUIZ}. Release it?`);
    await row.getByRole("button", { name: "Release to practice" }).click();
    await expect(page.getByTestId("held-note")).toHaveCount(0);
    await expect(page.getByTestId("skill-active")).toHaveText("11 active");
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
