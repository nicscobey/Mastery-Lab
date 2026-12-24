import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { card, closeTour, settled } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Lab MVP (docs/lab-mvp-plan.md, decision 4): a lab graded on completion,
// and Late instead of Missing. Zoology's Period 6 lab is past due: Cy handed
// in on time (Complete), Lane only after the deadline (Late). The teacher
// sees Late in the lab's results, Grades and Needs attention, then accepts
// Lane's late work. These tests change data, so they run in this order.
const { zoo } = seed;
const { cy, lane } = zoo.students;
const cls = `/classes/${zoo.id}`;
const LAB = "Acid–base titration";
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: true });

const gradesRow = (page: Page, name: string) =>
  page.getByTestId("grades-row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

test("the lab's results: graded on completion; Complete, and Late with Accept late work", async ({ page }) => {
  await page.goto(`${cls}/labs/${zoo.lab}?period=${zoo.period.id}`);
  await expect(page.getByTestId("lab-period-row")).toContainText("Graded on completion");
  await expect(page.getByTestId("lab-result-row").filter({ hasText: cy.name })).toContainText("Complete");
  const laneRow = page.getByTestId("lab-result-row").filter({ hasText: lane.name });
  await expect(laneRow).toContainText("Late");
  await expect(laneRow.getByTestId("accept-late-button")).toBeVisible();
  // Graded on completion: the score doesn't count, so Best score shows "—" (on time or late).
  for (const name of [cy.name, lane.name]) {
    await expect(page.getByTestId("lab-result-row").filter({ hasText: name }).getByRole("cell").nth(2)).toHaveText("—");
  }
  await expect(page.getByTestId("lab-result-row").filter({ hasText: cy.name }).getByTestId("accept-late-button")).toHaveCount(0);
  await settled(page);
  await expect(page.locator("body")).not.toContainText(/master/i);
  await shot(page, "29-lab-results-late");
});

test("Grades: Complete and Late; Needs attention: Late: review grade; Home counts it as late", async ({ page }) => {
  await page.goto(`${cls}/grades?period=${zoo.period.id}&unit=all`);
  await expect(gradesRow(page, cy.name).getByTestId("grades-cell-text").first()).toHaveText("Complete");
  const laneCell = gradesRow(page, lane.name).getByTestId("grades-cell").first();
  await expect(laneCell).toContainText("Late");
  await settled(page);
  await laneCell.click();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("grade-panel").getByTestId("accept-late-button")).toBeVisible();
  await settled(page);
  await shot(page, "30-grades-late-lab");

  await page.goto(cls);
  await settled(page);
  const attention = card(page, "Needs your attention");
  await expect(attention.getByText(new RegExp(`^Late: review grade for ${LAB} \\(due [A-Z][a-z]{2} \\d+\\)$`))).toBeVisible();
  await expect(attention.getByRole("link", { name: lane.name })).toBeVisible();
  await expect(attention.getByRole("link", { name: cy.name })).toHaveCount(0);
  await expect(attention).not.toContainText("Missing");

  await page.goto("/");
  await closeTour(page);
  await page.goto(`/needs-attention?class=${zoo.id}`);
  await expect(page.getByTestId("attention-row")).toHaveCount(1);
  await expect(page.getByTestId("attention-row")).toContainText(`Handed in late: ${LAB}`);
});

test("the student's page: Late, with Accept late work; the grading choice is locked once students start", async ({ page }) => {
  await page.goto(`${cls}/students/${lane.id}`);
  const labRow = page.getByTestId("student-work-lab");
  await expect(labRow).toContainText("Late");
  await expect(labRow.getByTestId("accept-late-button")).toBeVisible();
  await expect(page.getByRole("region", { name: "Needs attention" })).toContainText(`Late: review grade for ${LAB}`);

  await page.goto(`${cls}/labs/${zoo.lab}?period=${zoo.period.id}`);
  await page.getByTestId("lab-period-row").getByText("Edit dates and grading").click();
  const grading = page.getByTestId("lab-edit-form").getByTestId("lab-grading");
  await expect(grading.getByRole("radio", { name: /^Completion/ })).toBeChecked();
  for (const radio of await grading.getByRole("radio").all()) await expect(radio).toBeDisabled();
  await expect(grading).toContainText("Students have started this lab, so this can’t change.");
});

test("Accept late work: confirm, then Complete; the flag is gone", async ({ page }) => {
  await page.goto(`${cls}/grades?period=${zoo.period.id}&unit=all`);
  const laneCell = gradesRow(page, lane.name).getByTestId("grades-cell").first();
  await settled(page);
  await laneCell.click();
  await page.keyboard.press("Space");
  const panel = page.getByTestId("grade-panel");
  await panel.getByTestId("accept-late-button").click();
  await expect(panel.getByRole("group", { name: "Accept late work" })).toContainText(`Count ${lane.name}’s late hand-in as on time?`);
  await settled(page);
  await shot(page, "31-accept-late-work");
  await panel.getByTestId("accept-late-yes").click();
  await expect(laneCell.getByTestId("grades-cell-text")).toHaveText("Complete");

  await page.goto(cls);
  await settled(page);
  await expect(card(page, "Needs your attention").getByRole("link", { name: lane.name })).toHaveCount(0);
  await page.goto(`${cls}/labs/${zoo.lab}?period=${zoo.period.id}`);
  await expect(page.getByTestId("lab-result-row").filter({ hasText: lane.name })).toContainText("Complete");
});
