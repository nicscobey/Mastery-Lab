import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, unit, unitMenu } from "./helpers";
import { authFile, seed } from "./seed-data";

// Show / hide from the Units list (docs/units-page-design.md §1–§2, U1). In
// its own unit per browser, so Chromium and WebKit don't meet:
// 1. A new resource and a new lab start hidden (faded, "Hidden from
//    students", one eye). The resource's eye shows it at once, with Undo.
// 2. The lab's eye opens the panel: All 3 periods now; Only some periods
//    gives "Only P2"; hiding asks nothing when nobody started.
// 3. An assessment with no questions can't be shown: the panel says why and
//    links to the fix.
// 4. The unit's eye hides the unit: the student (Period 2) sees none of it;
//    shown again, they see what's shown. "See as a student" agrees.
// 5. Select: Space on a row starts it; shift-click ticks a range; Hide
//    hides them; Done leaves.
// Lane b, last.
const { chem } = seed;
const units = `/classes/${chem.id}/units`;
const LAB = "Acid–base titration";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

const unitName = (browserName: string) => `Show and hide ${browserName}`;
const notesName = (browserName: string) => `Visibility notes ${browserName}`;
const row = (page: Page, browserName: string, name: string) =>
  unit(page, unitName(browserName)).getByTestId("unit-row").filter({ has: page.getByRole("link", { name, exact: true }) });

