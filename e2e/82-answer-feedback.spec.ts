import { devices, expect, test, type Page } from "@playwright/test";
import { closeTour, writeNew } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { closeNumberQuiz, seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Feedback for each answer (docs/review/question-types.md, part 10): the
// class default, the switch on a question, and what a student sees in
// practice and after a quiz. Chromium (quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
let periodDraftId = "";
let practiceId = "";
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("w82f", { quiz: true });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const WHY = "Water expands as it freezes, so ice is less dense than liquid water.";
const COLD = "Colder doesn't mean lighter.\nCompare the space the same mass takes up.";

test("1. the switch: off to start, boxes when on, and turning it off keeps the words", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/skills/${c.otherSkillId}/questions/new`);
  await closeTour(page);
  await page.getByLabel("Question", { exact: true }).fill("Why does ice float on water?");
  for (const [k, x] of [["A", "Ice is less dense"], ["B", "Ice is colder"], ["C", "Ice is lighter molecules"], ["D", "Water pushes harder"]]) await page.getByTestId(`choice-${k}`).locator("[contenteditable]").fill(x);
  const toggle = page.getByTestId("feedback-switch");
  await expect(toggle).not.toBeChecked();
  await expect(page.getByTestId("feedback-A")).toHaveCount(0);
  await toggle.check();
  await page.getByTestId("feedback-A").fill("Right. The crystal is open.");
  await page.getByTestId("feedback-B").fill(COLD);
  await page.screenshot({ path: "test-results/shots/feedback-editor.png", fullPage: true });
  await toggle.uncheck();
  await expect(page.getByTestId("feedback-B")).toHaveCount(0);
  await expect(page.getByText("What you wrote is kept")).toBeVisible();
  await toggle.check();
  await expect(page.getByTestId("feedback-B")).toHaveValue(COLD);
  await page.getByLabel("Explanation (optional)", { exact: true }).fill(WHY);
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);

  // The row shows it, and Edit opens with it on; saved off, the words are still there.
  const row = page.locator("li", { hasText: "Why does ice float" }).filter({ visible: true }).first();
  await row.locator("summary").first().click();
  await expect(row.getByTestId("choice-feedback")).toHaveText([/^If they choose this: Right\./, /^If they choose this: Colder/]);
  await row.getByRole("link", { name: /^Edit/ }).click();
  await expect(page.getByTestId("feedback-switch").filter({ visible: true })).toBeChecked();
  await page.getByTestId("feedback-switch").filter({ visible: true }).uncheck();
  await page.getByRole("button", { name: "Save changes" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
  await page.reload();
  await row.locator("summary").first().click();
  await expect(row.getByTestId("choice-feedback").first()).toHaveText(/^Feedback, off: Right\./);
  await row.getByRole("link", { name: /^Edit/ }).click();
  await expect(page.getByTestId("feedback-switch").filter({ visible: true })).not.toBeChecked();
  await page.getByTestId("feedback-switch").filter({ visible: true }).check();
  await expect(page.getByTestId("feedback-B").filter({ visible: true })).toHaveValue(COLD);
  await page.getByRole("button", { name: "Save changes" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("2. the class can start new questions with it on, here in a quiz", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/settings`);
  await closeTour(page);
  const setting = page.getByTestId("class-answer-feedback");
  await expect(setting).not.toBeChecked();
  await setting.check();
  await expect(page.getByTestId("question-defaults")).toContainText("Saved");
  await page.getByTestId("question-defaults").screenshot({ path: "test-results/shots/feedback-setting.png" });

  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}?tab=questions`);
  await writeNew(page, "truefalse");
  const form = page.getByTestId("write-question");
  await expect(form.getByTestId("feedback-switch")).toBeChecked();
  await form.getByLabel("Question", { exact: true }).fill("Ice is denser than water.");
  await form.getByRole("radio", { name: "False" }).check();
  await form.getByTestId("feedback-True").fill("Then it would sink.");
  await form.getByLabel("Explanation (optional)", { exact: true }).fill(WHY);
  await form.screenshot({ path: "test-results/shots/feedback-truefalse.png" });
  await form.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
  await expect(page.getByTestId("test-item").filter({ hasText: "Ice is denser" })).toBeVisible();

  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAssignment, createPublishedReview } = (await import("../supabase/tests/lib/fixtures.mjs")) as unknown as Record<"createAssignment" | "createPublishedReview", (...args: unknown[]) => Promise<string>>;
  const s = await Session.open(`e2e-feedback-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ teacher }] = await s.owner("select teacher_id as teacher from public.learning_objectives where id = $1", [c.otherSkillId]);
    await s.as(teacher, "select public.publish_test($1)", [c.draftQuizId]);
    [{ id: periodDraftId }] = await s.as(teacher, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [c.draftQuizId, c.periodId]);
    const [{ id }] = await s.owner("select id from public.questions where objective_id = $1 and prompt like 'Why does ice%'", [c.otherSkillId]);
    for (let i = 0; i < 9; i += 1) {
      const [{ copy }] = await s.as(teacher, "select public.duplicate_question($1) as copy", [id]);
      await s.as(teacher, "select public.activate_question($1)", [copy]);
    }
    const reviewId = await createPublishedReview(s, teacher, [c.otherSkillId], "Density practice", c.courseId);
    practiceId = await createAssignment(s, teacher, { reviewId, classId: c.periodId! });
  } finally {
    await s.close();
  }
});

test("3. practice: the answer they chose says its own feedback, above the explanation", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${practiceId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();
  const card = page.getByTestId("question-card");
  await card.getByText("Ice is colder").click();
  await expect(page.getByTestId("picked-feedback")).toHaveCount(0);
  await page.getByTestId("check-answer").click();
  await expect(page.getByTestId("answer-result")).toHaveText(/^Not quite\. The answer is [A-D]\.$/);
  await expect(page.getByTestId("picked-feedback")).toHaveText(COLD);
  await expect(card).toContainText(WHY);
  await expect(card).not.toContainText("The crystal is open");
  await page.screenshot({ path: "test-results/shots/feedback-practice.png", fullPage: true });
  await page.setViewportSize(devices["iPhone 13"].viewport);
  await page.screenshot({ path: "test-results/shots/feedback-practice-phone.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("4. a quiz: feedback and explanation come with the answers", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${periodDraftId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await main.getByTestId("test-question").filter({ hasText: "Ice is denser" }).getByText("True", { exact: true }).click();
  await expect(main.getByTestId("save-status")).toContainText("Saved");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-score")).toBeVisible();
  await expect(main).not.toContainText("Then it would sink.");
  await closeNumberQuiz(periodDraftId);
  await page.goto(`/tests/${periodDraftId}`);
  const answer = main.getByTestId("test-answers").locator("> li").filter({ hasText: "Ice is denser" });
  await expect(answer.getByTestId("picked-feedback")).toHaveText("Then it would sink.");
  await expect(answer.getByTestId("result-explanation")).toHaveText(WHY);
  await answer.screenshot({ path: "test-results/shots/feedback-quiz.png" });
  await expect(page.locator("body")).not.toContainText(/master/i);
});
