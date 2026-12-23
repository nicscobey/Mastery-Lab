import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { acceptConfirm, cancelConfirm, closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Safer Assign (docs/safer-assign-design.md): nothing ticked in advance, the
// button says what it will do, a missing due date is pointed out, opening now
// asks first, and Undo or Unassign takes it back until a student starts.
const { chem } = seed;
const [p2, p3] = chem.periods;

test.use({ storageState: authFile("teacher") });

test("an assessment: ask, cancel, assign, Undo; assigned again, then Unassign", async ({ page }) => {
  const made = JSON.parse(
    execFileSync("node", [path.join(__dirname, "assessment-fixture.mjs"), chem.id, `Safer assign ${test.info().project.name}`, "1", "{}"], { encoding: "utf8" }),
  ) as { test: string };
  await page.goto(`/classes/${chem.id}/tests/${made.test}?tab=periods`);
  await closeTour(page);
  const planner = page.getByTestId("assign-planner");
  const button = page.getByTestId("assign-button");
  const rows = page.getByTestId("test-period-row");
  const tick = (label: string) => planner.getByRole("checkbox", { name: label, exact: true });
  await expect(button).toHaveText("Choose periods");
  await expect(button).toBeDisabled();
  await expect(planner.getByTestId("assign-period").and(page.locator(":checked"))).toHaveCount(0);

  await tick(p2.label).check();
  await tick(p3.label).check();
  const both = `Periods ${p2.label.replace("Period ", "")} and ${p3.label.replace("Period ", "")}`;
  await expect(button).toHaveText(`Open to ${both} now`);
  await expect(page.getByTestId("missing-due")).toHaveText("No due date is set.");
  const question = `Open to ${both} now? Students can start right away. No due date is set.`;
  await button.click();
  await cancelConfirm(page, question);
  await expect(rows).toHaveCount(0);

  await button.click();
  await acceptConfirm(page, question);
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId("assessment-status")).toHaveText("Draft");

  // Opening later asks nothing, and the button says when.
  await tick(p2.label).check();
  await planner.getByLabel(`Opens, ${p2.label}`, { exact: true }).fill("2099-01-05T08:00");
  await planner.getByLabel(`Due, ${p2.label}`, { exact: true }).fill("2099-01-06T08:00");
  await expect(button).toHaveText(`Open to ${p2.label} on Mon, Jan 5`);
  await button.click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId("confirm")).toHaveCount(0);
  await rows.getByRole("button", { name: "Unassign" }).click();
  await acceptConfirm(page, new RegExp(`^Unassign ${p2.label}\\?`));
  await expect(rows).toHaveCount(0);
});

test("once a student has started, there's no Unassign", async ({ page }) => {
  await page.goto(`/classes/${chem.id}/practice/${chem.practice.molesPractice}`);
  await closeTour(page);
  await page.getByTestId("tab-periods").click();
  const row = page.getByTestId("progress-row").filter({ hasText: p2.label });
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Unassign" })).toHaveCount(0);
});
