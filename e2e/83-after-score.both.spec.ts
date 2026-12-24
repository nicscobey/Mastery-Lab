import { expect, test, type Page } from "@playwright/test";
import { seedAfterScore, type AfterScore } from "./after-score-seed";
import { closeTour, saveChanges, settled } from "./helpers";
import { seed } from "./seed-data";

// After a score (docs/after-score-design.md): the skills that cost points on
// the result page, "Practice what you missed" with new questions until each
// skill is finished, points back, and the teacher's settings and results.
test.describe.configure({ mode: "serial" });

let c: AfterScore;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedAfterScore(`a83-${browserName}`);
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
async function fits(page: Page) {
  for (const [width, height] of [[375, 800], [812, 375]]) {
    await page.setViewportSize({ width, height });
    await settled(page);
    await noSideways(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}
/** The student looks at another tab, or comes back to this one. */
const lookAway = (page: Page, away: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, away);
const prompt = (page: Page) => page.getByTestId("prompt");
/** Answers the question on screen. */
async function answer(page: Page, right: boolean) {
  await expect(prompt(page)).toBeVisible();
  await page.getByTestId("question-card").locator("label.answer").filter({ hasText: right ? /Right$/ : /Wrong 1$/ }).click();
  await page.getByTestId("check-answer").click();
  await expect(page.getByTestId("answer-result")).toHaveText(right ? "Correct!" : /^Not quite\./);
}

test("1. the result: the skills that cost points, most first, and only the questions that did", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/tests/${c.assignmentId}`);
  await expect(page.getByTestId("test-score")).toHaveText("4 / 10 points · 40%");
  const rows = page.getByTestId("missed-skill-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Gas laws");
  await expect(rows.nth(0)).toContainText("−4 points");
  await expect(rows.nth(1)).toContainText("Counting many moles");
  await expect(rows.nth(1)).toContainText("2 of 4 points");
  await expect(page.getByTestId("clean-skills")).toHaveText("No points lost: Naming acids");
  // The teacher hasn't turned the practice on.
  await expect(page.getByTestId("practice-missed-link")).toHaveCount(0);
  await expect(page.getByTestId("answers-heading")).toHaveText("Questions that cost you points (2)");
  await expect(page.getByTestId("test-answers").locator("> li")).toHaveCount(2);
  await page.getByTestId("show-all-answers").click();
  await expect(page.getByTestId("test-answers").locator("> li")).toHaveCount(4);
  await fits(page);
  // Its address opens nothing either.
  await page.goto(`/tests/${c.assignmentId}/practice`);
  await expect(page).toHaveURL(new RegExp(`/tests/${c.assignmentId}$`));
});

test("2. the teacher turns it on from the results, and lets it earn points back in Settings", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  const panel = page.getByTestId("practice-missed-results");
  await expect(panel).toContainText("Practice what you missed is off");
  await expect(panel).toContainText("1 of 1 student lost points");
  await expect(page.getByTestId("test-skill").filter({ hasText: "Gas laws" })).toContainText("1 student");
  await panel.getByRole("button", { name: "Turn it on" }).click();
  await expect(panel).toContainText("Practice what you missed is on");
  await expect(panel).toContainText("0 of the 1 student who lost points have practiced.");
  await expect(page.getByTestId("skill-practiced-by").first()).toHaveText("0 of 1");
  await fits(page);

  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}?tab=settings`);
  await expect(page.getByTestId("practice-missed")).toBeChecked();
  const back = page.getByTestId("points-back");
  await expect(back.getByRole("radio", { name: /^No/ })).toBeChecked();
  await back.getByRole("radio", { name: /^Yes/ }).check();
  await expect(back.getByTestId("points-back-share")).toHaveValue("50");
  await expect(back.getByTestId("points-back-days")).toHaveValue("7");
  await expect(back).toContainText("A student who lost 5 points on a skill gets 2.5 back");
  await saveChanges(page);
  await page.reload();
  await expect(back.getByRole("radio", { name: /^Yes/ })).toBeChecked();
  await fits(page);
});

/** The opened quiz score on a Grades page. */
async function openScore(page: Page) {
  await settled(page);
  await page.getByTestId("grade-item").filter({ hasText: "Unit 3 quiz" }).getByRole("button", { expanded: false }).click();
  const box = page.getByTestId("score-missed");
  await expect(box.getByRole("heading", { name: "Skills that cost points" })).toBeVisible();
  return box;
}

test("3a. Grades: what to do next, and the skills in the opened score, for the student", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/classes/${c.courseId}/grades`);
  const step = page.getByTestId("next-step").filter({ hasText: "Practice what you missed on Unit 3 quiz" });
  await expect(step).toContainText("Earn back up to 3 points on 2 skills.");
  await expect(step).toContainText("Points back until");
  await expect(step).toContainText(/^\+\d/);
  const box = await openScore(page);
  await expect(box.getByRole("listitem")).toHaveText(["Gas laws−4 points", "Counting many moles−2 points"]);
  await expect(box).toContainText(/Earns back up to 3 points until/);
  await fits(page);
  await expect(box.getByRole("link", { name: "Practice what you missed" })).toHaveAttribute("href", `/tests/${c.assignmentId}/practice`);
  await step.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/tests/${c.assignmentId}/practice$`));
});

