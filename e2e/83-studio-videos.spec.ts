import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { madeUpCourse, zip } from "@/lib/canvas-course/test/made-up-course";
import { acceptConfirm } from "./helpers";
import { authFile, seed } from "./seed-data";
import { serveClip } from "./video-clip";

// Canvas Studio videos (docs/review/question-types.md, part 11): the import
// makes a video lesson for each, says what it still needs, and takes out every
// link to Studio. The lesson can't be assigned until the teacher adds its video.

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("importTeacher") });

const due = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 21 * 86_400_000).toISOString().replace(".000Z", "Z");
let id = "";
let lesson = "";

test("1. the import makes the lessons, in their unit, and says what's missing", async ({ page }) => {
  test.setTimeout(120_000);
  id = execFileSync("node", ["e2e/course-fixture.mjs", seed.importTeacher.email, "Studio videos"], { encoding: "utf8" }).trim();
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles({
    name: "kitchen-science-export.imscc", mimeType: "application/octet-stream", buffer: Buffer.from(zip(madeUpCourse({ grades: true, studio: true, due }))),
  });
  await expect(page.getByTestId("import-counts")).toContainText("2 video lessons", { timeout: 40_000 });
  const week2 = page.getByTestId("import-page").filter({ has: page.getByRole("checkbox", { name: "Import Watch: Whisking" }) });
  if (!(await week2.isVisible())) await page.getByRole("button", { name: /^Week 2: Eggs/ }).click();
  await expect(week2).toContainText("A video lesson that needs its video.");
  await expect(week2).toContainText("It was worth 11 points in Canvas.");
  await expect(week2.getByLabel("Becomes")).toHaveValue("video");
  await week2.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/shots/studio-review.png" });

  await page.getByRole("button", { name: "Import", exact: true }).click();
  const report = page.getByTestId("import-report");
  await expect(report).toBeVisible({ timeout: 60_000 });
  await expect(report).toContainText("2 video lessons still need their video");
  await expect(report).toContainText("The video and its questions (11 points in Canvas)");
  await page.screenshot({ path: "test-results/shots/studio-report.png", fullPage: true });
});

test("2. the hand-in's text opens the lesson, and nothing points into Studio", async ({ page }) => {
  await page.goto(`/classes/${id}/units`);
  const row = (name: string) => page.getByTestId("unit-row").filter({ hasText: name });
  await expect(row("Folding batter")).toContainText("Needs its video");
  // The eye can't show it yet, and links to the fix.
  await row("Watch: Whisking").getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await expect(page.getByTestId("show-panel")).toContainText("It needs its video first.");
  await page.screenshot({ path: "test-results/shots/studio-units.png" });

  await row("Notes: Folding").getByRole("link", { name: "Notes: Folding" }).click();
  const text = page.getByTestId("hand-in-instructions-field");
  await expect(text).toContainText("Video: Folding batter");
  await expect(text).toContainText("(or click here)");
  expect(await page.content()).not.toContain("instructuremedia");
});

test("3. the lesson: what it needs, a question before its video, then the video, and Due from Canvas", async ({ page, context }) => {
  test.setTimeout(90_000);
  await serveClip(context);
  await page.goto(`/classes/${id}/units`);
  await page.getByTestId("unit-row").getByRole("link", { name: "Watch: Whisking" }).click();
  const needed = page.getByTestId("video-needed");
  await expect(needed).toContainText("This lesson needs its video");
  await expect(needed).toContainText("In Canvas it was worth 11 points.");
  lesson = page.url().split("?")[0];
  await page.screenshot({ path: "test-results/shots/studio-lesson.png", fullPage: true });
  await page.goto(`${lesson}?tab=periods`);
  await expect(page.getByTestId("video-needed-first")).toBeVisible();
  await expect(page.getByTestId("video-assign-submit")).toHaveCount(0);

  await page.goto(lesson);
  await page.getByTestId("add-question").click();
  const editor = page.getByTestId("question-editor");
  await editor.getByTestId("question-at").fill("0:07");
  await editor.getByTestId("question-prompt-box").fill("Why whisk?");
  const boxes = editor.getByTestId("question-choice-box");
  for (const [i, c] of ["To add air", "To cool it", "To dry it", "To dye it"].entries()) await boxes.nth(i).fill(c);
  await editor.getByTestId("question-correct").first().check();
  await editor.getByTestId("question-save").click();
  await expect(editor.getByRole("heading", { name: "Question at 0:07" })).toBeVisible();
  await expect(needed).toContainText("Check its question pauses the video in the right place.");

  // Drive plays, but can't pause for questions: said before it's used.
  await page.getByTestId("video-link").fill("https://drive.google.com/file/d/1aBcDeFgHiJkLmNoPqRs/view");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-drive-warning")).toBeVisible();
  await page.getByTestId("video-link").fill("https://media.example.org/clips/whisking.webm");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-link-preview")).toBeVisible();
  await page.getByTestId("replace-video-use").click();
  await expect(needed).toHaveCount(0);
  await expect(page.getByTestId("video-time")).toContainText("0:14", { timeout: 30_000 });
  await expect(page.getByTestId("question-marker")).toHaveCount(1);

  await page.goto(`${lesson}?tab=periods`);
  await expect(page.getByTestId("canvas-due")).toContainText("Due is filled in from Canvas");
  await page.getByRole("checkbox", { name: "Period 1" }).check();
  await page.screenshot({ path: "test-results/shots/studio-assign.png", fullPage: true });
  await page.getByTestId("video-assign-submit").click();
  await acceptConfirm(page, "Open to Period 1 now? Its unit is hidden, so students see it once you show the unit.");
  await expect(page.getByTestId("video-period-Period 1")).toBeVisible({ timeout: 20_000 });
});

test("4. on a phone, the lesson fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/classes/${id}/units`);
  await page.getByTestId("unit-row").getByRole("link", { name: "Folding batter" }).click();
  await expect(page.getByTestId("video-needed")).toBeVisible();
  await expect(page.getByTestId("video-needed")).not.toContainText("questions");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: "test-results/shots/studio-lesson-phone.png", fullPage: true });
});
