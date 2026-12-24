import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { madeUpCourse, zip } from "@/lib/canvas-course/test/made-up-course";
import { material } from "./helpers";
import { authFile, seed } from "./seed-data";

// Rubrics and announcements from a Canvas course (docs/review/question-types.md,
// part 12): the review shows both, a rubric lands on the hand-in it scored,
// and announcements wait as class news drafts.

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("importTeacher") });

let id = "";
const shot = (name: string) => ({ path: `test-results/shots/canvas-${name}.png` });

test("1. the review shows the rubrics and announcements, and the report says what became of them", async ({ page }) => {
  test.setTimeout(150_000);
  id = execFileSync("node", ["e2e/course-fixture.mjs", seed.importTeacher.email, "Rubrics and news"], { encoding: "utf8" }).trim();
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles({
    name: "kitchen-science-export.imscc", mimeType: "application/octet-stream",
    buffer: Buffer.from(zip(madeUpCourse({ grades: true, pages: true, rubrics: true, news: true }))),
  });
  await expect(page.getByTestId("import-counts")).toContainText("3 rubrics", { timeout: 40_000 });
  await expect(page.getByTestId("import-counts")).not.toContainText("class news");
  const loaf = page.getByTestId("import-rubric").filter({ has: page.getByRole("checkbox", { name: "Import Loaf rubric" }) });
  await expect(loaf).toContainText("3 rows · 25 points.");
  await expect(loaf).toContainText(/Goes on .*Bake a loaf/);
  await expect(page.getByTestId("import-rubric").filter({ has: page.getByRole("checkbox", { name: "Import Crust rubric" }) })).toContainText("Canvas also used it on Week 1 test.");
  await loaf.getByText("See its rows").click();
  await expect(loaf.getByTestId("rubric-to-read")).toContainText("Even all over");
  await loaf.scrollIntoViewIfNeeded();
  await page.screenshot(shot("rubrics-review"));

  const welcome = page.getByTestId("import-announcement").filter({ has: page.getByRole("checkbox", { name: "Import Welcome to the kitchen" }) });
  await expect(welcome.getByRole("checkbox")).not.toBeChecked();
  await expect(welcome).toContainText("With 2 files");
  await page.getByTestId("import-all-news").check();
  await expect(page.getByTestId("import-counts")).toContainText("2 class news drafts");
  await page.getByRole("checkbox", { name: "Import Bring an apron & goggles" }).uncheck();
  await expect(page.getByTestId("import-counts")).toContainText("1 class news draft");
  await page.getByRole("checkbox", { name: "Import Bring an apron & goggles" }).check();
  await welcome.scrollIntoViewIfNeeded();
  await page.screenshot(shot("news-review"));

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await welcome.scrollIntoViewIfNeeded();
  await page.screenshot(shot("news-review-phone"));
  await loaf.scrollIntoViewIfNeeded();
  await page.screenshot(shot("rubrics-review-phone"));
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole("button", { name: "Import", exact: true }).click();
  const report = page.getByTestId("import-report");
  await expect(report).toBeVisible({ timeout: 60_000 });
  await expect(report).toContainText("Its rubric adds up to 10 points, but it's worth 8 points.");
  await expect(report).not.toContainText("2 announcements");
  await report.locator("summary", { hasText: "2 class news drafts" }).click();
  await report.locator("summary", { hasText: "3 rubrics" }).click();
  await expect(report.getByRole("link", { name: "Loaf rubric" })).toBeVisible();
  await page.screenshot({ ...shot("rubrics-news-report"), fullPage: true });
});

test("2. the hand-in has its rubric, which sets the score", async ({ page }) => {
  await page.goto(`/classes/${id}/rubrics`);
  await expect(page.getByRole("main")).toContainText("Food talk");
  await page.screenshot({ ...shot("rubrics-list"), fullPage: true });
  // Canvas had it in no module, so it's in no unit: Materials lists it.
  await page.goto(`/classes/${id}/materials`);
  await material(page, "Bake a loaf").getByRole("link").first().click();
  await expect(page.getByRole("main")).toContainText("Loaf rubric");
  await expect(page.getByRole("main")).toContainText("25 points");
  await page.screenshot({ ...shot("rubric-on-hand-in"), fullPage: true });
});

test("3. an announcement is a draft with its picture and file, and nothing points into Canvas", async ({ page }) => {
  await page.goto(`/class-news?class=${id}`);
  const waiting = page.getByTestId("posts-waiting");
  await expect(waiting.getByTestId("class-post")).toHaveCount(2);
  await expect(waiting.getByTestId("class-post").first()).toContainText("Bring an apron & goggles");
  await expect(page.getByTestId("posts-showing")).toHaveCount(0);
  await page.screenshot({ ...shot("news-drafts"), fullPage: true });
  await waiting.getByRole("link", { name: "Welcome to the kitchen", exact: true }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Welcome to the kitchen");
  const main = page.getByRole("main");
  await expect(main).toContainText("Read Mixing before Monday.");
  await expect(main).toContainText("recipe.pdf");
  expect(await page.content()).not.toContain("school.example.com");
  await page.screenshot({ ...shot("news-draft"), fullPage: true });
});
