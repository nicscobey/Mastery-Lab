import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, material, unit, unitChosen, writeNew } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// The assessment page (docs/one-page-builder-design.md §3–§5; phase 8a's
// questions). The teacher makes a draft in Chemistry's Unit 2 from + Add to
// unit (no New page, no Publish step), names it, writes a question only on
// it, picks two from a skill, adds a random block, writes one saved to a
// skill (held out of practice), sets points, then the time limit and results
// on Settings, and assigns Periods 2 and 3 by date and time (no school
// calendar yet: that's 23). These tests change data, so they run in this
// order; 16–21 take the quiz.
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

async function writeQuestion(page: Page, prompt: string, skill?: string) {
  const form = page.getByTestId("write-question");
  await writeNew(page);
  await form.getByLabel("Question", { exact: true }).fill(prompt);
  for (const [i, letter] of ["A", "B", "C", "D"].entries()) {
    await form.getByLabel(`Choice ${letter}`, { exact: true }).fill(`${prompt} choice ${i + 1}`);
  }
  await form.getByLabel("Choice B is correct").check();
  if (skill) await form.getByLabel("Keep it in").selectOption({ label: skill });
  await form.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
  await expect(items(page).filter({ hasText: prompt })).toBeVisible();
}

/** A date three days from now at `hour`:00, for a datetime-local field. */
function inThreeDays(hour = 15) {
  const d = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  d.setHours(hour, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}

/** inThreeDays() a day later (the same clock time). */
function inFourDays(hour = 15) {
  const d = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  d.setHours(hour, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}

const tab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Assessment" }).getByRole("tab", { name });

test.describe.configure({ mode: "serial" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("+ Add to unit → New assessment here makes a draft and opens it, the name selected; no Publish", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
    await unit(page, "Unit 2: Moles").getByRole("menuitem", { name: /^New assessment here/ }).click();

    await expect(page).toHaveURL(/\/tests\/[0-9a-f-]{36}$/);
    const name = page.getByTestId("assessment-name");
    await expect(name).toHaveValue("Untitled assessment");
    await expect(name).toBeFocused();
    // Selected: typing replaces it.
    await page.keyboard.type(QUIZ);
    await expect(name).toHaveValue(QUIZ);
    await expect(page.getByTestId("saved-check").first()).toHaveAttribute("data-visible", "true");
    await expect(page.getByTestId("save-status")).toContainText("✓ Saved automatically");
    await expect(page.getByTestId("save-status")).toContainText("Students can’t see this draft");
    await expect(page.getByTestId("assessment-status")).toHaveText("Draft");
    await expect(page.getByTestId("assessment-header").getByText("Chemistry", { exact: false })).toBeVisible();
    await expect(unitChosen(page)).toHaveText("Unit 2: Moles");
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    await expect(page.getByText(/^(Quiz|Test)$/)).toHaveCount(0);

    // Tabs with status lines; ?tab= keeps the open one.
    await expect(tab(page, /Questions/)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("tab-questions-status")).toContainText("No questions yet");
    await expect(page.getByTestId("tab-periods-status")).toContainText("Not assigned yet");
    await tab(page, /Questions/).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(page, /Settings/)).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/\?tab=settings$/);
    await page.keyboard.press("End");
    await expect(tab(page, /Periods & dates/)).toHaveAttribute("aria-selected", "true");
    // Nothing to assign yet: the blocker says what's missing and goes there.
    await expect(page.getByTestId("blockers")).toContainText("Add at least one question before you can assign it.");
    await expect(page.getByTestId("assign-button")).toBeDisabled();
    await page.getByTestId("blockers").getByRole("button", { name: "Go to Questions" }).click();
    await expect(tab(page, /Questions/)).toHaveAttribute("aria-selected", "true");

    // Reload: the name was saved.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: QUIZ })).toBeAttached();
    await expect(page.getByTestId("assessment-name")).toHaveValue(QUIZ);
    await noMasterWord(page);
  });

  test("Questions and Settings tabs: write, pick, random block, held question, points; time limit and results save as they change", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await page.getByRole("link", { name: QUIZ, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: QUIZ })).toBeVisible();

    // Only on this assessment.
    await writeQuestion(page, "Which unit is the mole?");
    await expect(items(page).first()).toContainText("One answer · Only on this assessment");
    await expect(items(page).first()).toContainText("Just added");
    await expect(totals(page)).toContainText("1 question · 1 point");

    // Pick two from a skill, with how the class does on them in practice.
    await page.getByTestId("add-question").click();
    await page.getByRole("button", { name: "Pick from a skill" }).click();
    await page.getByLabel("Skill", { exact: true }).selectOption({ label: "Mole conversions" });
    await expect(page.getByText(/Correct in practice/).first()).toBeVisible();
    const boxes = page.getByTestId("pick-questions").getByRole("checkbox");
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole("button", { name: "Add 2 questions" }).click();
    await expect(totals(page)).toContainText("3 questions · 3 points");
    await expect(items(page).last()).toContainText("Mole conversions");

    // A random block can't ask for more than the skill has.
    await page.getByTestId("add-question").click();
    await page.getByRole("button", { name: "Random from a skill" }).click();
    await page.getByLabel("Skill", { exact: true }).selectOption({ label: "Molar mass" });
    await page.getByLabel("How many").fill("11");
    await expect(page.getByTestId("random-questions").getByRole("alert")).toContainText("This skill has only 10 questions to draw from.");
    await page.getByLabel("How many").fill("3");
    await page.getByLabel("Points each").fill("2");
    await page.getByRole("button", { name: "Add random block" }).click();
    await expect(items(page).filter({ hasText: "3 random from Molar mass" })).toBeVisible();
    await expect(totals(page)).toContainText("6 questions · 9 points");

    // Saved to a real skill: held out of practice until the test closes.
    await writeQuestion(page, "How many grams in a mole of carbon?", "Molar mass");
    await expect(items(page).filter({ hasText: "How many grams in a mole of carbon?" })).toContainText(
      "Held out of practice until this assessment closes",
    );
    await expect(totals(page)).toContainText("7 questions · 10 points");

    // Points on the first question.
    const first = items(page).filter({ hasText: "Which unit is the mole?" });
    await first.getByRole("spinbutton").fill("3");
    await first.getByRole("spinbutton").press("Enter");
    await expect(totals(page)).toContainText("7 questions · 12 points");

    await expect(page.getByTestId("tab-questions-status")).toContainText("7 questions · 12 points");

    // Settings: saved as they change, no Save button.
    await tab(page, /Settings/).click();
    const settings = page.getByTestId("assessment-settings");
    await expect(settings.getByRole("button", { name: /^Save/ })).toHaveCount(0);
    await expect(page.getByTestId("defaults-bar")).toContainText("Started from your course defaults");
    await settings.getByLabel("Time limit").fill("45");
    await expect(page.getByTestId("tab-settings-status")).toContainText("45 min");
    await settings.getByTestId("show-scores").getByLabel("When you release them").check();
    await expect(settings.getByTestId("show-scores").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
    await expect(settings.getByTestId("not-default").first()).toBeVisible();
    await expect(page.getByTestId("defaults-bar")).toContainText("2 settings here are different from your defaults.");

    // Reload: everything was saved.
    await page.reload();
    await expect(page).toHaveURL(/\?tab=settings$/);
    await expect(totals(page)).toContainText("7 questions · 12 points");
    await expect(page.getByTestId("assessment-settings").getByLabel("Time limit")).toHaveValue("45");
    await expect(page.getByTestId("assessment-settings").getByTestId("show-scores").getByLabel("When you release them")).toBeChecked();
    await expect(page.getByTestId("assessment-status")).toHaveText("Draft");
    await noMasterWord(page);
    await shot(page, "test-builder");
  });

  test("Units tab: the quiz in its unit with an Assessment tag, and under Assessments in Materials; no hidden skill", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    const moles = unit(page, "Unit 2: Moles");
    const row = moles.locator("li").filter({ has: page.getByRole("link", { name: QUIZ, exact: true }) });
    await expect(row).toContainText("Assessment");
    await expect(row).toContainText("45 min");
    await expect(row).toContainText("Hidden from students");
    await expect(page.getByText("Only on this assessment")).toHaveCount(0);

    await page.goto(`${cls}/materials`);
    await page.getByRole("button", { name: "Assessments", exact: true }).click();
    await expect(material(page, QUIZ)).toBeVisible();
    await expect(material(page, "Moles practice")).toHaveCount(0);
    await page.getByRole("button", { name: "Skills", exact: true }).click();
    await expect(material(page, "Molar mass")).toBeVisible();
    await expect(page.getByText("Only on this assessment")).toHaveCount(0);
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

  test("Periods & dates without a school calendar: dates by hand, per-period Settings, Assign; then the rows: edit, release results, archive", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await page.getByRole("link", { name: QUIZ, exact: true }).click();
    // A draft opens on Questions; the header's Assign… goes to Periods & dates.
    await expect(tab(page, /Questions/)).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("header-assign").click();
    await expect(tab(page, /Periods & dates/)).toHaveAttribute("aria-selected", "true");
    const planner = page.getByTestId("assign-planner");
    // No school calendar yet: type the dates, with a link to set one up.
    await expect(planner.getByTestId("no-calendar")).toContainText("Type the dates and times below.");
    await expect(planner.getByTestId("no-calendar").getByRole("link", { name: "Set up your school calendar" })).toBeVisible();

    // Only Periods 2 and 3 (other specs may have added periods to this class).
    for (const box of await planner.getByTestId("assign-period").all()) {
      const label = (await box.evaluate((el) => el.closest("label")?.textContent ?? "")).trim();
      if (label === p2.label || label === p3.label) await box.check();
      else await box.uncheck();
    }
    // Same dates for every period (on by default): one row for both.
    await expect(planner.getByTestId("plan-row")).toHaveCount(1);
    await expect(page.getByTestId("assign-button")).toHaveText(`Open to ${p2.label} and ${p3.label.replace("Period ", "")} now`.replace("Period", "Periods"));
    // Due is optional: without one it stays open until Close now.
    await expect(page.getByTestId("assign-summary")).toHaveText("No due time: open until you close it, for all 2 periods.");
    await expect(page.getByTestId("assign-button")).toBeEnabled();
    // A grade lock needs a Due.
    await planner.getByLabel("Grade locks, All 2 periods", { exact: true }).fill(inThreeDays());
    await expect(page.getByTestId("assign-button")).toBeDisabled();
    await expect(page.getByTestId("assign-blocked")).toHaveText("Set a due time before the grade can lock.");
    await planner.getByRole("button", { name: "Clear Grade locks, All 2 periods" }).click();
    await planner.getByLabel("Due, All 2 periods", { exact: true }).fill(inThreeDays());
    // Then each period on its own row, starting from those dates; Period 2 later, with its own Settings (answers shown).
    await planner.getByTestId("same-dates").uncheck();
    await expect(planner.getByTestId("plan-row")).toHaveCount(2);
    await expect(planner.getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue(inThreeDays());
    await planner.getByLabel(`Due, ${p2.label}`, { exact: true }).fill(inThreeDays(16));
    await expect(planner.getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue(inThreeDays());
    const p2Plan = planner.getByTestId("plan-row").filter({ hasText: p2.label });
    await p2Plan.getByTestId("period-settings-button").click();
    const popover = page.getByRole("group", { name: `Settings for ${p2.label}` });
    // The item's settings: the periodic table and results when released.
    await expect(popover.getByLabel("Periodic table")).toBeChecked();
    await expect(popover.getByLabel("When you release them")).toBeChecked();
    await popover.getByLabel("Also show which answers were right").check();
    await popover.getByRole("button", { name: "Done" }).click();
    await expect(p2Plan.getByTestId("custom-settings")).toBeVisible();
    await expect(page.getByTestId("assign-summary")).toHaveText(/^Due on \w{3}, \w{3} \d{1,2} for all 2 periods\.$/);
    await page.getByTestId("assign-button").click();
    await acceptConfirm(page, /now\? Students can start right away\.$/);

    const rows = page.getByTestId("test-period-row");
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId("assessment-status")).toHaveText("Assigned · 2 periods");
    // It's open now: changes wait for Save changes (spec 81), so nothing says it saves by itself.
    await expect(page.getByTestId("assessment-header")).not.toContainText("Saved automatically");
    await expect(page.getByTestId("tab-periods-status")).toContainText("Assigned · 2 periods");
    const row2 = rows.filter({ hasText: p2.label });
    const row3 = rows.filter({ hasText: p3.label });
    await expect(row2.getByTestId("test-period-counts")).toContainText("not started · 0 in progress · 0 submitted");
    await expect(row2.getByTestId("row-results")).toHaveText("Results: when you release them · answers shown · sheets: Periodic table");
    await expect(row3.getByTestId("row-results")).toHaveText("Results: when you release them · answers not shown · sheets: Periodic table");
    await expect(row2.getByLabel(`Due, ${p2.label}`, { exact: true })).toHaveValue(inThreeDays(16));

    // A row's dates wait for a click: +1 day. It has opened, so Due can only move later.
    await row3.getByTestId("plus-one-day").click();
    await expect(row3.getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue(inFourDays());
    await expect(row3.getByTestId("dates-waiting")).toContainText("It’s open, so you can’t set an earlier date once you do this.");
    await row3.getByTestId("confirm-dates").click();
    await expect(row3.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
    await expect(row3.getByTestId("dates-waiting")).toHaveCount(0);
    await row3.getByLabel(`Due, ${p3.label}`, { exact: true }).fill(inThreeDays());
    await row3.getByTestId("confirm-dates").click();
    await expect(row3).toContainText("Not saved: The assessment has opened, so Due and Grade locks can only move later.");
    await page.reload();
    await expect(rows.filter({ hasText: p3.label }).getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue(inFourDays());

    // Release results (manual), then it's marked released.
    await row3.getByRole("button", { name: "Release results" }).click();
    await acceptConfirm(page, `Release results in ${p3.label}? Students who have submitted see their scores now.`);
    await expect(row3).toContainText("(released)");

    // Archive in Period 3, then bring it back.
    await row3.getByRole("button", { name: "Archive" }).click();
    await acceptConfirm(page, /^Archive this assessment in /);
    await expect(row3).toContainText("Archived");
    await row3.getByRole("button", { name: "Unarchive" }).click();
    await expect(row3.getByRole("button", { name: "Archive" })).toBeVisible();

    // Assigned: Remove gives way to More ▾ (Duplicate, Archive); the page now opens on Periods & results.
    await expect(page.getByRole("button", { name: "Remove from class" })).toHaveCount(0);
    await page.goto(page.url().replace(/\?.*$/, ""));
    await expect(tab(page, /Periods & results/)).toHaveAttribute("aria-selected", "true");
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
    await row.getByRole("button", { name: "Release to practice" }).click();
    await acceptConfirm(page, `Students may see this question in practice before they take ${QUIZ}. Release it?`);
    await expect(page.getByTestId("held-note")).toHaveCount(0);
    await expect(page.getByTestId("skill-active")).toHaveText("11 active");
  });

  test("a draft that was never assigned can be removed; + New → Assessment makes one in no unit when that is chosen", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await page.getByText("+ New", { exact: true }).click();
    await page.getByTestId("goes-in").selectOption({ label: "No unit" });
    await page.getByRole("menuitem", { name: /^Assessment/ }).click();
    await expect(page).toHaveURL(/\/tests\/[0-9a-f-]{36}$/);
    await expect(unitChosen(page)).toHaveText("No unit");
    await page.getByTestId("assessment-name").fill("Throwaway quiz");
    await page.getByTestId("assessment-name").press("Tab");
    await expect(page.getByTestId("saved-check").first()).toHaveAttribute("data-visible", "true");
    await page.reload();
    await expect(page.getByTestId("assessment-name")).toHaveValue("Throwaway quiz");
    await page.getByRole("button", { name: "Remove from class" }).click();
    await acceptConfirm(page, /^Remove Throwaway quiz from this class\?/);
    await expect(page).toHaveURL(new RegExp(`${cls}/units$`));
    await expect(page.getByRole("link", { name: "Throwaway quiz", exact: true })).toHaveCount(0);
  });
});
