import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { acceptConfirm, closeTour, saveChanges, unit } from "./helpers";
import { serveClip } from "./video-clip";

// Unit videos, V2 (docs/unit-videos-design.md; docs/review/unit-video-questions.md):
// the teacher pins questions to times on a 14-second clip (multiple choice,
// a written reflection), moves one by keyboard, picks retakes on Settings
// and assigns it. The student is stopped at each question: a wrong answer
// shows the teacher's feedback, "Rewatch 0:00–0:03" plays that part and asks
// again (choices in a new order); a right answer on try 2 earns half (the
// teacher's setting). The receipt shows the score and each question;
// "Rewatch with answers" shows the right answers. The teacher sees the
// score on Results and in the gradebook, and a change that
// would move a score waits until the teacher applies it (V3).

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
let title = "";
let teacherVideoUrl = "";

/** Fills the open question editor and saves it. */
async function addQuestion(
  page: Page,
  q: { at: string; prompt: string; reflection?: boolean; choices?: string[]; right?: number; points?: string; feedback?: string },
) {
  await page.getByTestId("add-question").click();
  const editor = page.getByTestId("question-editor");
  await expect(editor.getByRole("heading", { name: "New question" })).toBeVisible();
  if (q.reflection) await editor.getByLabel("Written answer (not graded)").check();
  await editor.getByTestId("question-at").fill(q.at);
  await editor.getByTestId("question-prompt-box").fill(q.prompt);
  if (q.choices) {
    const inputs = editor.getByTestId("question-choice-box");
    for (const [i, c] of q.choices.entries()) await inputs.nth(i).fill(c);
    await editor.getByTestId("question-correct").nth(q.right ?? 0).check();
  }
  if (q.points) await editor.getByTestId("question-points").fill(q.points);
  if (q.feedback) await editor.getByTestId("question-feedback-box").fill(q.feedback);
  await editor.getByTestId("question-save").click();
  await expect(editor.getByRole("heading", { name: `Question at ${q.at}` })).toBeVisible();
  await expect(editor.getByText("✓ Saved")).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();
}

