import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, settled, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// The practice page (docs/one-page-builder-design.md §12, step 9 of §16):
// 1. "New practice here" makes a draft and opens it, the name ready to type.
// 2. Skills: a skill short of questions is flagged and blocks assigning;
//    remove with Undo; order; every change saves on its own.
// 3. Settings: instructions, calculator, reference sheets, the grading rule.
// 4. Periods & dates: practice quick fill from Chemistry's school calendar
//    (from 23-school-calendar, which runs first), Grade locks, Assign;
//    then Periods & progress comes first.
// 5. The student sees the instructions; old links (edit) open the page.
// These change data, so they run in order.
const { chem } = seed;
const cls = `/classes/${chem.id}`;
const NAME = "Gas laws practice";

test.describe.configure({ mode: "serial" });
test.use({ timezoneId: "America/Los_Angeles", storageState: authFile("teacher") });

const tabs = (page: Page) => page.getByRole("tablist", { name: "Practice" });
const pad = (n: number) => String(n).padStart(2, "0");
/** `days` from now at `hour`:00, for a datetime-local field. */
function local(days: number, hour: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}
let practiceUrl = "";

test("1. + Add to unit → New practice here: a draft with its name selected, Skills first", async ({ page }) => {
  await page.goto(`${cls}/units`);
  await closeTour(page);
  const gases = unit(page, "Unit 3: Gases");
  await gases.locator("summary", { hasText: "+ Add to unit" }).click();
  await gases.getByRole("menuitem", { name: "New practice here" }).click();
  // The first visit compiles the page in dev: allow for it.
  await expect(page).toHaveURL(new RegExp(`${cls}/practice/[0-9a-f-]{36}(\\?new=1)?$`), { timeout: 90_000 });
  practiceUrl = new URL(page.url()).pathname;
  const name = page.getByTestId("practice-name");
  await expect(name).toHaveValue("Untitled practice");
  await expect(name).toBeFocused();
  await page.keyboard.type(NAME);
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await expect(page.getByTestId("practice-status")).toHaveText("Draft");
  await expect(tabs(page).getByRole("tab")).toHaveText([/^1Skills/, /Settings/, /^3Periods & dates/]);
  await expect(page.getByTestId("tab-skills-status")).toHaveText(/No skills yet/);
  await expect(page.getByTestId("tab-periods-status")).toHaveText(/Not assigned yet/);
  await expect(page.getByText("Add a skill to try it")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("practice-name")).toHaveValue(NAME);
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link", { name: "Unit 3: Gases" })).toBeVisible();
});

test("2. Skills: a short skill is flagged and blocks assigning; remove with Undo; order saves", async ({ page }) => {
  await page.goto(practiceUrl);
  const skills = page.getByTestId("practice-skills");
  await skills.getByTestId("skill-search").fill("gas");
  await skills.getByRole("button", { name: "Add Gas laws" }).click();
  const chosen = skills.getByTestId("chosen-skill");
  await expect(chosen).toHaveCount(1);
  await expect(chosen.first().getByTestId("skill-short")).toHaveText("6 of 10 questions needed");
  await expect(chosen.first().getByRole("link", { name: "+ Add 4 questions" })).toHaveAttribute("href", new RegExp(`/skills/${chem.skills.gasLaws}/questions/new$`));
  await expect(page.getByTestId("tab-skills-status")).toHaveText(/1 skill · 1 needs questions/);
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  await page.getByTestId("tab-periods").click();
  const blockers = page.getByTestId("blockers");
  await expect(blockers).toContainText("Gas laws needs 4 more questions before you can assign this practice.");
  await expect(page.getByTestId("assign-button")).toBeDisabled();
  await blockers.getByRole("button", { name: "Go to Skills" }).click();
  await expect(page.getByTestId("panel-skills")).toBeVisible();

  // Remove, Undo, remove again.
  await skills.getByRole("button", { name: "Remove Gas laws" }).click();
  await expect(chosen).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(chosen).toHaveCount(1);
  await skills.getByRole("button", { name: "Remove Gas laws" }).click();
  await expect(chosen).toHaveCount(0);

  await skills.getByTestId("skill-search").fill("");
  await skills.getByRole("button", { name: "Add Molar mass" }).click();
  await skills.getByRole("button", { name: "Add Mole conversions" }).click();
  await skills.getByRole("button", { name: "Move Molar mass down" }).click();
  await expect(chosen).toHaveText([/Mole conversions/, /Molar mass/]);
  await expect(page.getByTestId("tab-skills-status")).toHaveText(/2 skills$/);
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("chosen-skill")).toHaveText([/Mole conversions/, /Molar mass/]);
  await expect(page.getByRole("link", { name: "Try it as a student" })).toBeVisible();
});

