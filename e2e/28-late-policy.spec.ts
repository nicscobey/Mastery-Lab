import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// The class late and missing policy (docs/one-page-builder-design.md §8, step
// 6 of §16): the form saves a draft that changes no grade, "Undo changes",
// "Apply to N grades", then the results show the deduction with Waive. The
// policy is turned off again at the end (and by a reset if a test fails), and
// the quiz is put away.
const { chem } = seed;
const [p2] = chem.periods;
const settings = `/classes/${chem.id}/settings`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

type Made = { unit: string; test: string; assignments: string[] };
let made: Made;

test.beforeAll(() => {
  // Due half an hour ago, Grade locks (and closes) tomorrow; the signed-in
  // student handed it in after Due.
  const args = [
    path.join(__dirname, "assessment-fixture.mjs"),
    chem.id,
    "Late policy quiz",
    "2",
    JSON.stringify({
      periods: [{ classId: p2.id, opensMinutes: -120, dueMinutes: -30, lockMinutes: 24 * 60, release: "on_submit" }],
      work: [{ period: 0, studentId: seed.studentId, submit: true, right: true }],
    }),
  ];
  made = JSON.parse(execFileSync("node", args, { encoding: "utf8" }));
});

test.afterAll(() => {
  execFileSync("node", [path.join(__dirname, "late-policy-reset.mjs"), chem.id]);
  // Its quiz stays open until tomorrow: it would be in "Happening now" on Home for the files after.
  if (made) execFileSync("node", [path.join(__dirname, "assessment-close.mjs"), made.test]);
});

const card = (page: Page) => page.getByTestId("late-policy");

test("a draft changes no grade; Undo changes puts the form back", async ({ page }) => {
  await page.goto(settings);
  await closeTour(page);
  await expect(card(page)).toBeVisible();
  await expect(page.getByTestId("late-policy-applied")).toContainText("No policy yet");

  await page.getByLabel("Take points off late work").check();
  await expect(page.getByTestId("late-percent")).toHaveValue("10");
  await expect(page.getByTestId("late-policy-examples")).toContainText("An assessment at 90% handed in two days late: 70%.");
  const pending = page.getByTestId("late-policy-pending");
  await expect(pending).toContainText("Not applied yet.");
  await expect(page.getByTestId("late-policy-apply")).toHaveText(/^Apply( to \d+ grades?)?$/);

  // Still a draft after a reload.
  await page.reload();
  await expect(page.getByLabel("Take points off late work")).toBeChecked();
  await expect(pending).toBeVisible();

  await page.getByTestId("late-policy-undo").click();
  await expect(pending).toBeHidden();
  await expect(page.getByLabel("Take points off late work")).not.toBeChecked();
  await expect(page.getByTestId("late-policy-applied")).toContainText("No policy yet");
});

test("full credit, marked Late: the score stays and the work says Late; a missing grade goes with it", async ({ page }) => {
  await page.goto(settings);
  await closeTour(page);
  await expect(page.getByRole("radio", { name: "No credit until you change it" })).toBeChecked();
  await page.getByRole("radio", { name: "Full credit, marked Late" }).check();
  await expect(page.getByTestId("late-policy-examples")).toContainText("90%, marked Late");
  await expect(page.getByText("✓ Saved automatically")).toBeVisible();
  await page.getByTestId("late-policy-apply").click();
  await expect(page.getByTestId("late-policy-applied")).toContainText("✓ Applied");

  await page.goto(`/classes/${chem.id}/tests/${made.test}/periods/${p2.id}`);
  await expect(page.getByTestId("late-deduction")).toHaveText("Late");
  await expect(page.getByTestId("test-result-row").filter({ has: page.getByTestId("late-deduction") }).getByTestId("result-score")).toContainText("100%");
});

test("Apply to N grades; the results show the deduction, Waive takes it back; missing work gets its grade", async ({ page }) => {
  await page.goto(settings);
  await closeTour(page);
  await page.getByLabel("Give a grade for missing work").check();
  await page.getByTestId("missing-percent").fill("50");
  await page.getByLabel("Take points off late work").check();
  const apply = page.getByTestId("late-policy-apply");
  await expect(apply).toHaveText(/^Apply to \d+ grades?$/);
  // The count settles once the last change is saved.
  await expect(page.getByText("✓ Saved automatically")).toBeVisible();
  await apply.click();
  await expect(page.getByTestId("late-policy-applied")).toContainText("✓ Applied");
  await expect(page.getByTestId("late-policy-pending")).toBeHidden();

  await page.goto(`/classes/${chem.id}/tests/${made.test}/periods/${p2.id}`);
  const late = page.getByTestId("test-result-row").filter({ has: page.getByTestId("late-deduction") });
  await expect(late).toHaveCount(1);
  await expect(late.getByTestId("late-deduction")).toHaveText("Late −10%");
  await expect(late.getByTestId("result-score")).toContainText("90%");
  // Everyone else in the period is missing: 50%.
  const missing = page.getByTestId("test-result-row").filter({ hasText: "Missing" });
  await expect(missing.first().getByTestId("result-score")).toHaveText("50%");

  await late.getByRole("button", { name: "Waive late deduction" }).click();
  const waived = page.getByTestId("test-result-row").filter({ has: page.getByTestId("late-waived") });
  await expect(waived).toHaveCount(1);
  await expect(waived.getByTestId("result-score")).toContainText("100%");
  await waived.getByRole("button", { name: "Take the late points off again" }).click();
  await expect(page.getByTestId("late-deduction")).toHaveText("Late −10%");
});

test("turning the policy off and applying goes back to today's rules (Missing waits for the close); phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(settings);
  await closeTour(page);
  await page.getByLabel("Give a grade for missing work").uncheck();
  await page.getByRole("radio", { name: "No credit until you change it" }).check();
  await expect(page.getByTestId("late-policy-pending")).toContainText("Not applied yet.");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByText("✓ Saved automatically")).toBeVisible();
  await page.getByTestId("late-policy-apply").click();
  await expect(page.getByTestId("late-policy-applied")).toContainText("No policy: late work gets 0");

  await page.goto(`/classes/${chem.id}/tests/${made.test}/periods/${p2.id}`);
  await expect(page.getByTestId("late-deduction")).toHaveCount(0);
  await expect(page.getByTestId("test-result-row").filter({ hasText: "Missing" })).toHaveCount(0);
});