test("1. the teacher pins questions to times, sets retakes and assigns it", async ({ browser, browserName }) => {
  title = `Forces check (${browserName} ${seed.tag})`;
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  const moles = unit(page, "Unit 2: Moles");
  await moles.locator("summary", { hasText: "+ Add to unit" }).click();
  await moles.getByRole("button", { name: /^Video here/ }).click();
  await page.getByTestId("video-link").fill("https://media.example.org/clips/forces-check.webm");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-link-preview")).toContainText("Video file");
  await page.getByTestId("video-title").fill(title);
  await page.getByTestId("add-video-submit").click();
  await expect(page).toHaveURL(/\/classes\/[^/]+\/videos\/[^/?]+/);
  teacherVideoUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("video-time")).toContainText("0:14", { timeout: 30_000 });
  await expect(page.getByTestId("video-no-questions")).toBeVisible();

  // A question with a missing right answer: a plain message, nothing saved.
  await page.getByTestId("add-question").click();
  await expect(page.getByTestId("add-question")).toContainText("+ Add question at 0:00");
  const editor = page.getByTestId("question-editor");
  await editor.getByTestId("question-prompt-box").fill("Half a question");
  await editor.getByTestId("question-save").click();
  await expect(editor.getByTestId("question-error")).toHaveText("Fill in every choice, or remove the empty one.");
  await editor.getByRole("button", { name: "Close" }).click();

  await addQuestion(page, {
    at: "0:03",
    prompt: "How many kinds of force?",
    choices: ["One", "Two", "Three", "Four"],
    right: 2,
    points: "1",
    feedback: "Count them again: gravity, friction, a push.",
  });
  await addQuestion(page, { at: "0:07", prompt: "What surprised you?", reflection: true });
  await addQuestion(page, { at: "0:10", prompt: "Is a push a force?", choices: ["Yes", "No", "Only sometimes", "Only on Tuesdays"], right: 0, points: "2" });

  const markers = page.getByTestId("question-marker");
  await expect(markers).toHaveCount(3);
  await expect(page.getByTestId("question-list")).toContainText("How many kinds of force?");
  await expect(page.getByTestId("video-no-questions")).toHaveCount(0);

  // Move the first question a second later by keyboard, then back.
  await markers.first().click();
  await expect(page.getByTestId("question-editor").getByTestId("question-at")).toHaveValue("0:03");
  await markers.first().press("ArrowRight");
  await expect(page.getByTestId("question-editor").getByTestId("question-at")).toHaveValue("0:04");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await markers.first().press("ArrowLeft");
  await expect(page.getByTestId("question-editor").getByTestId("question-at")).toHaveValue("0:03");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("question-list")).toContainText("0:03");

  // Settings: it counts now; 2 tries; a later right answer earns half.
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByTestId("video-graded")).toContainText("Counts toward the grade: points from 2 graded questions.");
  await expect(page.getByTestId("video-tries")).toHaveValue("2");
  await expect(page.getByText("Not the default")).toHaveCount(0);
  await page.getByTestId("video-credit").getByLabel("Half points").check();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await expect(page.getByText("Not the default")).toHaveCount(1);

  // Assign to Period 2, due in three days.
  await page.getByRole("tab", { name: "Periods & dates" }).click();
  const planner = page.getByTestId("video-assign");
  for (const box of await planner.getByRole("checkbox").all()) {
    const label = (await box.locator("xpath=..").textContent()) ?? "";
    if (label.trim() === p2.label) await box.check();
    else await expect(box).not.toBeChecked();
  }
  const due = new Date(Date.now() + 3 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("video-assign-due").fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await page.getByTestId("video-assign-submit").click();
  await acceptConfirm(page, `Open to ${p2.label} now? Students can start right away.`);
  await expect(page.getByTestId(`video-period-${p2.label}`)).toBeVisible();
  await ctx.close();
});

