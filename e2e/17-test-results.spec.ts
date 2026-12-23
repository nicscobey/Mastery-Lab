import { expect, test } from "@playwright/test";
import { closeTour, resultsRow } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 8a: results and tests across the app (docs/redesign-phase-8-plan.md).
// Runs after 16-test-sitting: Avery submitted "Moles check-in" in Period 2,
// left full screen once, and the teacher released the results there.
const { chem, students } = seed;
const [p2] = chem.periods;
const cls = `/classes/${chem.id}`;
const QUIZ = "Moles check-in";

test.describe.configure({ mode: "serial" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("results: scores, time used, left the test, View paper with its timeline", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await page.getByRole("link", { name: QUIZ, exact: true }).click();
    await resultsRow(page, p2.label).getByRole("link", { name: "Results" }).click();
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(`${QUIZ}: ${p2.label}`);
    await expect(main.getByTestId("test-summary")).toContainText("Average");

    const avery = main.getByTestId("test-result-row").filter({ hasText: students.avery.name });
    await expect(avery).toContainText("Submitted");
    await expect(avery).toContainText(/\d+(\.\d+)? \/ \d+(\.\d+)? · \d+(\.\d+)?%/);
    await expect(avery).toContainText("1.5× time");
    await expect(avery).toContainText(/Once|\d+ times/);

    // By question (hardest first) and by skill.
    const items = main.getByTestId("test-item-stat");
    expect(await items.count()).toBeGreaterThan(3);
    await expect(items.first()).toContainText("answered by");
    await expect(main.getByTestId("test-skills")).toContainText("Only on this assessment");

    await avery.getByRole("link", { name: "View paper" }).click();
    await expect(main.getByTestId("paper-summary")).toContainText("1.5× time");
    await expect(main.getByTestId("paper-answers").getByText("Correct answer").first()).toBeVisible();
    const timeline = main.getByTestId("paper-timeline");
    await expect(timeline).toContainText("Started");
    // Spec 16 reloads the page mid-test. A reload that's back within 5 seconds
    // isn't counted as leaving (docs: assessment_reload_left); the DB tests
    // cover "Opened it again (resumed)" after a longer absence. (This used to
    // expect "resumed": on the slow dev server a reload took over 5 seconds.)
    await expect(timeline).toContainText("Reloaded the page (not counted)");
    await expect(timeline).not.toContainText("closed or left the page");
    await expect(timeline).toContainText("Left the test: left full screen");
    await expect(timeline).toContainText("Submitted");
    await expect(page.locator("body")).not.toContainText(/master/i);
  });

  test("Grades: an Assessment column with points; Overview: Coming up", async ({ page }) => {
    await page.goto(`${cls}/grades?period=${p2.id}&unit=all&all=1`);
    const main = page.getByRole("main");
    const column = main.getByTestId("grades-column").filter({ hasText: QUIZ });
    await expect(column).toContainText("Assessment");
    // When it closes is in its menu, by period.
    await column.getByRole("button", { name: `Options for ${QUIZ}` }).click();
    await expect(page.getByTestId("column-menu-dates")).toContainText(/Closes [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+|No closing time/);
    await expect(page.getByRole("menuitem", { name: "When students see scores" })).toBeVisible();
    await page.keyboard.press("Escape");
    const index = await main
      .getByTestId("grades-column")
      .evaluateAll((ths, title) => ths.findIndex((th) => th.textContent?.includes(title)), QUIZ);
    const row = main.getByTestId("grades-row").filter({ hasText: students.avery.name });
    await expect(row.getByTestId("grades-cell-text").nth(index)).toHaveText(/^\d+(\.\d+)? \/ \d+(\.\d+)?$/);

    await page.goto(cls);
    await closeTour(page);
    await expect(page.getByRole("main").getByTestId("coming-up").filter({ hasText: QUIZ })).toContainText("Assessment");
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  // Home shows only quizzes and tests still to take (docs/due-days-design.md §5.2); a
  // submitted one is in Unit work.
  test("Unit work lists the quiz as submitted, with the score once released", async ({ page }) => {
    await page.goto(`${cls}/work`);
    await closeTour(page);
    const main = page.getByRole("main");
    const row = main.locator('[data-testid="student-assignment"][data-kind="test"]').filter({ hasText: QUIZ });
    await expect(row).toContainText("Quiz");
    await expect(row).toContainText(/Submitted · \d+%/);
    await expect(row).toContainText(/points/);
  });
});
