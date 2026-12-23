import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { closeBlanksQuiz, seedBlanksClass, type BlanksClass } from "./blanks-seed";
import { seed } from "./seed-data";

// K3, Fill in the blanks (docs/canvas-import-phase-2-design.md step 2;
// docs/review/fill-in-blanks.md): the teacher writes one (Add a blank and
// two underscores, a typed blank and a dropdown, capitals on by themselves,
// Try it) and sees its tag and key in the list; a student practices (Check
// answer once every blank is filled, "Not quite. 1 of 2 blanks are right."
// with the right answer beside the wrong blank, then right, whatever the
// capitals); on a quiz, the blanks save and come back after a reload, part
// points per blank, and the teacher's paper and the student's review show
// each blank. Chromium (practice and quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: BlanksClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedBlanksClass("k71");
});

async function signIn(page: Page, email: string) {
  // Signed out first: tests change who is signed in.
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. the teacher writes a Fill in the blanks question: Add a blank, two underscores, the rows, Try it; the list tags it", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  const skill = `/classes/${c.courseId}/skills/${c.otherSkillId}`;
  await page.goto(`${skill}/questions/new`);
  await closeTour(page);
  await expect(page.getByTestId("answer-type").getByRole("radio")).toHaveText(["One answer", "All that apply", "Number", "Fill in the blanks"]);
  await page.getByTestId("answer-type-blanks").click();
  await expect(page.getByTestId("no-blanks")).toBeVisible();

  const prompt = page.getByLabel("Question", { exact: true });
  await prompt.click();
  await page.keyboard.type("Water is ");
  await page.getByTestId("add-blank").click();
  await page.keyboard.type(" and table salt is __");
  await page.keyboard.type(".");
  await expect(page.getByTestId("editor-blank")).toHaveCount(2);
  await expect(page.getByTestId("blank-row-1")).toBeVisible();
  await expect(page.getByTestId("blank-row-2")).toBeVisible();

  // Blank 1: typed. Capitals start on for an answer with a capital after the first letter.
  await page.getByTestId("blank-answer-1-1").fill("H2O");
  await expect(page.getByTestId("blank-case-1")).toBeChecked();
  // Blank 2: a dropdown.
  await page.getByTestId("blank-kind-2").selectOption("dropdown");
  await page.getByTestId("blank-option-2-1").fill("ionic");
  await page.getByTestId("blank-option-2-2").fill("covalent");
  await page.getByTestId("blank-right-2-1").check();

  // Try it: as a student sees it, checked the same way.
  const tryIt = page.getByTestId("blanks-try");
  await tryIt.getByTestId("blank-1").fill("H2O");
  await tryIt.getByTestId("blank-2").selectOption("covalent");
  await tryIt.getByTestId("blanks-try-check").click();
  await expect(tryIt.getByTestId("blanks-try-result")).toHaveText("1 of 2 right");
  await tryIt.getByTestId("blank-2").selectOption("ionic");
  await tryIt.getByTestId("blanks-try-check").click();
  await expect(tryIt.getByTestId("blanks-try-result")).toHaveText("✓ Right");

  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(new RegExp(`${skill}#q-[0-9a-f-]{36}$`));
  const row = page.locator("li", { hasText: "table salt is" }).first();
  await expect(row.getByTestId("blanks-tag")).toHaveText("Fill in the blanks");
  await row.locator("summary").click();
  await expect(row.getByTestId("blanks-key")).toContainText("Blank 1: H2O");
  await expect(row.getByTestId("blanks-key")).toContainText("Capitals must match");
  await expect(row.getByTestId("blanks-key")).toContainText("Blank 2: ionic (from ionic / covalent)");

  // Editing opens with both blanks and their answers.
  await row.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  const shown = (id: string) => page.getByTestId(id).filter({ visible: true });
  await expect(shown("answer-type-blanks")).toHaveAttribute("aria-checked", "true");
  await expect(shown("blank-answer-1-1")).toHaveValue("H2O");
  await expect(shown("blank-kind-2")).toHaveValue("dropdown");
  await expect(shown("blank-option-2-2")).toHaveValue("covalent");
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

test("2. practice: Check answer once every blank is filled; how many are right and the answer beside the wrong one; capitals and small numbers don't matter", async ({ page }) => {
  await openPractice(page);
  const prompt = page.getByTestId("prompt");
  const check = page.getByTestId("check-answer");
  await expect(prompt.getByRole("textbox", { name: "Blank 1 of 2" })).toBeVisible();
  await expect(prompt.getByRole("combobox", { name: "Blank 2 of 2" })).toBeVisible();
  await expect(check).toBeDisabled();
  await prompt.getByTestId("blank-1").fill("CO2");
  await expect(check).toBeDisabled();
  await prompt.getByTestId("blank-2").selectOption("ionic");
  await expect(check).toBeEnabled();
  await check.click();
  await expect(page.getByTestId("answer-result")).toHaveText("Not quite. 1 of 2 blanks are right.");
  await expect(prompt.getByTestId("blank-answer-1")).toContainText("H2O");
  await expect(prompt.getByTestId("blank-answer-2")).toHaveCount(0);
  await page.getByRole("button", { name: "Next card" }).click();

  await expect(check).toBeDisabled();
  // Capitals don't matter here, and a small ₂ is a 2.
  await prompt.getByTestId("blank-1").fill("h₂o");
  await prompt.getByTestId("blank-2").selectOption("ionic");
  await prompt.getByTestId("blank-1").press("Enter");
  await expect(page.getByTestId("answer-result")).toHaveText("Correct!");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("3. a quiz: the blanks save and come back; part points per blank; the results, the teacher's paper and the student's review show each blank", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  const q = main.getByTestId("test-question").filter({ hasText: "Sodium is" });
  await q.getByTestId("blank-1").fill("Na");
  await q.getByTestId("blank-2").fill("Cl");
  await q.getByTestId("blank-3").fill("ne");
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 1 answered");
  // The sentence goes on right after each box, with no gap.
  const gap = await q.getByTestId("blank-1").evaluate((el) => el.closest("[data-blank-slot]")!.getBoundingClientRect().right - el.getBoundingClientRect().right);
  expect(gap).toBeLessThan(8);
  // Kept after a reload.
  await page.reload();
  await main.getByTestId("enter-fullscreen").click();
  await expect(q.getByTestId("blank-1")).toHaveValue("Na");
  await expect(q.getByTestId("blank-3")).toHaveValue("ne");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
  // 2 of the 3 blanks right ("ne" needs its capital): 2 of 3 points.
  await expect(main.getByTestId("test-score")).toContainText("2 / 3 points");

  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await closeTour(page);
  // By question: each blank's most common wrong answer.
  await expect(page.getByTestId("blank-top-wrong")).toHaveText("Blank 3, most common wrong answer: “ne” (1)");

  // Accept an answer after the test: the score goes up, and Undo puts it back.
  await page.getByTestId("wrong-answers-link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Question 1: answers marked wrong");
  const given = page.getByTestId("wrong-answer");
  await expect(given).toContainText("Blank 3 · 1 student");
  await given.getByRole("button", { name: "Accept this: ne" }).click();
  await expect(page.getByTestId("accept-said")).toHaveText("1 score went up by 1 point.");
  await expect(given).toContainText("✓ Accepted");
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await expect(page.getByTestId("test-result-row")).toContainText("100%");
  await expect(page.getByTestId("blank-top-wrong")).toHaveCount(0);
  await page.goBack();
  await given.getByRole("button", { name: "Undo accepting ne" }).click();
  await expect(page.getByTestId("accept-said")).toHaveText("1 score went back down by 1 point.");
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);

  await page.getByTestId("test-result-row").getByRole("link", { name: "View paper" }).click();
  await expect(page.getByTestId("paper-part-points")).toHaveText("Partly right: 2 of 3 points");
  await expect(page.getByTestId("paper-blanks-right")).toHaveText("2 of 3 blanks right");
  const paper = page.getByTestId("paper-blanks");
  await expect(paper.getByTestId("blank-3")).toHaveValue("ne");
  await expect(paper.getByTestId("blank-answer-3")).toContainText("Ne");
  await expect(paper.getByTestId("paper-blank-key")).toContainText("Blank 1: Na");

  // Once the quiz has closed, the student's review shows each blank and the right answer.
  await closeBlanksQuiz(c.periodQuizId);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const review = page.getByRole("main").getByTestId("test-answers");
  await expect(review.getByTestId("part-points")).toHaveText("Partly right: 2 of 3 points");
  await expect(review.getByTestId("blank-1")).toHaveValue("Na");
  await expect(review.getByTestId("blank-answer-3")).toContainText("Ne");
  await expect(review.getByTestId("blank-answer-1")).toHaveCount(0);
});