test("2. the student is stopped at each question, rewatches after a wrong answer, and finishes", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  await serveClip(ctx);
  const page = await ctx.newPage();

  await page.goto(`/classes/${p2.id}/work`);
  await closeTour(page);
  const row = page.locator('[data-kind="video"]').filter({ hasText: title });
  await expect(row).toContainText("3 questions · 3 points");
  await row.getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByTestId("video-question-count")).toHaveText("3 questions · 3 points");
  await expect(page.getByTestId("video-skeleton")).toHaveCount(0, { timeout: 30_000 });

  // Question 1 at 0:03: the player stops and the question opens.
  await page.getByTestId("start-watching").click();
  const question = page.getByTestId("video-question");
  await expect(question).toContainText("How many kinds of force?", { timeout: 20_000 });
  await expect(question).toContainText("Question 1 of 3 · 0:03");
  await expect(page.getByTestId("video-status")).toHaveText("In progress · 0 of 3 answered");
  const firstOrder = await question.getByTestId("video-choice").locator("xpath=..").allTextContents();

  // Wrong: "Not quite", the teacher's feedback, one try left; no right answer yet.
  await question.getByLabel("One").check();
  await question.getByTestId("video-check").click();
  await expect(page.getByTestId("video-result")).toContainText("Not quite.");
  await expect(page.getByTestId("video-result")).toContainText("Count them again: gravity, friction, a push.");
  await expect(page.getByTestId("video-result")).toContainText("1 try left");
  await expect(page.getByTestId("video-right-answer")).toHaveCount(0);

  // Rewatch that part: it plays from 0:00 and asks again, choices in a new order.
  await page.getByTestId("video-rewatch").click();
  await expect(question).toHaveCount(0);
  await expect(question).toContainText("How many kinds of force?", { timeout: 20_000 });
  await expect(question.getByTestId("video-check")).toBeVisible();
  const secondOrder = await question.getByTestId("video-choice").locator("xpath=..").allTextContents();
  expect(secondOrder).not.toEqual(firstOrder);
  await question.getByLabel("Three").check();
  await question.getByTestId("video-check").click();
  await expect(page.getByTestId("video-result")).toContainText("✓ Right!");
  await expect(page.getByTestId("video-status")).toHaveText("In progress · 1 of 3 answered");
  await page.getByTestId("video-continue").click();

  // Question 2 at 0:07: a written answer.
  await expect(question).toContainText("What surprised you?", { timeout: 20_000 });
  await expect(question).toContainText("not graded");
  await question.getByTestId("video-reflection").fill("That friction is a force.");
  await question.getByTestId("video-check").click();
  await expect(question).toContainText("✓ Saved. Your teacher will read it.");
  await page.getByTestId("video-continue").click();

  // Question 3 at 0:10: right on the first try.
  await expect(question).toContainText("Is a push a force?", { timeout: 20_000 });
  await question.getByLabel("Yes").check();
  await question.getByTestId("video-check").click();
  await expect(page.getByTestId("video-result")).toContainText("✓ Right!");
  await page.getByTestId("video-continue").click();

  // The receipt: 0.5 (half, on try 2) + 2 of 3 points, and each question.
  const receipt = page.getByTestId("video-receipt");
  await expect(receipt).toContainText("3 of 3 answered · on time");
  await expect(page.getByTestId("video-score")).toContainText("2.5 of 3 points");
  await expect(receipt).toContainText("Right on try 2 · 0.5 of 1");
  await expect(receipt).toContainText("Answered");
  await expect(receipt).toContainText("Right on the first try · 2 of 2");
  await expect(page.getByTestId("video-status")).toHaveText("Finished");

  // It stays after a reload; "Rewatch with answers" shows them and never changes the score.
  await page.reload();
  await expect(page.getByTestId("video-status")).toHaveText("Finished");
  await page.getByTestId("video-show-answers").click();
  await expect(receipt).toContainText("Right answer: Three");
  await expect(receipt).toContainText("Your answer: That friction is a force.");
  await expect(page.getByTestId("video-score")).toContainText("2.5 of 3 points");

  // The class page says so too.
  await page.goto(`/classes/${p2.id}/work`);
  await expect(page.locator('[data-kind="video"]').filter({ hasText: title })).toContainText("Finished · 2.5 of 3 points");
  await ctx.close();
});

test("3. the teacher sees the score; a credit change waits as Not applied yet", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`${teacherVideoUrl}?tab=results`);
  const student = page.getByTestId("video-student-row").filter({ has: page.getByTestId("video-student-score").filter({ hasText: "2.5 of 3 points" }) });
  await expect(student).toHaveCount(1);
  await expect(student.getByTestId("video-student-answered")).toHaveText("3 of 3");

  await page.getByRole("tab", { name: /Video/ }).first().click();
  await page.getByTestId("question-marker").first().click();
  const editor = page.getByTestId("question-editor");
  await expect(editor).toContainText("1 student has answered this.");
  // Since V3, a change that would move a score waits until the teacher applies it.
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByTestId("video-credit").getByLabel("Full points").check();
  await saveChanges(page);
  await expect(page.getByTestId("saved-bar")).toContainText("would change scores students already have");
  const pending = page.getByTestId("video-pending");
  await expect(pending.getByTestId("video-pending-text")).toHaveText("This changes 1 student's score.");
  await pending.getByTestId("video-pending-undo").click();
  await expect(pending).toHaveCount(0);

  // The gradebook: a Video column with the score so far (not due yet).
  await page.goto(`/classes/${chem.id}/grades?period=${p2.id}&unit=all`);
  const column = page.getByTestId("grades-column").filter({ hasText: title });
  await expect(column).toContainText("Video");
  await expect(page.getByTestId("grades-period-average").first()).toContainText(/\d+ of \d+ finished/);
  await ctx.close();
});
