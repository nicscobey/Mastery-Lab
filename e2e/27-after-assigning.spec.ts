import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, resultsRow } from "./helpers";
import { authFile, seed } from "./seed-data";

// The assessment page after assigning (docs/one-page-builder-design.md §6,
// step 5 of §16): Periods & results first, each period's next step, the
// header's primary slot, the locked Questions card, More ▾ › Duplicate,
// Duplicate to edit and Shift all dates. The assessments come from
// e2e/assessment-fixture.mjs; these tests change data, so they run in order.
const { chem } = seed;
const [p2, p3] = chem.periods;
const cls = `/classes/${chem.id}`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

type Made = { unit: string; test: string; assignments: string[] };
function makeAssessment(title: string, options: object): Made {
  const args = [path.join(__dirname, "assessment-fixture.mjs"), chem.id, title, "2", JSON.stringify(options)];
  return JSON.parse(execFileSync("node", args, { encoding: "utf8" }));
}

const tabs = (page: Page) => page.getByRole("tablist", { name: "Assessment" });

let made: Made;

test("Periods & results first: each period's stage and next step; the header says where it's live", async ({ page }) => {
  // Period 2 closed half an hour ago with scores released by hand (the signed-in student submitted);
  // Period 3 is open with Lena working.
  made = makeAssessment("Results table quiz", {
    // The students joined when the seed ran: before Period 2's close.
    backdateJoins: [p2.id],
    periods: [
      { classId: p2.id, opensMinutes: -90, dueMinutes: -30, release: "manual" },
      { classId: p3.id, opensMinutes: -10, dueMinutes: 60, release: "on_submit" },
    ],
    work: [
      { period: 0, studentId: seed.studentId, submit: true },
      { period: 1, studentId: seed.students.lena.id, submit: false },
    ],
  });
  await page.goto(`${cls}/tests/${made.test}`);
  await closeTour(page);

  // Assigned: the tabs start with Periods & results, without step numbers.
  await expect(tabs(page).getByRole("tab")).toHaveText([/^\d?Periods & results/, /^\d?Questions/, /^\d?Settings/]);
  await expect(tabs(page).getByRole("tab", { name: /Periods & results/ })).toHaveAttribute("aria-selected", "true");

  // The header's primary slot: live in Period 3.
  const live = page.getByTestId("header-live");
  await expect(live).toHaveText(`Live now in ${p3.label}`);
  await expect(live).toHaveAttribute("href", new RegExp(`/tests/${made.test}/live\\?period=${p3.id}$`));
  await expect(page.getByTestId("header-assign")).toHaveCount(0);

  const row2 = resultsRow(page, p2.label);
  const row3 = resultsRow(page, p3.label);
  await expect(row2.getByTestId("results-stage")).toHaveText("Closed");
  await expect(row2.getByTestId("next-step")).toHaveText("Release scores");
  await expect(row2.getByTestId("results-counts")).toContainText("1 submitted");
  await expect(row3.getByTestId("results-stage")).toHaveText("Live now");
  await expect(row3.getByTestId("open-live-view")).toBeVisible();
  await expect(row3.getByTestId("results-counts")).toContainText("1 in progress");
  // Results stays a click away while it's live.
  await expect(row3.getByRole("link", { name: "Results" })).toHaveAttribute("href", new RegExp(`/periods/${p3.id}$`));

  // Release scores: the next step becomes Results.
  await row2.getByRole("button", { name: "Release scores" }).click();
  await acceptConfirm(page, /^Release results in /);
  await expect(row2.getByTestId("results-stage")).toHaveText("Scores released");
  await expect(row2.getByTestId("next-step")).toHaveText("Results");

  // Edit dates goes to that period's row below.
  await row3.getByTestId("edit-dates").click();
  await expect(page).toHaveURL(new RegExp(`#period-${made.assignments[1]}$`));
  await expect(page.locator(`#period-${made.assignments[1]}`)).toBeInViewport();
});

test("locked Questions card: View questions, and Duplicate to edit makes an editable draft", async ({ page }) => {
  await page.goto(`${cls}/tests/${made.test}`);
  const card = page.getByTestId("locked-questions");
  await expect(card).toContainText("Questions · 2 questions, 2 points");
  await expect(card).toContainText("Locked: students have started");
  // The page-wide locked note gives way to the card on this tab.
  await expect(page.getByTestId("locked-note")).toHaveCount(0);
  await card.getByRole("button", { name: "View questions" }).click();
  await expect(tabs(page).getByRole("tab", { name: /Questions/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("locked-note")).toBeVisible();

  await tabs(page).getByRole("tab", { name: /Periods & results/ }).click();
  await card.getByRole("button", { name: "Duplicate to edit" }).click();
  // The page we came from can stay in the page, hidden, after the move.
  await expect(page.getByTestId("assessment-name").filter({ visible: true })).toHaveValue("Copy of Results table quiz");
  await expect(page.getByTestId("assessment-status").filter({ visible: true })).toHaveText("Draft");
  await expect(page).not.toHaveURL(new RegExp(made.test));
  // A draft again: Questions first, numbered, nothing locked, the same questions.
  await expect(tabs(page).filter({ visible: true }).getByRole("tab")).toHaveText([/^\d?Questions/, /^\d?Settings/, /^3Periods & dates/]);
  await expect(page.getByTestId("tab-questions-status").filter({ visible: true })).toContainText("2 questions · 2 points");
  await expect(page.getByTestId("locked-note").filter({ visible: true })).toHaveCount(0);
});

test("More ▾ › Duplicate; Shift all dates moves every open period later", async ({ page }) => {
  const shift = makeAssessment("Shift quiz", {
    periods: [{ classId: p2.id, opensMinutes: 60 * 24, dueMinutes: 60 * 48, release: "on_submit" }],
  });
  await page.goto(`${cls}/tests/${shift.test}`);
  const row = resultsRow(page, p2.label);
  await expect(row.getByTestId("results-stage")).toHaveText(/^Opens /);
  await expect(row.getByTestId("next-step")).toHaveText("Edit settings");
  // Nothing live, nobody to help, every period not assigned yet can still be: Assign….
  await expect(page.getByTestId("header-assign")).toBeVisible();

  const due = page.getByTestId("test-period-row").filter({ hasText: p2.label }).getByLabel(`Due, ${p2.label}`, { exact: true });
  const before = await due.inputValue();
  await page.getByTestId("shift-dates").click();
  await page.getByLabel("Move every period that hasn’t closed").fill("2");
  await page.getByTestId("shift-dates-apply").click();
  await expect(page.getByTestId("shift-dates-done")).toHaveText("✓ Moved 1 period.");
  // The row shows the new Due once the page has refreshed.
  await expect.poll(async () => Date.parse(await due.inputValue()) - Date.parse(before)).toBe(2 * 86_400_000);

  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByTestId("more-menu").getByRole("button", { name: "Duplicate" }).click();
  // The page we came from can stay in the page, hidden, after the move.
  await expect(page.getByTestId("assessment-name").filter({ visible: true })).toHaveValue("Copy of Shift quiz");
});

test("phone width: the results table scrolls inside its box", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${cls}/tests/${made.test}`);
  await expect(page.getByTestId("periods-results")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