test("3. Settings: instructions, calculator and sheets save on their own", async ({ page }) => {
  await page.goto(`${practiceUrl}?tab=settings`);
  const panel = page.getByTestId("practice-settings");
  await expect(panel.getByTestId("grading-rule")).toContainText("The grade is the best score each student reaches by Due: the average of the skills");
  await expect(panel.getByTestId("how-practice-works")).toContainText("Unlimited rounds");
  const box = panel.getByTestId("instructions-editor").locator("[contenteditable]");
  // Typing only works once the page is awake.
  await expect(box).toBeEditable();
  await box.click();
  await expect(box).toBeFocused();
  await page.keyboard.type("Use the periodic table for molar masses.");
  await expect(box).toHaveText("Use the periodic table for molar masses.");
  await panel.getByTestId("calculator").getByRole("radio", { name: "Scientific" }).check();
  await expect(panel.getByTestId("calculator").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await panel.getByTestId("sheets").getByRole("checkbox", { name: "Periodic table" }).check();
  await expect(panel.getByTestId("sheets").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("tab-settings-status")).toContainText("Calculator: Scientific");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("instructions-editor")).toContainText("Use the periodic table for molar masses.");
  await expect(page.getByTestId("calculator").getByRole("radio", { name: "Scientific" })).toBeChecked();
  await expect(page.getByTestId("sheets").getByRole("checkbox", { name: "Periodic table" })).toBeChecked();
  await expect(page.getByTestId("defaults-bar")).toBeVisible();
});

