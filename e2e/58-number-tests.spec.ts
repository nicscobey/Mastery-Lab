import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { closeNumberQuiz, seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Number answers, N2 (docs/number-and-picture-questions-design.md, Part 1;
// docs/review/number-answers-2.md): the teacher writes a number question in
// the test builder; a student sits a quiz with one (the boxes, "You
// entered", Saved, the count of answered), submits and gets the score; the
// teacher's paper shows what was typed and the part that was off, the
// results group the most common wrong answer by value, the print key shows
// the answer; once the quiz has closed, the student's review shows their
// answer, the hint and the right answer. Chromium (quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("n58", { quiz: true });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const fullscreenId = (page: Page) => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null);

test("1. the test builder writes a number question", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}`);
  await closeTour(page);
  const form = page.getByTestId("write-question");
  await page.getByRole("tab", { name: "Write new" }).click();
  await form.getByLabel("Question", { exact: true }).fill("What volume holds 1.00 mol at 0.250 M?");
  await form.getByTestId("answer-type-number").click();
  await expect(form.getByTestId("answer-type-number")).toHaveAttribute("aria-checked", "true");
  await form.getByTestId("number-right").fill("4.00");
  await expect(form.getByTestId("number-window")).toContainText("accepts 3.96 to 4.04");
  await form.getByTestId("number-unit-on").selectOption("on");
  await form.getByTestId("number-unit").fill("L");
  await form.getByRole("button", { name: "Save and add to test" }).click();
  await expect(page.getByTestId("test-item").filter({ hasText: "What volume holds 1.00 mol" })).toBeVisible();
});

test("2. the student sits it: the boxes, You entered, Saved; unreadable counts as unanswered; the score", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await main.getByTestId("enter-fullscreen").click();
  await expect.poll(() => fullscreenId(page)).toBe("test-area");

  const number = main.getByTestId("test-question").filter({ hasText: "What is the molarity?" });
  const choice = main.getByTestId("test-question").filter({ hasText: "Which unit" });
  await expect(number.getByRole("radio")).toHaveCount(0);
  await expect(number.getByTestId("number-answer-unit")).toBeVisible();

  // What can't be read isn't an answer.
  await number.getByTestId("number-answer-value").fill("0,25");
  await expect(number.getByTestId("number-answer-read")).toContainText("can't read that as a number");
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 0 of 2 answered");

  // Right number, too few sig figs (graded wrong), with the unit.
  await number.getByTestId("number-answer-value").fill("0.25");
  await number.getByTestId("number-answer-unit").fill("M");
  await expect(number.getByTestId("number-answer-read")).toHaveText("You entered: 0.25 M");
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 2 answered");

  // A reload keeps it.
  await page.reload();
  await main.getByTestId("enter-fullscreen").click();
  await expect.poll(() => fullscreenId(page)).toBe("test-area");
  await expect(number.getByTestId("number-answer-value")).toHaveValue("0.25");
  await expect(number.getByTestId("number-answer-unit")).toHaveValue("M");

  await choice.locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 2 of 2 answered");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
  // 1 of 3 points: the choice was right, the number's sig figs were off.
  await expect(main.getByTestId("test-score")).toContainText("1 / 3 points");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("3. the teacher's paper, results and print key show the number answer", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await closeTour(page);
  const stat = page.getByTestId("test-item-stat").filter({ hasText: "What is the molarity?" });
  await expect(stat).toContainText("Most common wrong answer: 0.25 (1)");

  await page.getByTestId("test-result-row").getByRole("link", { name: "View paper" }).click();
  const answer = page.getByTestId("paper-number-answer");
  await expect(answer).toContainText("Their answer: 0.25 M · the number is right; the significant figures are off");
  await expect(answer).toContainText("Answer: 0.250 (accepts 0.2475 to 0.2525) · 3 significant figures · units: M or mol/L");
});

test("4. once the quiz has closed, the review shows the answer, the hint and the right answer", async ({ page }) => {
  await closeNumberQuiz(c.periodQuizId!);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const review = page.getByRole("main").getByTestId("test-answer-number");
  await expect(review).toContainText("Your answer: 0.25 M");
  await expect(review).toContainText("Your number is right. Check your significant figures.");
  await expect(review).toContainText("The answer: 0.250 M");
  await expect(page.locator("body")).not.toContainText("mol/L or");
});