/** The test's unit, opened (a unit after the current one starts closed). */
async function openHere(page: Page, browserName: string) {
  const here = unit(page, unitName(browserName));
  const toggle = here.getByRole("button", { name: unitName(browserName), exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return here;
}

async function asStudent(page: Page) {
  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  return { student: await context.newPage(), context };
}

/** "See as a student", moved to Period 2 (the seed student's). */
async function seePeriodTwo(page: Page) {
  await page.getByTestId("see-as-student").click();
  const bar = page.getByTestId("student-view-bar");
  await expect(bar).toContainText("Test student in");
  if (!(await bar.innerText()).includes("Test student in Period 2")) {
    await bar.locator("summary", { hasText: "Switch period" }).click();
    await bar.getByRole("button", { name: "Period 2", exact: true }).click();
  }
  await expect(bar).toContainText("Test student in Period 2");
}

async function leaveStudentView(page: Page) {
  await page.getByTestId("student-view-bar").getByRole("button", { name: "Leave student view" }).click();
  await expect(page.getByTestId("student-view")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${units}(\\?.*)?$`));
}

test("1. new items start hidden; a resource's eye shows it at once, with Undo", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill(unitName(browserName));
  await page.getByRole("button", { name: "Add unit" }).click();
  const here = unit(page, unitName(browserName));
  await expect(here).toBeVisible();
  // A new unit is shown (its items start hidden).
  await expect(here.getByRole("button", { name: "Unit shown to students. Click to hide." })).toBeVisible();

  // A resource here: it opens; name it and come back.
  await here.getByText("+ Add to unit").click();
  await here.getByTestId("new-resource").click();
  await expect(page).toHaveURL(/\/resources\/[0-9a-f-]{36}\?new=1$/);
  await page.getByTestId("resource-title").fill(notesName(browserName));
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.goto(units);
  await openHere(page, browserName);

  const notes = row(page, browserName, notesName(browserName));
  await expect(notes).toContainText("Hidden from students");
  await expect(notes).toHaveAttribute("data-hidden", "");
  const eye = notes.getByRole("button", { name: "Hidden from students. Click to show." });
  await expect(eye).toHaveAttribute("title", "Hidden from students. Click to show.");
  await eye.click();
  const toast = page.getByTestId("toast");
  await expect(toast).toContainText("Shown to students");
  await expect(notes).not.toContainText("Hidden from students");
  await expect(notes.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
  // Undo hides it again; the eye shows it once more.
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(notes).toContainText("Hidden from students");
  await notes.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await expect(notes.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
});

test("2. graded work: the panel shows it to all periods, or only some; hiding asks nothing when nobody started", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  const here = await openHere(page, browserName);
  await here.getByText("+ Add to unit").click();
  await page.getByRole("button", { name: /^Lab here/ }).click();
  const picker = page.getByTestId("lab-picker");
  await picker.getByTestId("lab-picker-card").filter({ hasText: LAB }).getByTestId("lab-picker-add").click();
  await expect(picker).toBeHidden();

  const lab = row(page, browserName, LAB);
  await expect(lab).toContainText("Hidden from students");
  await lab.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  const panel = page.getByTestId("show-panel");
  await expect(panel.getByRole("heading", { name: `Show ${LAB}` })).toBeVisible();
  await expect(panel.getByRole("radio", { name: "All 3 periods, now" })).toBeChecked();
  await panel.getByRole("button", { name: "Show to 3 periods" }).click();
  await expect(panel).toBeHidden();
  await expect(lab).not.toContainText("Hidden from students");
  await expect(lab.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();

  // Hide (nobody started: no question), then show to Period 2 only.
  await lab.getByRole("button", { name: "Shown to students. Click to hide." }).click();
  await expect(page.getByTestId("toast")).toContainText("Hidden from students");
  await expect(lab).toContainText("Hidden from students");
  await lab.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await panel.getByRole("radio", { name: "Only some periods…" }).check();
  await panel.getByRole("checkbox", { name: "Period 2" }).check();
  await panel.getByRole("button", { name: "Show to 1 period" }).click();
  await expect(lab).toContainText("Only P2");
  await expect(lab.getByRole("button", { name: /^Shown to only P2\. Click to hide\.$/ })).toBeVisible();
  // ⋯ → Show to other periods…: the rest.
  await lab.getByLabel(`More for ${LAB}`).click();
  await lab.getByRole("menuitem", { name: "Show to other periods…" }).click();
  await expect(panel.getByRole("radio", { name: "All 2 periods, now" })).toBeChecked();
  await panel.getByRole("button", { name: "Show to 2 periods" }).click();
  await expect(lab).not.toContainText("Only P2");
});

test("3. an assessment with no questions can't be shown yet: the panel says why and links to the fix", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  const here = unit(page, unitName(browserName));
  await here.getByText("+ Add to unit").click();
  await here.getByTestId("new-assessment").click();
  await expect(page).toHaveURL(/\/tests\/[0-9a-f-]{36}/);
  await page.goto(units);
  await openHere(page, browserName);
  const quiz = unit(page, unitName(browserName)).getByTestId("unit-row").filter({ hasText: "Assessment" });
  await expect(quiz).toContainText("Hidden from students");
  await quiz.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  const panel = page.getByTestId("show-panel");
  await expect(panel.getByTestId("cant-show")).toContainText("It has no questions yet.");
  await expect(panel.getByRole("link", { name: "Add questions" })).toHaveAttribute("href", /\/tests\/[0-9a-f-]{36}/);
  await expect(panel.getByRole("button", { name: /Show to/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel).toBeHidden();
});

test("4. the unit's eye: hidden, the student sees none of it; shown, they see what's shown; See as a student agrees", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  const here = unit(page, unitName(browserName));
  await here.getByRole("button", { name: "Unit shown to students. Click to hide." }).click();
  await expect(here).toContainText("Hidden from students");
  await expect(page.getByTestId("toast")).toContainText("Unit hidden from students");

  const { student, context } = await asStudent(page);
  await student.goto(`/classes/${chem.id}/work`);
  // On the page itself: the closed News list names it too.
  await expect(student.getByRole("main").getByText("Moles practice").first()).toBeVisible();
  await expect(student.getByText(unitName(browserName))).toHaveCount(0);
  await expect(student.getByText(notesName(browserName))).toHaveCount(0);

  // See as a student, Period 2: the same.
  await seePeriodTwo(page);
  await expect(page.getByRole("main").getByText("Moles practice").first()).toBeVisible();
  await expect(page.getByText(unitName(browserName))).toHaveCount(0);
  await leaveStudentView(page);

  // Shown again, from the panel: now.
  await unit(page, unitName(browserName)).getByRole("button", { name: "Unit hidden from students. Click to show." }).click();
  const unitPanel = page.getByTestId("unit-show-panel");
  await expect(unitPanel.getByRole("radio", { name: "Now" })).toBeChecked();
  await unitPanel.getByRole("button", { name: "Show unit" }).click();
  await expect(unit(page, unitName(browserName)).getByRole("button", { name: "Unit shown to students. Click to hide." })).toBeVisible();

  await student.reload();
  await expect(student.getByText(unitName(browserName))).toBeVisible();
  await student.getByText(unitName(browserName)).click();
  await expect(student.getByRole("link", { name: notesName(browserName) })).toBeVisible();
  await context.close();

  await seePeriodTwo(page);
  await expect(page.getByText(unitName(browserName))).toBeVisible();
  await leaveStudentView(page);
});

test("5. Select: Space on a row, shift-click a range, Hide them; the unit ⋯ shows everything again", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  await openHere(page, browserName);
  const notes = row(page, browserName, notesName(browserName));
  const lab = row(page, browserName, LAB);
  await notes.focus();
  await page.keyboard.press("Space");
  const bar = page.getByRole("region", { name: "Selected items" });
  await expect(bar).toContainText("1 selected");
  await expect(notes.getByRole("checkbox", { name: `Select ${notesName(browserName)}` })).toBeChecked();
  // Shift-click the lab: the range between them (the resource, the lab, and
  // the assessment if it's between) is ticked.
  await lab.getByRole("checkbox", { name: `Select ${LAB}` }).click({ modifiers: ["Shift"] });
  await expect(lab.getByRole("checkbox", { name: `Select ${LAB}` })).toBeChecked();
  await expect(bar).toContainText(/[23] selected/);
  await bar.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText(/items hidden from students/);
  await expect(notes).toContainText("Hidden from students");
  await expect(lab).toContainText("Hidden from students");
  await bar.getByRole("button", { name: "Done" }).click();
  await expect(bar).toBeHidden();
  await expect(notes.getByRole("checkbox")).toHaveCount(0);

  // The unit ⋯: Show the unit and everything in it (the assessment with no questions is named, the rest shown).
  await unitMenu(page, unitName(browserName), "Show the unit and everything in it");
  await acceptConfirm(page, /^Show Show and hide .+ and everything in it to all 3 periods, now\?/);
  await expect(page.getByRole("alert").filter({ hasText: "The unit is shown." })).toContainText("Shown: 2 of 3. Add at least one question first.");
  await expect(notes).not.toContainText("Hidden from students");
  await expect(lab).not.toContainText("Hidden from students");
});
