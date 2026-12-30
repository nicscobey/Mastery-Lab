import { expect, test, type Page } from "@playwright/test";
import { closeTour, writeNew } from "./helpers";
import { seedNumberClass, submitQuiz, typedOnlyQuiz, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Typed answers and paper answers (docs/review/question-types.md, part 5):
// the teacher writes one, a student types and ticks "I did this one", the
// score waits, the teacher grades by question or by student, and then the
// score shows everywhere. Chromium (quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("w82", { quiz: true, graded: true });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

// "✓ Saved" is on a card all along, see-through until its save is done: a test waits for its data-visible, or
// opening the page again stops the save.
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

test("1. the teacher writes a typed answer question, and one on paper", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}?tab=questions`);
  await closeTour(page);
  await writeNew(page, "written");
  const form = page.getByTestId("write-question");
  await form.getByLabel("Question", { exact: true }).fill("Why do metals conduct?");
  await form.getByLabel("At least").fill("40");
  await form.getByLabel("At most").fill("20");
  await form.getByLabel("Points").fill("4");
  const add = form.getByRole("button", { name: /^Add to (quiz|test)$/ });
  await add.click();
  await expect(form.getByRole("alert")).toContainText("can't be more than");
  await form.getByLabel("At most").fill("120");
  await form.getByLabel(/looking for/).fill("Electrons move freely.");
  await add.click();
  await expect(page.getByTestId("test-item").filter({ hasText: "Why do metals conduct?" })).toBeVisible();

  await writeNew(page, "paper");
  await form.getByLabel("Question", { exact: true }).fill("Draw a metal lattice.");
  await add.click();
  await expect(page.getByTestId("test-item").filter({ hasText: "Draw a metal lattice." })).toBeVisible();

  // What was set is there again.
  await page.getByTestId("test-item").filter({ hasText: "Why do metals conduct?" }).getByRole("link", { name: /^Edit/ }).click();
  const fields = seen(page, "written-fields");
  await expect(fields.getByLabel("At least")).toHaveValue("40");
  await expect(fields.getByLabel("At most")).toHaveValue("120");
  await expect(fields.getByLabel(/looking for/)).toHaveValue("Electrons move freely.");
});

test("2. practice can't use questions the teacher grades", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/practice/${c.reviewId}?tab=skills`);
  await closeTour(page);
  await page.getByTestId("chosen-skill").filter({ visible: true }).first().getByRole("button", { name: /^Add question to/ }).click();
  await expect(page.getByTestId("answer-type-written")).toBeDisabled();
  await expect(page.getByTestId("answer-type-paper")).toBeDisabled();
});