test("4. Periods & dates: quick fill (or typed), Grade locks, Assign; then Periods & progress first", async ({ page }) => {
  await page.goto(`${practiceUrl}?tab=periods`);
  const planner = page.getByTestId("assign-planner");
  await expect(page.getByTestId("blockers")).toHaveCount(0);
  // Only Period 2 (earlier specs may have added other periods to this class).
  await expect(planner.getByRole("checkbox", { name: "Period 5", exact: true })).toBeVisible();
  await expect(planner.getByTestId("assign-period").and(page.locator(":checked"))).toHaveCount(0);
  await planner.getByRole("checkbox", { name: "Period 2", exact: true }).check();
  await expect(planner.getByTestId("assign-period").and(page.locator(":checked"))).toHaveCount(1);
  // Chemistry has a school calendar by now (23 runs first, in the same lane:
  // e2e/lanes.mjs), so quick fill must be offered. It used to fall back to
  // typing the date when it wasn't, which hid the missing calendar.
  await expect(page.getByTestId("quick-fill")).toBeVisible();
  await planner.getByRole("button", { name: "Due next class" }).click();
  await expect(planner.getByTestId("school-time").first()).toBeVisible();
  await expect(planner.getByTestId("assign-summary")).toContainText("Due at the start of class on");
  await planner.getByRole("button", { name: "Due in 2 classes" }).click();
  await expect(planner.getByTestId("school-time").first()).toBeVisible();
  // Well after Due: over a school break, "Due in 2 classes" can be weeks away, and a grade can't lock before it's due.
  await planner.getByLabel("Grade locks, Period 2").fill(local(45, 15));
  await expect(planner.getByRole("radio", { name: "Students can keep practicing (grade stays the same)" })).toBeChecked();
  await settled(page);
  await planner.getByTestId("assign-button").click();
  await acceptConfirm(page, "Open to Period 2 now? Students can start right away.");
  await expect(page.getByText("Assigned to 1 period")).toBeVisible();

  await expect(page.getByTestId("practice-status")).toHaveText("Assigned · 1 period");
  await expect(tabs(page).getByRole("tab")).toHaveText([/Periods & progress/, /Skills/, /Settings/]);
  const row = page.getByTestId("progress-row").filter({ hasText: "Period 2" });
  await expect(row).toBeVisible();
  await expect(row.getByTestId("due-status")).toContainText("Grade locks");
  await expect(row.getByTestId("progress-text")).toContainText("not started");
  await expect(page.getByTestId("header-progress")).toBeVisible();
  // Grade locks waits for a click, and so does what happens after it.
  const lockAt = row.getByLabel("Grade locks, Period 2", { exact: true });
  await lockAt.fill(local(46, 15));
  await expect(row.getByTestId("dates-waiting")).toContainText("Period 2’s grade still locks");
  await row.getByTestId("dates-waiting").getByRole("button", { name: "Cancel" }).click();
  await expect(lockAt).toHaveValue(local(45, 15));
  await lockAt.fill(local(46, 15));
  await row.getByRole("button", { name: /^Lock Period 2’s grade / }).click();
  await expect(row.getByTestId("dates-waiting")).toHaveCount(0);
  await row.getByLabel("After the grade locks, Period 2").selectOption("closed");
  await row.getByRole("button", { name: "Close Period 2 when the grade locks" }).click();
  await expect(row.getByTestId("dates-waiting")).toHaveCount(0);
  await row.getByLabel("After the grade locks, Period 2").selectOption("practice");
  await row.getByRole("button", { name: "Let Period 2 keep practicing" }).click();
  await expect(row.getByTestId("dates-waiting")).toHaveCount(0);
  await page.reload();
  await expect(lockAt).toHaveValue(local(46, 15));
  await expect(row.getByLabel("After the grade locks, Period 2")).toHaveValue("practice");
  // Period 3 and Period 5 are still there to assign.
  await expect(page.getByTestId("assign-planner")).toContainText("Assign to more periods");
  // The skills can still change; only ready skills can be added now.
  await page.getByTestId("tab-skills").click();
  await page.getByTestId("skill-search").fill("gas");
  await expect(page.getByRole("button", { name: "Add Gas laws" })).toBeDisabled();
});

test("5. the student sees the instructions and the tools; old links open the page", async ({ browser, page }) => {
  await page.goto(`${practiceUrl}/edit`);
  await expect(page).toHaveURL(`${practiceUrl}?tab=settings`);
  await expect(page.getByTestId("panel-settings")).toBeVisible();

  const context = await browser.newContext({ storageState: authFile("student"), timezoneId: "America/Los_Angeles" });
  const student = await context.newPage();
  await student.goto("/");
  await closeTour(student);
  await student.getByRole("link", { name: new RegExp(NAME) }).filter({ visible: true }).first().click();
  await expect(student.getByTestId("practice-instructions")).toContainText("Use the periodic table for molar masses.");
  await expect(student.getByTestId("grade-locked")).toHaveCount(0);
  await expect(student.locator("body")).not.toContainText(/master/i);
  // Practicing: the practice's tools (step 8), the scientific calculator and the periodic table.
  await student.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(student).toHaveURL(/\/attempts\//);
  await closeTour(student);
  await student.getByRole("button", { name: "Start run" }).click();
  await student.getByTestId("calculator-button").click();
  await expect(student.getByTestId("calculator")).toHaveAttribute("data-kind", "scientific");
  await student.getByTestId("calculator-input").fill("2^10");
  await student.getByTestId("calculator-input").press("Enter");
  await expect(student.getByTestId("calculator-result")).toHaveText("= 1024");
  await student.getByTestId("reference-button").click();
  await expect(student.getByRole("dialog", { name: "Periodic table" })).toBeVisible();
  await context.close();
});
