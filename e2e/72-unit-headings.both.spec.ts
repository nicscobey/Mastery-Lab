import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, unit, unitMenu } from "./helpers";
import { authFile, seed } from "./seed-data";

// Headings and Text in a unit's list, and the unit overview
// (docs/units-page-design.md §2, U2). In its own unit per browser, so
// Chromium and WebKit don't meet:
// 1. The teacher adds a heading (typed in place), gives it dates (the wrong
//    order says what to do), adds a Text with bold words, puts a second
//    heading between them with the "+" between rows, renames the first in
//    place, and writes an overview. Everything starts hidden; it all stays
//    after a reload.
// 2. Shown with their eyes, the student (Period 2) sees the heading with its
//    dates, the text with its bold words, and the overview, in the list's
//    order; the hidden heading never reaches them. Removing the text takes it
//    away for both.
// Lane b, after 70.
const { chem } = seed;
const units = `/classes/${chem.id}/units`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

const unitName = (browserName: string) => `Headings ${browserName}`;
const rows = (page: Page, browserName: string) => unit(page, unitName(browserName)).getByTestId("unit-row");
const headingRow = (page: Page, browserName: string, title: string) =>
  rows(page, browserName).filter({ has: page.locator(`[data-testid="heading-title"][value="${title}"]`) });

