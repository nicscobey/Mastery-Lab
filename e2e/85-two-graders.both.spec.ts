import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour } from "./helpers";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { seed } from "./seed-data";

// One student's score, open in two tabs (or by two teachers), and the grader
// reached again with Back (docs/review/live-site-fixes-2.md): a save changes
// only what was changed there. The rubric: Labels 4, Drawing 6.

let g: GraderClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  g = await seedGraderClass({ students: 4, pages: 1, label: `two-g85-${browserName}` });
});
test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(g.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
});

const url = (n: number) => `/classes/${g.courseId}/hand-ins/${g.handInId}/grade?period=${g.periodId}&student=${g.students[n].id}`;
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const saved = (page: Page) => expect(seen(page, "grader-save")).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
const points = (page: Page, row: string) => page.getByRole("textbox", { name: new RegExp(`^${row} points`) }).filter({ visible: true });
const score = async (page: Page, labels: string, drawing: string) => {
  await points(page, "Labels").fill(labels);
  await points(page, "Drawing").fill(drawing);
  await saved(page);
};
const open = async (page: Page, n: number) => {
  await page.goto(url(n));
  await closeTour(page);
  await expect(points(page, "Labels")).toBeEditable();
};
/** What's saved, on the page opened again. */
const isSaved = async (page: Page, n: number, labels: string, drawing: string, note: string) => {
  await open(page, n);
  await expect(points(page, "Labels")).toHaveValue(labels);
  await expect(points(page, "Drawing")).toHaveValue(drawing);
  await expect(seen(page, "grader-note")).toHaveValue(note);
};

test("1. a note in a second tab keeps the score given in the first, and shows it", async ({ page }) => {
  const second = await page.context().newPage();
  await open(page, 0);
  await open(second, 0);
  await score(page, "4", "6");
  await seen(second, "grader-note").fill("Nice.");
  await expect(points(second, "Drawing")).toHaveValue("6");
  await expect(seen(second, "grader-graded")).toHaveText("✓ Graded");
  await seen(second, "grader-note").press("End");
  await seen(second, "grader-note").pressSequentially(" Work.");
  await saved(second);
  await expect(second.getByTestId("confirm")).toHaveCount(0);
  await isSaved(page, 0, "4", "6", "Nice. Work.");
});

test("2. the grader reached again with Back shows the score as it is now", async ({ page }) => {
  await open(page, 1);
  await score(page, "2", "3");
  await page.getByRole("link", { name: /Results/ }).filter({ visible: true }).first().click();
  await expect(page).not.toHaveURL(/\/grade\?/);
  const second = await page.context().newPage();
  await open(second, 1);
  await score(second, "4", "6");
  await page.goBack();
  await expect(points(page, "Labels")).toHaveValue("4");
  await expect(points(page, "Drawing")).toHaveValue("6");
  await seen(page, "grader-note").fill("Good.");
  await expect(seen(page, "grader-save")).toHaveAttribute("data-state", "saving");
  await saved(page);
  await isSaved(second, 1, "4", "6", "Good.");
});

test("3. the same row scored in both tabs: it asks, and either answer is what's saved", async ({ page }) => {
  const second = await page.context().newPage();
  await open(page, 2);
  await open(second, 2);
  await score(page, "4", "6");
  await points(second, "Labels").fill("1");
  const ask = second.getByTestId("confirm");
  await expect(ask).toContainText(/^Save over the newer score on .+’s work\?/);
  await ask.getByRole("button", { name: "Keep the newer one" }).click();
  await expect(points(second, "Labels")).toHaveValue("4");
  await expect(points(second, "Drawing")).toHaveValue("6");
  await saved(second);

  await points(second, "Labels").fill("3");
  await saved(second);
  await expect(ask).toHaveCount(0);
  await points(page, "Labels").fill("2");
  await acceptConfirm(page, /^Save over the newer score on /);
  await saved(page);
  await isSaved(second, 2, "2", "6", "");
});