test("3. the student types an answer, ticks the paper one, and waits for the score", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const main = page.getByRole("main");
  await expect(main).toContainText("You'll see a score so far right after you submit, and your final score when your teacher has graded the rest.");
  await main.getByTestId("start-test").click();
  const typed = main.getByTestId("test-question").filter({ hasText: "Explain why molarity" });
  await expect(typed).not.toContainText("The volume changes");
  const box = typed.getByRole("textbox");
  await box.click();
  await page.keyboard.type("It expands.");
  await expect(typed.getByTestId("word-count")).toContainText("2 words. Write at least 5.");
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 4 answered");
  await main.getByTestId("test-question").filter({ hasText: "Draw the particles" }).getByLabel("I did this one").check();
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 2 of 4 answered");

  // A reload keeps both.
  await page.reload();
  await main.getByTestId("enter-fullscreen").click();
  await expect(typed.getByRole("textbox")).toHaveText("It expands.");
  await expect(main.getByLabel("I did this one")).toBeChecked();
  await main.getByTestId("test-question").filter({ hasText: "Which unit" }).locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 3 of 4 answered");

  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(main).toContainText("is short: 2 of at least 5 words");
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
  // Their points on the two questions scored right away, and never a percent.
  const soFar = main.getByTestId("score-so-far");
  await expect(soFar.getByRole("heading")).toHaveText("Your score so far");
  await expect(soFar.getByTestId("so-far-points")).toHaveText("1 of 3 points");
  await expect(soFar).toContainText(/2 questions still being graded \(\d and \d\): 7 points/);
  await expect(soFar).toContainText("This isn’t your final score. Ms. Ruiz is grading the rest, and the quiz counts in your class grade after that.");
  await expect(main.getByTestId("test-score")).toHaveCount(0);
  await expect(main).not.toContainText("%");
  await page.screenshot({ path: "test-results/so-far-done.png", fullPage: true });
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("4. the teacher finds it to grade, by question and by student, and the score follows", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await closeTour(page);
  await page.getByTestId("needs-grading").getByRole("link", { name: /^Grade Molarity quiz/ }).click();
  await expect(page).toHaveURL(new RegExp(`/tests/${c.quizId}/periods/${c.periodId}/grade`));
  await expect(page.getByTestId("left-to-grade")).toHaveText("2 answers left to grade");
  const card = page.getByTestId("grading-card");
  await expect(card).toHaveCount(1);
  await expect(page.getByTestId("looking-for")).toContainText("The volume changes; the moles don't.");
  await expect(card.getByTestId("given-answer")).toContainText("It expands.");
  await page.screenshot({ path: "test-results/grade-by-question.png", fullPage: true });

  // Before both are graded, Grades and the results say so.
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await expect(seen(page, "result-to-grade")).toHaveText("2 answers to grade, 7 points");
  await expect(seen(page, "result-so-far")).toHaveText("1 of 3 so far");
  await page.goto(`/classes/${c.courseId}/grades`);
  await expect(page.getByRole("main").getByText("To grade", { exact: true }).filter({ visible: true }).first()).toBeVisible();

  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await seen(page, "grade-answers-link").click();
  await card.getByRole("button", { name: /^3 of 4 points/ }).click();
  await card.getByRole("button", { name: "Add a comment" }).click();
  await card.getByTestId("answer-comment").fill("Say what stays the same.");
  await card.getByTestId("answer-comment").blur();
  await expect(card.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("left-to-grade")).toHaveText("1 answer left to grade");

  await page.getByRole("button", { name: "One student at a time" }).click();
  await expect(card).toHaveCount(2);
  const paper = card.filter({ hasText: "Draw the particles" });
  await paper.getByRole("button", { name: /^2 of 3 points/ }).click();
  await expect(page.getByTestId("left-to-grade")).toHaveText("All graded");
  await expect(paper.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await page.screenshot({ path: "test-results/grade-by-student.png", fullPage: true });

  // 1 + 0 + 3 + 2 of 10.
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await expect(seen(page, "result-score")).toContainText("6 / 10");
  await seen(page, "test-result-row").getByRole("link", { name: "View paper" }).click();
  await expect(seen(page, "paper-graded")).toHaveCount(2);
  // In the student's own (shuffled) order.
  expect((await seen(page, "paper-graded").allTextContents()).sort()).toEqual(["2 of 3", "3 of 4"]);
  await expect(page.getByRole("main").filter({ visible: true })).toContainText("Say what stays the same.");
  await page.screenshot({ path: "test-results/paper-graded.png", fullPage: true });
  await page.goto("/");
  await expect(page.getByTestId("needs-grading")).toContainText("Nothing to grade right now.");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("5. the student sees the final score, in its two parts", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await expect(page.getByTestId("new-result")).toContainText("Ms. Ruiz finished grading and left you a note. Your final score is ready.");
  await page.goto(`/tests/${c.periodQuizId}`);
  await expect(page.getByTestId("test-score")).toContainText("6 / 10 points");
  await expect(page.getByTestId("test-score-title")).toHaveText("Your final score");
  await expect(page.getByTestId("score-parts")).toHaveText("1 of 3 on the questions scored right away, and 5 of 7 on the 2 Ms. Ruiz graded.");
  await expect(page.getByTestId("score-so-far")).toHaveCount(0);
});

test("6. a comment in a second tab keeps the points given in the first; the same points in both: it asks", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  const url = `/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}/grade`;
  const second = await page.context().newPage();
  const card = (p: Page) => seen(p, "grading-card").filter({ hasText: "Draw the particles" });
  for (const p of [page, second]) {
    await p.goto(url);
    await closeTour(p);
    await p.getByRole("button", { name: "One student at a time" }).click();
    await expect(card(p)).toBeVisible();
  }
  await card(page).getByRole("button", { name: /^3 of 3 points/ }).click();
  await expect(card(page).getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await card(second).getByRole("button", { name: "Add a comment" }).click();
  await card(second).getByTestId("answer-comment").fill("Nice drawing.");
  await card(second).getByTestId("answer-comment").blur();
  await expect(card(second).getByRole("button", { name: /^3 of 3 points/ })).toHaveAttribute("aria-pressed", "true");
  await expect(card(second).getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(second.getByTestId("confirm")).toHaveCount(0);

  await card(second).getByRole("button", { name: /^1 of 3 points/ }).click();
  await expect(card(second).getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await card(page).getByRole("button", { name: /^2 of 3 points/ }).click();
  const ask = page.getByTestId("confirm");
  await expect(ask).toContainText("Save over the newer score for");
  await ask.getByRole("button", { name: "Keep the newer one" }).click();
  await expect(card(page).getByRole("button", { name: /^1 of 3 points/ })).toHaveAttribute("aria-pressed", "true");
  await expect(card(page).getByTestId("answer-comment")).toHaveValue("Nice drawing.");
  await page.reload();
  await page.getByRole("button", { name: "One student at a time" }).click();
  await expect(card(page).getByRole("button", { name: /^1 of 3 points/ })).toHaveAttribute("aria-pressed", "true");
  await expect(card(page).getByTestId("answer-comment")).toHaveValue("Nice drawing.");
});

test("7. points given again after an answer got lost: the newest count, with no question", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  const card = seen(page, "grading-card").filter({ hasText: "Draw the particles" });
  const open = async () => {
    await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}/grade`);
    await closeTour(page);
    await page.getByRole("button", { name: "One student at a time" }).click();
    await expect(card).toBeVisible();
  };
  await open();
  let lost = false;
  await page.route("**/*", async (route) => {
    if (lost || route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.fallback();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await card.getByRole("button", { name: /^3 of 3 points/ }).click();
  await expect(card).toContainText("Couldn't save. Check your connection");
  await card.getByRole("button", { name: /^2 of 3 points/ }).click();
  await expect(card.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("confirm")).toHaveCount(0);
  await open();
  await expect(card.getByRole("button", { name: /^2 of 3 points/ })).toHaveAttribute("aria-pressed", "true");
});

test("8. only typed questions: the results say why By question and By skill have no numbers", async ({ page }) => {
  const quiz = await typedOnlyQuiz(c);
  await signIn(page, c.teacherEmail);
  await closeTour(page);
  const results = `/classes/${c.courseId}/tests/${quiz.id}/periods/${c.periodId}`;
  const nobody = page.getByText("Nobody has submitted yet.");
  const why = page.getByText("There are no numbers here, because a teacher grades every question on this quiz. Each student’s points are on their paper.");
  await page.goto(results);
  await expect(nobody).toHaveCount(2);
  await expect(why).toHaveCount(0);
  await submitQuiz(c, quiz.given);
  await page.goto(results);
  await expect(why).toHaveCount(2);
  await expect(nobody).toHaveCount(0);
});
