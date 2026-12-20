import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { closeTour, unit } from "./helpers";
import { serveClip } from "./video-clip";

// N4 (docs/review/video-number-answers.md): a Number question on a unit
// video. The teacher writes it with the question bank's number fields
// (0.250 within 1%, 3 significant figures, units M) and tries it. The
// student is stopped at it, types 0.25 M ("Check your significant
// figures"), then 0.250 M (right on try 2). The teacher's Results show the
// most common wrong answer, and once answered the right answer stays.

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
let title = "";
let teacherVideoUrl = "";

test("1. the teacher adds a number question and assigns the video", async ({ browser, browserName }) => {
  title = `Molarity check (${browserName} ${seed.tag})`;
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  const moles = unit(page, "Unit 2: Moles");
  await moles.locator("summary", { hasText: "+ Add to unit" }).click();
  await moles.getByRole("button", { name: /^Video here/ }).click();
  await page.getByTestId("video-link").fill("https://media.example.org/clips/molarity-check.webm");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-link-preview")).toContainText("Video file");
  await page.getByTestId("video-title").fill(title);
  await page.getByTestId("add-video-submit").click();
  await expect(page).toHaveURL(/\/classes\/[^/]+\/videos\/[^/?]+/);
  teacherVideoUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("video-time")).toContainText("0:14", { timeout: 30_000 });

  await page.getByTestId("add-question").click();
  const editor = page.getByTestId("question-editor");
  await editor.getByLabel("Number", { exact: true }).check();
  await editor.getByTestId("question-at").fill("0:03");
  await editor.getByTestId("question-prompt-box").fill("What is the molarity?");
  // Math in the question (R1b): drawn in the box, and for the student below.
  const promptField = editor.getByTestId("question-prompt");
  await promptField.getByRole("button", { name: "Math" }).click();
  await promptField.getByTestId("editor-panel-math").getByLabel("Math (LaTeX)").fill("c = \\frac{n}{V}");
  await promptField.getByTestId("editor-panel-math").getByRole("button", { name: "Insert" }).click();
  await expect(editor.getByTestId("question-prompt-box").locator(".katex")).toHaveCount(1);
  // Without a right answer: a plain message, nothing saved.
  await editor.getByTestId("question-save").click();
  await expect(editor.getByTestId("question-error")).toHaveText("Finish the number answer: type the right answer and how close counts.");

  await editor.getByTestId("number-right").fill("0.250");
  await expect(editor.getByTestId("number-window")).toContainText("reads as 0.250 (3 significant figures)");
  await editor.getByTestId("number-sig-on").selectOption("on");
  await expect(editor.getByTestId("number-sig")).toHaveValue("3");
  await editor.getByTestId("number-unit-on").selectOption("on");
  await editor.getByTestId("number-unit").fill("M");
  await editor.getByTestId("number-try").fill("0.25 M");
  await expect(editor.getByTestId("number-try-result")).toHaveText("✗ Your number is right. Check your significant figures.");
  await editor.getByTestId("question-points").fill("2");
  await editor.getByTestId("question-feedback-box").fill("Divide moles by liters.");
  // Bold by keyboard in the feedback.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(editor.getByTestId("question-feedback-box").locator("strong")).toHaveText("Divide moles by liters.");
  await editor.getByTestId("question-save").click();
  await expect(editor.getByRole("heading", { name: "Question at 0:03" })).toBeVisible();
  await expect(editor.getByText("✓ Saved")).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("question-list")).toContainText("Number · 2 points");

  // It reopens with its key.
  await page.reload();
  await page.getByTestId("question-marker").first().click();
  await expect(page.getByTestId("question-editor").getByTestId("number-right")).toHaveValue("0.250");
  await expect(page.getByTestId("question-editor").getByTestId("number-unit")).toHaveValue("M");

  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByTestId("video-graded")).toContainText("Counts toward the grade: points from 1 graded question.");

  await page.getByRole("tab", { name: "Periods & dates" }).click();
  const planner = page.getByTestId("video-assign");
  for (const box of await planner.getByRole("checkbox").all()) {
    const label = (await box.locator("xpath=..").textContent()) ?? "";
    if (label.trim() !== p2.label) await box.uncheck();
  }
  const due = new Date(Date.now() + 3 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("video-assign-due").fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await page.getByTestId("video-assign-submit").click();
  await expect(page.getByTestId(`video-period-${p2.label}`)).toBeVisible();
  await ctx.close();
});

test("2. the student types a number, gets the sig figs hint, and is right on try 2", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`/classes/${p2.id}`);
  await closeTour(page);
  const row = page.locator('[data-kind="video"]').filter({ hasText: title });
  await expect(row).toContainText("1 question · 2 points");
  await row.getByRole("link").first().click();
  await expect(page.getByTestId("video-skeleton")).toHaveCount(0, { timeout: 30_000 });

  await page.getByTestId("start-watching").click();
  const question = page.getByTestId("video-question");
  await expect(question).toContainText("What is the molarity?", { timeout: 20_000 });
  await expect(question.locator(".katex")).toHaveCount(1);
  await expect(question.getByTestId("video-check")).toBeDisabled();

  // Can't be read: says so, and Check stays off.
  await question.getByTestId("number-answer-value").fill("about a quarter");
  await expect(question.getByTestId("number-answer-read")).toContainText("can't read that as a number");
  await expect(question.getByTestId("video-check")).toBeDisabled();

  await question.getByTestId("number-answer-value").fill("0.25");
  await question.getByTestId("number-answer-unit").fill("M");
  await expect(question.getByTestId("number-answer-read")).toHaveText("You entered: 0.25 M");
  await question.getByTestId("number-answer-unit").press("Enter");
  const result = page.getByTestId("video-result");
  await expect(page.getByTestId("video-number-hint")).toHaveText("Your number is right. Check your significant figures.");
  await expect(result).toContainText("You entered: 0.25 M");
  await expect(result.getByTestId("video-feedback").locator("strong")).toHaveText("Divide moles by liters.");
  await expect(result).toContainText("1 try left");
  await expect(page.getByTestId("video-right-answer")).toHaveCount(0);

  // Try again now: the boxes keep what they typed, to fix it.
  await page.getByTestId("video-try-again").click();
  await expect(question.getByTestId("number-answer-value")).toHaveValue("0.25");
  await question.getByTestId("number-answer-value").fill("0.250");
  await question.getByTestId("video-check").click();
  await expect(result).toContainText("✓ Right!");
  await page.getByTestId("video-continue").click();

  await expect(page.getByTestId("video-receipt")).toContainText("Right on try 2 · 2 of 2");
  await page.getByTestId("video-show-answers").click();
  await expect(page.getByTestId("video-receipt")).toContainText("Right answer: 0.250 M");
  await ctx.close();
});

test("3. Results show the most common wrong answer; once answered, the right answer stays", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`${teacherVideoUrl}?tab=results`);
  const q = page.getByTestId("video-question-result").filter({ hasText: "What is the molarity?" });
  await expect(q.getByTestId("video-question-first-try")).toHaveText("0% right on the first try");
  await expect(q.getByTestId("video-question-common-wrong")).toHaveText("0.25 M");

  await page.getByRole("tab", { name: /Video/ }).first().click();
  await page.getByTestId("question-marker").first().click();
  const editor = page.getByTestId("question-editor");
  await expect(editor).toContainText("1 student has answered this.");
  await expect(editor.getByTestId("question-number-locked")).toContainText("Answer: 0.250");
  await expect(editor.getByTestId("question-number-locked")).toContainText("units: M");
  await expect(editor.getByTestId("number-right")).toHaveCount(0);
  await ctx.close();
});
