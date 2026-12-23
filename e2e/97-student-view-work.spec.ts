import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour } from "./helpers";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// What the Test student does in student view is real saved work, and counts
// nowhere (docs/student-view-design.md): a quiz in full screen with the bar
// still there; last and "doesn't count" in the results and Grades; "Reset
// the Test student and edit" unlocks the quiz; photos handed in reach the
// grader, last, and Reset clears them. Chromium (quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
let g: GraderClass;
test.beforeAll(async () => {
  test.setTimeout(180_000);
  c = await seedNumberClass("sv97", { quiz: true });
  g = await seedGraderClass({ students: 1, pages: 1, label: "sv97" });
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const bar = (page: Page) => page.getByTestId("student-view-bar");
const quizPage = () => `/classes/${c.courseId}/tests/${c.quizId}`;

test("1. takes a quiz in full screen: the bar is still there, on top", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(quizPage());
  await closeTour(page);
  await expect(page.getByTestId("only-test-student")).toHaveCount(0);
  await page.getByTestId("see-as-student").click();
  await expect(page).toHaveURL(new RegExp(`/tests/${c.periodQuizId}$`));
  // The bar is the first place Tab goes. One period: nothing to switch to.
  await expect(bar(page).locator("summary", { hasText: "Switch period" })).toHaveCount(0);
  // Once the page is there: a Tab pressed while it loads goes nowhere.
  await expect(bar(page)).toBeVisible();
  await expect(page.getByRole("main").getByTestId("start-test")).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(bar(page).getByRole("button", { name: "Reset" })).toBeFocused();

  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await main.getByTestId("enter-fullscreen").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null)).toBe("test-area");
  const onTop = () =>
    page.evaluate(() => {
      const box = document.querySelector('[data-testid="student-view-bar"]')!.getBoundingClientRect();
      const at = document.elementFromPoint(box.left + 40, box.top + box.height / 2);
      return Boolean(at?.closest('[data-testid="student-view-bar"]'));
    });
  await expect.poll(onTop).toBe(true);
  // And it works there.
  await bar(page).getByRole("button", { name: "Reset" }).click();
  await page.getByTestId("student-reset").getByRole("button", { name: "Cancel" }).click();

  const choice = main.getByTestId("test-question").filter({ hasText: "Which unit" });
  await choice.locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  const number = main.getByTestId("test-question").filter({ hasText: "What is the molarity?" });
  await number.getByTestId("number-answer-value").fill("0.250");
  await number.getByTestId("number-answer-unit").fill("M");
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 2 of 2 answered");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-score")).toContainText("3 / 3 points");
  await bar(page).getByRole("button", { name: "Leave student view" }).click();
  await expect(page).toHaveURL(new RegExp(`${quizPage()}`));
});

test("2. the teacher sees it last, in no count: results and Grades", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`${quizPage()}/periods/${c.periodId}`);
  await closeTour(page);
  const rows = page.getByTestId("test-result-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText("Test student · doesn’t count");
  await expect(page.getByTestId("test-summary")).toContainText("0 of 1");
  await expect(page.getByTestId("test-item-stat")).toHaveCount(0);
  await rows.last().getByRole("link", { name: "View paper" }).click();
  await expect(page.getByTestId("paper-number-answer")).toContainText("0.250 M");

  await page.goto(`/classes/${c.courseId}/grades`);
  const grades = page.getByTestId("grades-row");
  await expect(grades).toHaveCount(2);
  await expect(grades.last()).toContainText("Test student · doesn’t count");
  await expect(grades.first()).toContainText("Nia Student");

  // Students: only the real one.
  await page.goto(`/classes/${c.courseId}/students`);
  await expect(page.getByText("Nia Student").first()).toBeVisible();
  await expect(page.getByText("Test student")).toHaveCount(0);
});

test("3. only the Test student has started it: the quiz is locked until Reset the Test student and edit", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`${quizPage()}?tab=questions`);
  await closeTour(page);
  const notice = page.getByTestId("only-test-student");
  await expect(notice).toContainText("Only the Test student has started this");
  await expect(page.getByTestId("write-question")).toHaveCount(0);
  await notice.getByRole("button", { name: "Reset the Test student and edit" }).click();
  await acceptConfirm(page, /^Reset the Test student in Period 2\? Everything it has done there is cleared/);
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Write new" })).toBeVisible();
  await page.goto(`/classes/${c.courseId}/grades`);
  await expect(page.getByTestId("grades-row")).toHaveCount(1);
});

test("4. hands in a photo; the grader lists it last, not to grade; Reset clears it", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, g.teacherEmail);
  const handIn = `/classes/${g.courseId}/hand-ins/${g.handInId}`;
  await page.goto(handIn);
  await closeTour(page);
  await page.getByTestId("see-as-student").click();
  await expect(page).toHaveURL(new RegExp(`/hand-ins/${g.assignmentId}$`));
  await closeTour(page);
  await page.getByTestId("file-input").setInputFiles(path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "sharp-1.jpg"));
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(1, { timeout: 30_000 });
  await page.getByTestId("hand-in-submit").click();
  await expect(page.getByTestId("hand-in-receipt")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pdf-pages")).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
  await bar(page).getByRole("button", { name: "Leave student view" }).click();
  await expect(page.getByTestId("student-view")).toHaveCount(0);

  await page.goto(`${handIn}/grade?period=${g.periodId}`);
  await expect(page.getByTestId("grader-count")).toHaveText("1 of 1 · 1 left to grade");
  await page.getByTestId("grader-next").click();
  await expect(page.getByTestId("grader-count")).toHaveText("Test student · doesn't count");
  await expect(page.locator('[data-testid="grader-page"][data-page="1"]')).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });

  await page.goto(handIn);
  await page.getByTestId("see-as-student").click();
  await bar(page).getByRole("button", { name: "Reset" }).click();
  await expect(page.getByTestId("student-reset-work")).toHaveText("This removes 1 hand-in, with its score.");
  await page.getByTestId("student-reset").getByRole("button", { name: "Clear Period 4" }).click();
  await expect(bar(page)).toContainText("Period 4 cleared.");
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await expect(page.getByTestId("hand-in-submit")).toBeDisabled();
  await expect(page.getByTestId("draft-page")).toHaveCount(0);
});