test("3b. Grades: the observer reads the same, with nothing to open", async ({ page }) => {
  await signIn(page, c.parent.email);
  await page.goto(`/family/${c.student.id}/classes/${c.courseId}/grades`);
  await expect(page.getByTestId("next-step").filter({ hasText: "Practice what Kim missed on Unit 3 quiz" })).toContainText("Earn back up to 3 points on 2 skills.");
  const box = await openScore(page);
  await expect(box.getByRole("listitem")).toHaveCount(2);
  await expect(box).toContainText("Practiced 0 of 2 skills so far. Earns back up to 3 points until");
  await expect(page.getByTestId("next-step").getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("all-scores").getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("all-scores")).not.toContainText(/\byou\b|\byour\b/i);
  await fits(page);
  // The quiz itself isn't theirs to open.
  await page.goto(`/tests/${c.assignmentId}/practice`);
  await expect(page.getByTestId("question-card")).toHaveCount(0);
});

test("3. the student practices: new questions, skills in turn, a swap for looking away, and points back", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.student.email);
  await page.goto(`/tests/${c.assignmentId}`);
  await settled(page);
  await expect(page.getByTestId("missed-worth")).toContainText("up to 3 points in all");
  await page.getByTestId("practice-missed-link").click();
  await expect(page).toHaveURL(/\/practice$/);
  await expect(page.getByTestId("missed-bar-note")).toContainText("Earn back up to 3 points");
  await expect(page.getByTestId("missed-skill")).toHaveText("Gas laws");
  await expect(prompt(page)).toContainText("Gases practice");
  await expect(page.getByTestId("missed-goal")).toHaveText("4 more right");
  await fits(page);

  // Looking away swaps the question.
  const before = (await prompt(page).textContent())!;
  await lookAway(page, true);
  await expect(prompt(page)).toHaveCount(0);
  await lookAway(page, false);
  await expect(page.getByTestId("swapped-notice")).toBeVisible();
  await expect(prompt(page)).not.toHaveText(before);

  // Wrong: the right answer and why, and the skill waits its turn.
  await answer(page, false);
  await expect(page.getByTestId("missed-goal")).toHaveText("0 of 1 right · 4 more right");
  await expect(page.getByTestId("question-card")).toContainText("Because it is.");
  await page.getByTestId("next-missed").click();
  await expect(page.getByTestId("missed-skill")).toHaveText("Counting many moles");
  // Four right on each finish both.
  for (let i = 0; i < 8; i += 1) {
    await answer(page, true);
    if (i === 6) await expect(page.getByTestId("missed-finished")).toHaveText("You finished this skill, and earned back 1 point.");
    if (i === 7) await expect(page.getByTestId("missed-finished")).toHaveText("You finished this skill, and earned back 2 points.");
    await page.getByTestId("next-missed").click();
  }
  await expect(page.getByTestId("missed-done")).toContainText("You practiced both skills");
  await expect(page.getByTestId("missed-done")).toContainText("You earned back 3 points.");
  await fits(page);
  await page.getByRole("link", { name: "Back to Unit 3 quiz" }).click();

  await expect(page.getByTestId("test-score")).toHaveText("7 / 10 points · 70%");
  await expect(page.getByTestId("points-back-line")).toHaveText("4 on the quiz, and 3 earned back");
  await expect(page.getByTestId("missed-call")).toContainText("You practiced both skills");
  await expect(page.getByTestId("skill-practiced")).toHaveCount(2);
  await expect(page.getByTestId("skill-practiced").first()).toContainText("+2 earned back");
  // Practicing again goes on from there, and earns nothing more.
  await page.getByTestId("practice-missed-link").click();
  await expect(prompt(page)).toBeVisible();
  await expect(page.getByTestId("missed-bar-note")).toContainText("Your points back are saved");
  await page.getByTestId("end-missed").click();
  await expect(page.getByTestId("test-score")).toHaveText("7 / 10 points · 70%");
});

test("4. the teacher sees who practiced and what was earned back; changing it warns", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await expect(page.getByTestId("practice-missed-results")).toContainText("1 of the 1 student who lost points has practiced.");
  await expect(page.getByTestId("skill-practiced-by").filter({ hasText: "finished" })).toHaveCount(2);
  const row = page.getByTestId("test-result-row");
  await expect(row.getByTestId("result-score")).toContainText("7 / 10");
  await expect(row.getByTestId("earned-back")).toHaveText("3 earned back by practicing");
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}?tab=settings`);
  const back = page.getByTestId("points-back");
  await expect(back.getByTestId("points-back-warning")).toHaveCount(0);
  await back.getByTestId("points-back-share").selectOption("100");
  await expect(back.getByTestId("points-back-warning")).toHaveText("1 student has already earned points back. Changing this changes that grade.");
  await saveChanges(page);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await expect(row.getByTestId("earned-back")).toHaveText("6 earned back by practicing");
});

test("4b. Grades: once the skills are finished, there's nothing left to do, and the score says so", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/classes/${c.courseId}/grades`);
  const box = await openScore(page);
  await expect(box).toContainText("+4 earned back");
  await expect(box).toContainText("You practiced both skills.");
  await expect(box.getByRole("link", { name: "Practice again" })).toBeVisible();
  await expect(page.getByTestId("next-step").filter({ hasText: "Unit 3 quiz" })).toHaveCount(0);
});

test("5. the course default is for new quizzes and tests", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/settings`);
  await closeTour(page);
  const defaults = page.getByTestId("course-defaults");
  await defaults.getByRole("tab", { name: /^(Assessments|Quizzes)/ }).click();
  await defaults.getByLabel("Practice what you missed").check();
  const back = defaults.getByTestId("points-back");
  await back.getByRole("radio", { name: /^Yes/ }).check();
  await back.getByTestId("points-back-days").selectOption("14");
  await expect(back.getByTestId("saved-check").last()).toHaveAttribute("data-visible", "true");
  await page.reload();
  await defaults.getByRole("tab", { name: /^(Assessments|Quizzes)/ }).click();
  await expect(defaults.getByLabel("Practice what you missed")).toBeChecked();
  await expect(back.getByTestId("points-back-days")).toHaveValue("14");
  await fits(page);
});
