import { expect, test, type Page } from "@playwright/test";
import { gradeInDb, seedGraderClass, type GraderClass } from "./grader-seed";
import { seed } from "./seed-data";

// "Needs grading" (docs/review/needs-grading.md): on Home and a class's
// Overview, with counts on the Grades tab, the class in the menu and the row
// in Units; its button opens the first student still to grade; the counts go
// down, in the menu too, and then it says there's nothing to grade.

test.describe.configure({ mode: "serial" });

let g: GraderClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  g = await seedGraderClass({ students: 3, pages: 1, label: `g98-${browserName}` });
});

async function signIn(page: Page, email = g.teacherEmail) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const list = (page: Page) => page.getByTestId("needs-grading");
/** The count beside the class, in the list My Classes opens. */
async function menuCount(page: Page, count: number) {
  await page.locator("aside").getByRole("button", { name: "My Classes" }).click();
  const item = page.getByTestId("class-list").getByRole("list", { name: "This year's classes" }).getByRole("link");
  await expect(item).toHaveAccessibleName(new RegExp(` \\(${count} to grade\\)$`));
  await page.keyboard.press("Escape");
  await expect(item).toBeHidden();
}
const gradesTab = (page: Page) => page.getByRole("navigation", { name: "Class", exact: true }).getByRole("link", { name: /^Grades/ });
const grade = (student: number) =>
  gradeInDb(g, g.students[student].id, { rubric: [4, 6], total: 10, note: "", marks: [] });

test("1. Home lists it, and the button opens the first student still to grade", async ({ page }) => {
  await signIn(page);
  await expect(list(page).getByRole("heading", { name: "Needs grading" })).toBeVisible();
  const item = list(page).getByTestId("to-grade-item");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Cell diagram");
  await expect(item).toContainText("Biology");
  await expect(item).toContainText("since today");
  await menuCount(page, 3);
  await item.getByRole("link", { name: "Grade Cell diagram, 3 waiting" }).click();
  await expect(page.getByTestId("grader-count")).toHaveText("1 of 3 · 3 left to grade");
});

test("2. the class page, the Grades tab, the menu and Units count down as work is graded", async ({ page }) => {
  await signIn(page);
  await page.goto(`/classes/${g.courseId}`);
  await expect(list(page).getByRole("link", { name: "Grade Cell diagram, 3 waiting" })).toBeVisible();
  await expect(gradesTab(page)).toHaveAccessibleName("Grades (3 to grade)");

  await grade(0);
  // Without loading the whole page again: the menu keeps up too.
  await page.getByRole("navigation", { name: "Class", exact: true }).getByRole("link", { name: "Units", exact: true }).click();
  await expect(page.getByTestId("row-to-grade")).toHaveText("2 to grade");
  // One solid underline: no gap around the "g" in some rows and not in others.
  await expect(page.getByTestId("row-to-grade")).toHaveCSS("text-underline-offset", "4px");
  await expect(page.getByTestId("row-to-grade")).toHaveCSS("text-decoration-skip-ink", "none");
  await expect(gradesTab(page)).toHaveAccessibleName("Grades (2 to grade)");
  await menuCount(page, 2);
  await page.getByTestId("row-to-grade").click();
  await expect(page.getByTestId("hand-in-results-count")).toHaveText("3 of 3 handed in · 2 to grade");

  await page.goto(`/classes/${g.courseId}`);
  await list(page).getByRole("link", { name: "See them in Grades" }).click();
  await expect(page).toHaveURL(/status=to_grade/);
  await expect(page.getByText("To grade", { exact: true })).toHaveCount(2);
});

test("3. on a phone nothing runs off the side; once all is graded it says so and the counts go", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  for (const path of ["/", `/classes/${g.courseId}`]) {
    await page.goto(path);
    await expect(list(page).getByRole("link", { name: "Grade Cell diagram, 2 waiting" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
  await grade(1);
  await grade(2);
  for (const path of ["/", `/classes/${g.courseId}`]) {
    await page.goto(path);
    await expect(list(page)).toContainText("Nothing to grade right now.");
  }
  await page.getByTestId("class-strip").filter({ visible: true }).locator("summary").click();
  await expect(gradesTab(page)).toHaveAccessibleName("Grades");
});

test("4. work from two periods is graded together, period by period, each score kept", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const two = await seedGraderClass({ students: 3, pages: 1, label: `g98two-${browserName}`, rubric: false, periods: ["Period 10", "Period 4"] });
  await signIn(page, two.teacherEmail);
  await list(page).getByRole("link", { name: "Grade Cell diagram, 3 waiting" }).click();
  await expect(page.getByTestId("grader-count")).toHaveText("Period 4 · 1 of 3 · 3 left to grade");
  await expect(page.locator("optgroup").first()).toHaveAttribute("label", "Period 4");
  await expect(page.locator("optgroup").nth(1)).toHaveAttribute("label", "Period 10");
  await expect(page.locator("optgroup").nth(1).locator("option")).toHaveCount(2);
  await expect(page.locator('[data-testid="grader-page"][data-page="1"]')).toHaveAttribute("data-drawn", "true");
  await page.getByTestId("grader-total").fill("7");
  await page.getByTestId("grader-total").press("Tab");
  await expect(page.getByTestId("grader-save")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("grader-total")).toHaveValue("7");
  // Opened again, it starts with someone still to grade, in the other period.
  await page.goto(`/classes/${two.courseId}/hand-ins/${two.handInId}/grade?period=all`);
  await expect(page.getByTestId("grader-count")).toHaveText("Period 10 · 2 of 3 · 2 left to grade");
});