/** The test's unit, opened (a unit after the current one starts closed). */
async function openHere(page: Page, browserName: string) {
  const here = unit(page, unitName(browserName));
  const toggle = here.getByRole("button", { name: unitName(browserName), exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return here;
}

test("1. a heading typed in place, its dates, a Text, a heading between rows, an overview; all hidden at first", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill(unitName(browserName));
  await page.getByRole("button", { name: "Add unit" }).click();
  const here = await openHere(page, browserName);
  await expect(here).toContainText("Nothing here yet. Add a heading, or add work from + Add to unit.");

  // + Add to unit is in three groups; Heading is under Organize.
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await expect(here.getByText("Organize", { exact: true })).toBeVisible();
  await expect(here.getByText("Things to read or watch", { exact: true })).toBeVisible();
  await expect(here.getByText("Work students do", { exact: true })).toBeVisible();
  await here.getByTestId("add-heading-here").click();
  await here.getByLabel("New heading").fill("Week 1");
  await page.keyboard.press("Enter");
  const week = headingRow(page, browserName, "Week 1");
  await expect(week).toHaveAttribute("data-kind", "heading");
  await expect(week).toHaveAttribute("data-hidden", "");
  await expect(week).toContainText("Hidden from students");

  // Dates: the wrong order says what to do; then a week.
  await week.getByLabel("More for Week 1").click();
  await page.getByRole("menuitem", { name: "Add dates" }).click();
  const dates = week.getByTestId("heading-dates");
  await dates.getByLabel("Starts").fill("2027-01-08");
  await dates.getByLabel("Ends").fill("2027-01-04");
  await expect(dates.getByRole("alert")).toHaveText("The end date is before the start date. Pick a later end date.");
  await dates.getByLabel("Starts").fill("2027-01-04");
  await dates.getByLabel("Ends").fill("2027-01-08");
  await expect(dates.getByTestId("note-save")).toHaveAttribute("data-state", "saved");
  await dates.getByRole("button", { name: "Done" }).click();
  await expect(week.getByTestId("heading-dates-text")).toHaveText("Mon Jan 4 – Fri Jan 8");

  // A Text at the end, with bold words.
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-text-here").click();
  const box = here.getByTestId("new-text-box-box");
  await box.click();
  await page.keyboard.type(`Bring a `);
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("calculator");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type(` every day (${browserName}).`);
  await here.getByRole("button", { name: "Add text" }).click();
  const text = rows(page, browserName).filter({ hasText: `every day (${browserName})` });
  await expect(text).toHaveAttribute("data-kind", "text");
  await expect(text.getByTestId("note-text").locator("strong")).toHaveText("calculator");
  await expect(text).toContainText("Hidden from students");
  // Its eye and ⋯ sit on the row's first line, not on a line of their own
  // below "Edit" (Dec 21 hand test, bug 4).
  const tag = (await text.locator("span").first().boundingBox())!;
  const menu = (await text.locator("summary", { hasText: "⋯" }).first().boundingBox())!;
  expect(Math.abs(menu.y + menu.height / 2 - (tag.y + tag.height / 2))).toBeLessThan(16);

  // The "+" after Week 1: a heading between them.
  await page.getByLabel("Add a heading or text after Week 1").click();
  await page.getByRole("menuitem", { name: "Heading here" }).click();
  await here.getByLabel("New heading").fill("Lab days");
  await here.getByRole("button", { name: "Add heading" }).click();
  await expect(headingRow(page, browserName, "Lab days")).toBeVisible();
  await expect(rows(page, browserName)).toHaveCount(3);
  await expect(rows(page, browserName).nth(1)).toHaveAttribute("data-kind", "heading");
  await expect(rows(page, browserName).nth(1).getByTestId("heading-title")).toHaveValue("Lab days");

  // Renamed in place.
  const title = week.getByTestId("heading-title");
  await title.fill("Week one");
  await page.keyboard.press("Enter");
  await expect(rows(page, browserName).first().getByTestId("note-save")).toHaveAttribute("data-state", "saved");

  // The overview, from the unit's ⋯ menu.
  await unitMenu(page, unitName(browserName), "Write an overview");
  const overview = here.getByTestId("unit-overview-box-box");
  await overview.click();
  await page.keyboard.type(`Moles and molar mass, ${browserName}.`);
  await here.getByTestId("unit-overview-editor").getByRole("button", { name: "Done" }).click();
  await expect(here.getByTestId("unit-overview")).toContainText(`Moles and molar mass, ${browserName}.`);

  // All of it stays.
  await page.reload();
  await openHere(page, browserName);
  await expect(rows(page, browserName)).toHaveCount(3);
  await expect(rows(page, browserName).first().getByTestId("heading-title")).toHaveValue("Week one");
  await expect(rows(page, browserName).first().getByTestId("heading-dates-text")).toHaveText("Mon Jan 4 – Fri Jan 8");
  await expect(rows(page, browserName).nth(2).getByTestId("note-text").locator("strong")).toHaveText("calculator");
  await expect(unit(page, unitName(browserName)).getByTestId("unit-overview")).toContainText(`Moles and molar mass, ${browserName}.`);
});

test("2. shown with their eyes, the student sees the heading, its dates, the text and the overview; never the hidden heading; Remove", async ({
  page,
  browserName,
}) => {
  await page.goto(units);
  await closeTour(page);
  await openHere(page, browserName);
  const week = headingRow(page, browserName, "Week one");
  await week.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await expect(week.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
  const text = rows(page, browserName).filter({ hasText: `every day (${browserName})` });
  await text.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await expect(text.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
  await expect(headingRow(page, browserName, "Lab days")).toContainText("Hidden from students");

  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  const student = await context.newPage();
  await student.goto(`/classes/${chem.id}/work`);
  await closeTour(student);
  const group = student.getByTestId("student-unit").filter({ hasText: unitName(browserName) });
  await expect(group).toBeVisible();
  if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
  await expect(group.getByTestId("unit-overview")).toContainText(`Moles and molar mass, ${browserName}.`);
  await expect(group.getByTestId("student-heading")).toHaveText("Week one · Mon Jan 4 – Fri Jan 8");
  await expect(group.getByTestId("student-text").locator("strong")).toHaveText("calculator");
  await expect(group.getByText("Lab days")).toHaveCount(0);

  // Remove the text: gone for both.
  await text.getByLabel(/^More for /).click();
  await page.getByRole("menuitem", { name: "Remove text" }).click();
  await acceptConfirm(page, "Remove this text? Students won't see it any more.");
  await expect(rows(page, browserName)).toHaveCount(2);
  await student.reload();
  const again = student.getByTestId("student-unit").filter({ hasText: unitName(browserName) });
  if ((await again.getAttribute("open")) === null) await again.locator("summary").click();
  await expect(again.getByTestId("student-heading")).toBeVisible();
  await expect(again.getByTestId("student-text")).toHaveCount(0);
  await context.close();
});
