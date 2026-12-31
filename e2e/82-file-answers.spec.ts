import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";
import { pdf } from "./test-files";

// File answers, and photos of paper answers after a test
// (docs/review/question-types.md, part 6): the teacher turns photos on, a
// student adds a file during the quiz and photos after it (one from a phone),
// and the teacher sees both beside the points. Chromium (quizzes run full screen).

test.describe.configure({ mode: "serial" });

const photo = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "sharp-1.jpg");
let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("w82f", { quiz: true, files: true });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

test("1. the teacher asks for photos of the paper answers", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}?tab=settings`);
  await closeTour(page);
  const card = seen(page, "paper-answers");
  await expect(card).toContainText("Question 4 is answered on paper.");
  await expect(card.getByLabel("Students hand in the paper")).toBeChecked();
  await card.getByLabel("Students upload photos").check();
  const minutes = card.getByLabel("Time to upload");
  await expect(minutes).toHaveValue("10");
  await minutes.fill("500");
  await expect(card).toContainText("Not saved: 1 to 120 minutes.");
  await minutes.fill("15");
  await page.screenshot({ path: "test-results/paper-setting.png", fullPage: true });
  await page.getByTestId("save-bar").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("save-bar")).toHaveCount(0);
  await page.reload();
  await expect(card.getByLabel("Students upload photos")).toBeChecked();
  await expect(minutes).toHaveValue("15");
});

test("2. the student adds a file in the quiz, then photos after it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  const file = main.getByTestId("test-question").filter({ hasText: "Hand in your graph." });
  await expect(file).toContainText("PDF or Word");
  await file.getByTestId("answer-file-input").setInputFiles(photo);
  await expect(file.getByRole("alert")).toContainText("sharp-1.jpg can't be used here.");
  await file.getByTestId("answer-file-input").setInputFiles({ name: "graph.pdf", mimeType: "application/pdf", buffer: pdf("My graph") });
  await expect(file.locator('[data-testid="answer-page"][data-state="saved"]')).toHaveCount(1, { timeout: 30_000 });
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 4 answered");

  // A reload keeps it.
  await page.reload();
  await main.getByTestId("enter-fullscreen").click();
  await expect(file.locator('[data-testid="answer-page"][data-state="saved"]')).toHaveCount(1);
  const paper = main.getByTestId("test-question").filter({ hasText: "Draw the particles" });
  await expect(paper).toContainText("photo");
  await paper.getByLabel("I did this one").check();
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 2 of 4 answered");
  await page.screenshot({ path: "test-results/file-answer.png", fullPage: true });
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();

  const photos = main.getByTestId("paper-photos");
  await expect(photos).toContainText("One more step: your paper answers");
  await expect(photos).toContainText("Draw the particles in a dilute solution.");
  await expect(photos.getByTestId("photos-status")).toContainText("You have 15 minutes.");
  await photos.getByTestId("photos-file-input").setInputFiles(photo);
  const kept = photos.locator('[data-testid="answer-page"][data-state="saved"]');
  await expect(kept).toHaveCount(1, { timeout: 30_000 });

  // A phone, with no sign-in there.
  await photos.getByTestId("photos-phone").click();
  const code = (await photos.getByTestId("phone-short-code").textContent())!.trim();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const phone = await ctx.newPage();
  await phone.goto("/h");
  await phone.getByTestId("phone-code").fill(code);
  await phone.getByTestId("phone-code-submit").click();
  await expect(phone.getByTestId("phone-title")).toBeVisible();
  await expect(phone.locator("body")).toContainText(/question \d/);
  await phone.getByTestId("phone-file-input").setInputFiles(photo);
  await expect(phone.getByTestId("phone-shot")).toHaveAttribute("data-state", "sent", { timeout: 30_000 });
  await phone.screenshot({ path: "test-results/paper-phone.png", fullPage: true });
  await expect(kept).toHaveCount(2, { timeout: 30_000 });
  await ctx.close();

  // Taken off, and still right after a reload, at a phone's width too.
  await photos.getByRole("button", { name: "Remove page 2" }).click();
  await expect(kept).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(kept).toHaveCount(1);
  await page.screenshot({ path: "test-results/paper-photos.png", fullPage: true });
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("3. the teacher grades with the file and the photo in view", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}/grade`);
  await closeTour(page);
  await page.getByRole("button", { name: "One student at a time" }).click();
  const card = page.getByTestId("grading-card");
  await expect(card).toHaveCount(2);
  const file = card.filter({ hasText: "Hand in your graph." });
  const paper = card.filter({ hasText: "Draw the particles" });
  await expect(file.getByTestId("answer-file-page")).toHaveCount(1);
  await expect(file.locator("canvas").first()).toBeVisible({ timeout: 30_000 });
  const img = paper.getByRole("img", { name: /^Page 1/ });
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
  await page.screenshot({ path: "test-results/grade-files.png", fullPage: true });
  await file.getByRole("button", { name: /^2 of 2 points/ }).click();
  await paper.getByRole("button", { name: /^3 of 3 points/ }).click();
  await expect(page.getByTestId("left-to-grade")).toHaveText("All graded");

  await page.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await seen(page, "test-result-row").getByRole("link", { name: "View paper" }).click();
  await expect(seen(page, "answer-file-page")).toHaveCount(2);
  await expect(seen(page, "pdf-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
  // Left and opened again with no load, the file is drawn again.
  await page.goBack();
  await seen(page, "test-result-row").getByRole("link", { name: "View paper" }).click();
  await expect(seen(page, "answer-file-page")).toHaveCount(2);
  await expect(seen(page, "pdf-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
  await expect(page.locator("body")).not.toContainText(/master/i);
});
