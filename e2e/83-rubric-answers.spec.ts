import { expect, test, type Page } from "@playwright/test";
import { closeTour, writeNew } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Rubrics on typed answers (docs/rubrics-design.md): added while writing the
// question, seen under it by the student, scored row by row in Grade answers,
// scaled to what the question is worth, and seen with the score. Chromium
// (quizzes run full screen).

test.describe.configure({ mode: "serial" });

const levels = (...points: number[]) => points.map((p, i) => ({ name: ["Complete", "Partial", "Missing"][i], min: p, max: p, desc: i === 0 ? `All of it (${p}).` : "" }));
const RUBRIC = {
  name: "Explain it",
  scoring: "points",
  order: "high",
  range: false,
  rows: [
    { title: "Claim", desc: "", kind: "levels", points: 2, levels: levels(2, 1, 0) },
    { title: "Reasoning", desc: "", kind: "levels", points: 6, levels: levels(6, 3, 0) },
  ],
};

let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("w83", { quiz: true, graded: true, rubric: RUBRIC });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. the teacher makes a rubric while writing a question; it's kept in the class", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}?tab=questions`);
  await closeTour(page);
  await writeNew(page, "written");
  const form = page.getByTestId("write-question");
  await form.getByLabel("Question", { exact: true }).fill("Is it a metal?");
  await form.getByRole("button", { name: "A rubric" }).click();
  await page.getByTestId("pick-rubric").getByRole("button", { name: "Make a new one" }).click();
  const make = page.getByTestId("make-rubric");
  await make.getByRole("button", { name: "Claim, evidence, reasoning" }).click();
  await make.getByRole("button", { name: "Create and use it" }).click();
  await expect(form.getByTestId("rubric-card")).toContainText("3 rows · 10 points");
  await expect(form.getByLabel("Points", { exact: true })).toHaveValue("10");
  await form.getByTestId("rubric-card").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/rubric-question.png", fullPage: true });
  await form.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
  const item = page.getByTestId("test-item").filter({ hasText: "Is it a metal?" });
  await expect(item).toBeVisible();
  // It's there again when the question is opened.
  await item.getByRole("link", { name: /^Edit/ }).click();
  await expect(page.getByTestId("rubric-card").filter({ visible: true })).toContainText("Claim, evidence, reasoning");

  await page.goto(`/classes/${c.courseId}/rubrics`);
  await expect(page.getByTestId("rubric-line")).toHaveCount(1);
  await expect(page.getByTestId("rubric-line")).toContainText("1 question");
});

test("2. the student reads the rubric under the question", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  const typed = main.getByTestId("test-question").filter({ hasText: "Explain why molarity" });
  await typed.getByTestId("question-rubric").locator("summary, button").first().click();
  await expect(typed.getByTestId("rubric-to-read")).toContainText("All of it (6).");
  await page.screenshot({ path: "test-results/rubric-in-quiz.png", fullPage: true });
  await typed.getByRole("textbox").click();
  await page.keyboard.type("It expands when it is warm.");
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 4 answered");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
});

test("3. the teacher scores it row by row, by click and by key, scaled to the question", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}/grade`);
  const card = page.getByTestId("grading-card");
  await expect(card).toHaveCount(1);
  const rows = card.getByTestId("score-row");
  await rows.nth(0).getByRole("button", { name: "Partial, 1 point" }).click();
  await expect(card.getByTestId("rows-left")).toHaveText("1 row left");
  // On the card all along, see-through until the save is done.
  const saved = (on = card) => expect(on.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  /** What's typed is sent a moment later. */
  const sent = () => page.waitForResponse((r) => r.request().method() === "POST" && !!r.request().headers()["next-action"]);
  await saved();
  await expect(page.getByTestId("left-to-grade")).toContainText("to grade");
  await page.screenshot({ path: "test-results/rubric-grading-answers.png", fullPage: true });
  await page.locator("body").press("1");
  await expect(card.getByTestId("answer-rows-total")).toHaveText("7 of 8");
  await expect(card).toContainText("Counts as 3.5 of 4.");
  await saved();
  await rows.nth(1).getByRole("button", { name: "Comment on Reasoning" }).click();
  const comment = sent();
  await rows.nth(1).getByRole("textbox", { name: "Comment on Reasoning" }).fill("Now add the moles.");
  await comment;
  await saved();
  await page.reload();
  // Graded now: it's under the answers already graded, as it was left.
  await page.getByRole("button", { name: "One student at a time" }).click();
  const again = card.filter({ hasText: "Explain why molarity" });
  await expect(again.getByTestId("answer-rows-total")).toHaveText("7 of 8");
  await expect(again.getByRole("textbox", { name: "Comment on Reasoning" })).toHaveValue("Now add the moles.");
  // The teacher's own points, over what the rubric gives.
  await again.getByTestId("override-score").click();
  const own = again.getByTestId("own-score");
  await own.getByRole("textbox").fill("4.5");
  await expect(own.getByRole("alert")).toHaveText("Type a score from 0 to 4.");
  const four = sent();
  await own.getByRole("textbox").fill("4");
  await expect(own).toContainText("The rubric gives 3.5 of 4.");
  await expect(again).toContainText("Counts as 4 of 4.");
  await four;
  await saved(again);
  await page.screenshot({ path: "test-results/override-answers.png", fullPage: true });
  // The score comes out once the paper one is graded too.
  await card.filter({ hasText: "Draw the particles" }).getByRole("button", { name: /^2 of 3 points/ }).click();
  await expect(page.getByTestId("left-to-grade")).toHaveText("All graded");
  await saved(card.filter({ hasText: "Draw the particles" }));
});

test("4. the student sees each row with the score", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const rows = page.getByTestId("rubric-result-row").filter({ visible: true });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Partial");
  await expect(rows.nth(1)).toContainText("Now add the moles.");
  await expect(page.getByTestId("rubric-override").filter({ visible: true })).toHaveText("The rubric gives 3.5 of 4. The teacher changed the score to 4 of 4.");
  await page.screenshot({ path: "test-results/rubric-quiz-result.png", fullPage: true });
});
