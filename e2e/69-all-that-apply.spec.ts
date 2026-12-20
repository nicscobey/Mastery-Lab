import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { closeChoicesQuiz, seedChoicesClass, type ChoicesClass } from "./choices-seed";
import { seed } from "./seed-data";

// K2, All that apply (docs/canvas-import-phase-2-design.md step 1;
// docs/review/all-that-apply.md): the teacher writes one (the One answer |
// All that apply | Number switch, tick boxes) and sees its tag and right
// answers in the list; a student practices: "Select all that apply.", Check
// answer once a box is ticked, "Not quite. You found 2 of the 3…" and the
// right letters, then right; on a quiz, ticked boxes save, part points, and
// the teacher's paper and the student's review show what was ticked.
// Chromium (practice and quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: ChoicesClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedChoicesClass("k69");
});

async function signIn(page: Page, email: string) {
  // Signed out first: test 3 changes who is signed in.
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. the teacher writes an All that apply question; the list tags it and marks every right answer", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  const skill = `/classes/${c.courseId}/skills/${c.otherSkillId}`;
  await page.goto(`${skill}/questions/new`);
  await closeTour(page);
  await expect(page.getByTestId("answer-type").getByRole("radio")).toHaveText(["One answer", "All that apply", "Number", "Fill in the blanks"]);
  await page.getByLabel("Question", { exact: true }).fill("Which of these are noble gases?");
  for (const [letter, text] of [["A", "Neon"], ["B", "Oxygen"], ["C", "Argon"], ["D", "Nitrogen"]]) {
    await page.getByLabel(`Choice ${letter}`, { exact: true }).fill(text);
  }
  // A starts marked right; switching keeps it as the first ticked box.
  await page.getByTestId("answer-type-choices").click();
  await expect(page.getByTestId("answer-type-choices")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("right-A")).toBeChecked();
  await page.getByTestId("right-A").uncheck();
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Tick" })).toHaveText("Tick at least one right answer.");
  await page.getByTestId("right-A").check();
  await page.getByTestId("right-C").check();
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(new RegExp(`${skill}#q-[0-9a-f-]{36}$`));

  const row = page.locator("li", { hasText: "Which of these are noble gases?" }).first();
  await expect(row.getByTestId("all-that-apply-tag")).toHaveText("All that apply");
  await row.locator("summary").click();
  await expect(row.getByText("Correct", { exact: true })).toHaveCount(2);

  // Editing opens with both boxes ticked.
  await row.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  // The new-question page stays mounted but hidden: look at what's on screen.
  const shown = (id: string) => page.getByTestId(id).filter({ visible: true });
  await expect(shown("answer-type-choices")).toHaveAttribute("aria-checked", "true");
  await expect(shown("right-A")).toBeChecked();
  await expect(shown("right-B")).not.toBeChecked();
  await expect(shown("right-C")).toBeChecked();
});

async function openPractice(page: Page) {
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${c.assignmentId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();
  await expect(page.getByTestId("prompt")).toBeVisible();
}

const tick = (page: Page, text: string) => page.locator("label", { hasText: text }).getByRole("checkbox").check({ force: true });

test("2. practice: Select all that apply, Check answer once a box is ticked, how far off, then right", async ({ page }) => {
  await openPractice(page);
  await expect(page.getByTestId("select-all")).toHaveText("Select all that apply.");
  const check = page.getByTestId("check-answer");
  await expect(check).toBeDisabled();
  await tick(page, "Iron");
  await expect(check).toBeEnabled();
  await tick(page, "Copper");
  await tick(page, "Neon");
  await check.click();
  await expect(page.getByTestId("answer-result")).toHaveText("Not quite. You found 2 of the 3 right answers, and ticked 1 that isn't right.");
  await expect(page.getByTestId("right-answers")).toHaveText("The answers: A, C and E");
  await page.getByRole("button", { name: "Next card" }).click();

  await expect(check).toBeDisabled();
  for (const metal of ["Iron", "Copper", "Tin"]) await tick(page, metal);
  await check.click();
  await expect(page.getByTestId("answer-result")).toHaveText("Correct!");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("3. a quiz: ticked boxes save; part points; the teacher's paper and the student's review show the ticks", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await main.getByTestId("enter-fullscreen").click();
  const q = main.getByTestId("test-question").filter({ hasText: "Which of these conduct electricity?" });
  await expect(q.getByTestId("select-all")).toHaveText("Select all that apply.");
  await expect(q.getByRole("radio")).toHaveCount(0);
  await q.locator("label", { hasText: "Iron" }).getByRole("checkbox").check();
  await q.locator("label", { hasText: "Copper" }).getByRole("checkbox").check();
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 1 answered");
  // Kept after a reload.
  await page.reload();
  await main.getByTestId("enter-fullscreen").click();
  await expect(q.locator("label", { hasText: "Iron" }).getByRole("checkbox")).toBeChecked();
  await expect(q.locator("label", { hasText: "Copper" }).getByRole("checkbox")).toBeChecked();
  await expect(q.locator("label", { hasText: "Tin" }).getByRole("checkbox")).not.toBeChecked();
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
  // 2 of the 3 right, none wrong: 2 of 3 points.
  await expect(main.getByTestId("test-score")).toContainText("2 / 3 points");

  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await closeTour(page);
  await page.getByTestId("test-result-row").getByRole("link", { name: "View paper" }).click();
  await expect(page.getByTestId("paper-part-points")).toHaveText("Partly right: 2 of 3 points");
  const answers = page.getByTestId("paper-answers");
  await expect(answers.getByText("Correct answer · ticked")).toHaveCount(2);
  await expect(answers.getByText("Correct answer", { exact: true })).toHaveCount(1);

  // Once the quiz has closed, the student's review shows the ticks and the right letters.
  await closeChoicesQuiz(c.periodQuizId);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const review = page.getByRole("main").getByTestId("test-answers");
  await expect(review.getByTestId("part-points")).toHaveText("Partly right: 2 of 3 points");
  await expect(review).toContainText("The answers: A, C and E");
});
