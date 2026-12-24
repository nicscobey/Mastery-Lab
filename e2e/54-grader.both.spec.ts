import { expect, test, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { seed } from "./seed-data";

// The grader, G1 (docs/hand-in-grader-calendar-design.md, Part 2;
// docs/review/grader.md): from Results, the teacher grades one student at a
// time: rubric buttons and number keys, a comment pin with a saved comment,
// a box, a ✓ and Undo, a note; everything is saved (a reload keeps it); J
// goes to the next student; Hide names; the score reaches Grades. Its own
// class of 3 students who each handed in 4 pages (e2e/grader-seed.ts).

test.describe.configure({ mode: "serial" });

let g: GraderClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  g = await seedGraderClass({ students: 3, pages: 4, label: `g54-${browserName}` });
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(g.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const rubricRow = (page: Page, title: string) => page.getByTestId("score-row").filter({ hasText: title });
const saved = (page: Page) => expect(page.getByTestId("grader-save")).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
const pageOne = (page: Page) => page.locator('[data-testid="grader-page"][data-page="1"]');

/** Clicks a spot on page 1, as fractions of the page. */
async function clickOnPage(page: Page, x: number, y: number) {
  const layer = pageOne(page).getByTestId("marks-layer");
  const box = (await layer.boundingBox())!;
  await layer.click({ position: { x: box.width * x, y: box.height * y } });
}

test("1. from Results, grade a student: rubric, comment, saved comment, box, ✓ and Undo, a note; a reload keeps it", async ({ page }) => {
  await signIn(page);
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=results`);
  await expect(page.getByTestId("hand-in-results-count")).toHaveText("3 of 3 handed in · 3 to grade");
  await page.getByTestId("hand-in-grade").click();

  await expect(page.getByTestId("grader")).toBeVisible();
  await expect(page.getByTestId("grader-count")).toHaveText("1 of 3 · 3 left to grade");
  await expect(page.getByTestId("grader-student").locator("option:checked")).toHaveText(g.students[0].name);
  await expect(pageOne(page)).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await expect(page.getByTestId("grader-page")).toHaveCount(4);
  await expect(page.getByTestId("grader-graded")).toHaveText("Not graded yet");

  // Rubric: a button for Labels, the key 1 for Drawing's full points.
  await rubricRow(page, "Labels").getByRole("button", { name: "3 points", exact: true }).click();
  await expect(page.getByTestId("rows-left")).toHaveText("1 row left");
  await page.locator("body").press("1");
  await expect(page.getByTestId("grader-rows-total")).toHaveText("9 of 10");
  await expect(rubricRow(page, "Drawing").getByRole("button", { name: "6 points", exact: true })).toHaveAttribute("aria-pressed", "true");
  await saved(page);
  await expect(page.getByTestId("grader-graded")).toHaveText("✓ Graded");
  await expect(page.getByTestId("grader-count")).toHaveText("1 of 3 · 2 left to grade");

  // A comment: C, click the page, type; save it for later.
  await page.locator("body").press("c");
  await expect(page.getByTestId("tool-comment")).toHaveAttribute("aria-pressed", "true");
  await clickOnPage(page, 0.3, 0.2);
  await expect(page.getByTestId("mark-pin")).toHaveCount(1);
  const body = page.getByTestId("grader-comment-body").first();
  await expect(body).toBeFocused();
  await body.fill("Label the nucleus.");
  await page.getByTestId("save-comment").click();
  await expect(page.getByTestId("saved-comment")).toHaveText(["Label the nucleus."]);

  // A box, then a ✓ taken back with Undo.
  await page.getByTestId("tool-box").click();
  await page.getByTestId("color-blue").click();
  await pageOne(page).scrollIntoViewIfNeeded();
  const layer = (await pageOne(page).getByTestId("marks-layer").boundingBox())!;
  await page.mouse.move(layer.x + layer.width * 0.5, layer.y + layer.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(layer.x + layer.width * 0.7, layer.y + layer.height * 0.35, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("grader-marks")).toContainText("Box, page 1");
  await page.getByTestId("tool-check").click();
  await clickOnPage(page, 0.8, 0.8);
  await expect(page.getByTestId("mark-stamp")).toHaveCount(1);
  await page.getByTestId("grader-undo").click();
  await expect(page.getByTestId("mark-stamp")).toHaveCount(0);
  await expect(page.getByTestId("grader-marks")).toContainText("Box, page 1");

  await page.getByTestId("grader-note").fill("Neat drawing.");
  await saved(page);

  await page.reload();
  await expect(pageOne(page)).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await expect(page.getByTestId("grader-rows-total")).toHaveText("9 of 10");
  await expect(page.getByTestId("grader-note")).toHaveValue("Neat drawing.");
  await expect(page.getByTestId("grader-comment-body")).toHaveValue("Label the nucleus.");
  await expect(page.getByTestId("mark-pin")).toHaveText("1");
  await expect(page.getByTestId("mark-stamp")).toHaveCount(0);
  await expect(page.getByTestId("grader-marks")).toContainText("Box, page 1");
  await expect(page.getByTestId("grader-work")).toContainText("1 comment · 4 pages");
});

test("2. J goes to the next student, with a saved comment; Hide names; the score reaches Grades", async ({ page }) => {
  await signIn(page);
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}/grade?period=${g.periodId}&student=${g.students[0].id}`);
  await expect(pageOne(page)).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await expect(page.getByTestId("grader-next-student")).toHaveText(`Next student: ${g.students[1].name}`);

  await page.locator("body").press("j");
  await expect(page.getByTestId("grader-count")).toHaveText("2 of 3 · 2 left to grade");
  await expect(page).toHaveURL(new RegExp(`student=${g.students[1].id}`));
  await expect(pageOne(page)).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await expect(page.getByTestId("grader-rows-total")).toHaveText("– of 10");
  await expect(page.getByTestId("mark-pin")).toHaveCount(0);

  // The saved comment fills a new pin.
  await page.locator("body").press("c");
  await clickOnPage(page, 0.5, 0.3);
  await page.getByTestId("saved-comment").click();
  await expect(page.getByTestId("grader-comment-body")).toHaveValue("Label the nucleus.");
  // Typed points, half ones too. It's graded once every row is scored.
  await rubricRow(page, "Labels").getByRole("textbox", { name: "Labels points, out of 4" }).fill("2.5");
  await saved(page);
  await expect(page.getByTestId("grader-graded")).toHaveText("Not graded yet");
  await rubricRow(page, "Drawing").getByRole("button", { name: "5 points", exact: true }).click();
  await saved(page);
  await expect(page.getByTestId("grader-count")).toHaveText("2 of 3 · 1 left to grade");

  // More than a row's points is extra; anything else isn't a score.
  const drawing = rubricRow(page, "Drawing").getByRole("textbox", { name: "Drawing points, out of 6" });
  await drawing.fill("7");
  await expect(rubricRow(page, "Drawing")).toContainText("1 extra");
  await drawing.fill("lots");
  await expect(drawing).toHaveAttribute("aria-invalid", "true");
  await drawing.fill("5");
  await saved(page);

  // Hide names: the place in the list, never the name.
  await page.getByTestId("grader-hide-names").check();
  await expect(page.getByTestId("grader-student").locator("option:checked")).toHaveText("Student 2 ✓");
  await expect(page.getByTestId("grader-next-student")).toHaveText("Next student: Student 3");
  await expect(page.locator("body")).not.toContainText(g.students[1].name);
  await page.reload();
  await expect(page.getByTestId("grader-hide-names")).toBeChecked();
  await page.getByTestId("grader-hide-names").uncheck();

  // K goes back; the first student's work is as it was.
  await page.locator("body").press("k");
  await expect(page.getByTestId("grader-count")).toHaveText("1 of 3 · 1 left to grade");
  await expect(page.getByTestId("grader-rows-total")).toHaveText("9 of 10");

  // Grades: 90% and 75%, the third to grade.
  await page.goto(`/classes/${g.courseId}/grades`);
  const row = (name: string) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
  await expect(row(g.students[0].name).getByTestId("grades-cell").first()).toContainText("90%");
  await expect(row(g.students[1].name).getByTestId("grades-cell").first()).toContainText("75%");
  await expect(row(g.students[2].name).getByTestId("grades-cell").first()).toContainText("To grade");
  // Its details open the grader at that student.
  await settled(page);
  await row(g.students[2].name).getByTestId("grades-cell").first().click();
  await page.keyboard.press("Space");
  await page.getByTestId("grade-panel").getByRole("link", { name: /^Open .* work$/ }).click();
  await expect(page.getByTestId("grader-count")).toHaveText("3 of 3 · 1 left to grade");
});
