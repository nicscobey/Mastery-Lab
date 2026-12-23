import { expect, test, type Page } from "@playwright/test";
import { closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// Week by week (docs/units-page-design.md §3, U5). In its own unit per
// browser, so Chromium and WebKit don't meet:
// 1. The teacher switches the Units tab to Week by week: a unit with no
//    headings is one row ("The whole unit") with its practice under
//    Homework and work due. In the test's unit, each heading starts a row
//    with its dates; a Text goes under In class and a Link under Read,
//    watch, use. The eye works on a day; dragging the link onto another day
//    moves it there; "+ Add a day" adds a heading. The view stays after a
//    reload (it's in the address).
// 2. "Students see units as: Week by week" in Class settings: the student
//    gets Week by week with no way to switch (not from the address either)
//    and sees the shown day with its dates, its text and its link; the
//    hidden day never reaches them. At phone width each column says what it
//    is. With "Let students switch views" on, they can switch to List and
//    back. Both settings go back to the defaults: only List.
// Lane b, after 75.
const { chem } = seed;
const units = `/classes/${chem.id}/units`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

const unitName = (browserName: string) => `Weeks ${browserName}`;
const listRows = (page: Page, browserName: string) => unit(page, unitName(browserName)).getByTestId("unit-row");
const weekRows = (page: Page, browserName: string) => unit(page, unitName(browserName)).getByTestId("week-row");
const day = (page: Page, browserName: string, title: string) =>
  weekRows(page, browserName).filter({ has: page.getByTestId("week-day-title").getByText(title, { exact: true }) });

async function openHere(page: Page, title: string) {
  const here = unit(page, title);
  const toggle = here.getByRole("button", { name: title, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return here;
}

test("1. the teacher's Week by week: rows from headings, three columns, eye, drag to a day, + Add a day", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);

  // The test's unit, built in List: Day one (dated), a Text, a Link, Day two.
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill(unitName(browserName));
  await page.getByRole("button", { name: "Add unit" }).click();
  const here = await openHere(page, unitName(browserName));
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-heading-here").click();
  await here.getByLabel("New heading").fill("Day one");
  await page.keyboard.press("Enter");
  await expect(listRows(page, browserName)).toHaveCount(1);
  const first = listRows(page, browserName).first();
  await first.getByLabel("More for Day one").click();
  await page.getByRole("menuitem", { name: "Add dates" }).click();
  const dates = first.getByTestId("heading-dates");
  await dates.getByLabel("Starts").fill("2027-02-01");
  await dates.getByLabel("Ends").fill("2027-02-01");
  await expect(dates.getByTestId("note-save")).toHaveAttribute("data-state", "saved");
  await dates.getByRole("button", { name: "Done" }).click();

  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-text-here").click();
  await here.getByTestId("new-text-box-box").click();
  await page.keyboard.type(`Goggles on (${browserName}).`);
  await here.getByRole("button", { name: "Add text" }).click();
  await expect(listRows(page, browserName)).toHaveCount(2);

  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-link-here").click();
  const form = here.getByTestId("add-link");
  await form.getByLabel("Web address").fill("phet.colorado.edu/en/simulations/gas-properties");
  await form.getByLabel("Title").fill(`Gas sim ${browserName}`);
  await form.getByRole("button", { name: "Add link" }).click();
  await expect(listRows(page, browserName)).toHaveCount(3);

  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-heading-here").click();
  await here.getByLabel("New heading").fill("Day two");
  await page.keyboard.press("Enter");
  await expect(listRows(page, browserName)).toHaveCount(4);

  // Week by week.
  const view = page.getByRole("group", { name: "View" });
  await view.getByRole("button", { name: "Week by week" }).click();
  await expect(view.getByRole("button", { name: "Week by week" })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/[?&]view=week/);
  await expect(listRows(page, browserName)).toHaveCount(0);

  // A unit with no headings: one row for the whole unit, its practice is work due.
  const moles = await openHere(page, "Unit 2: Moles");
  const whole = moles.getByTestId("week-row");
  await expect(whole).toHaveCount(1);
  await expect(whole.getByTestId("week-day-title")).toHaveText("The whole unit");
  await expect(whole.getByTestId("week-work")).toContainText("Moles practice");

  // The test's unit: two days, the text in class, the link to read.
  await expect(weekRows(page, browserName)).toHaveCount(2);
  const one = day(page, browserName, "Day one");
  await expect(one.getByTestId("week-day-dates")).toHaveText("Mon Feb 1");
  await expect(one.getByTestId("week-inClass")).toContainText(`Goggles on (${browserName}).`);
  await expect(one.getByTestId("week-read")).toContainText(`Gas sim ${browserName}`);
  await expect(one.getByTestId("week-work")).toContainText("—");
  const two = day(page, browserName, "Day two");
  await expect(two.getByTestId("week-read")).not.toContainText("Gas sim");

  // The eye on a day and on items, as in List.
  await one.getByTestId("week-day-title").locator("..").getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await expect(one.getByTestId("week-day-title").locator("..").getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
  for (const item of [one.getByTestId("week-item").filter({ hasText: "Goggles on" }), one.getByTestId("week-item").filter({ hasText: "Gas sim" })]) {
    await item.getByRole("button", { name: "Hidden from students. Click to show." }).click();
    await expect(item.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
  }
  await expect(two).toContainText("Hidden from students");

  // Drag the link onto Day two: it moves there, and back.
  await one.getByTestId("week-item").filter({ hasText: "Gas sim" }).dragTo(two);
  await expect(two.getByTestId("week-read")).toContainText(`Gas sim ${browserName}`);
  await expect(one.getByTestId("week-read")).not.toContainText("Gas sim");
  await two.getByTestId("week-item").filter({ hasText: "Gas sim" }).dragTo(one);
  await expect(one.getByTestId("week-read")).toContainText(`Gas sim ${browserName}`);
  await expect(two.getByTestId("week-read")).not.toContainText("Gas sim");

  // + Add a day: a heading at the end, its own row.
  await here.getByTestId("week-add-day").click();
  await here.getByLabel("New heading").fill("Day three");
  await page.keyboard.press("Enter");
  await expect(weekRows(page, browserName)).toHaveCount(3);
  await expect(weekRows(page, browserName).last().getByTestId("week-day-title")).toHaveText("Day three");

  // It stays: the view is in the address, the order in the unit.
  await expect(page).toHaveURL(/[?&]view=week/);
  await page.reload();
  await expect(page.getByRole("group", { name: "View" }).getByRole("button", { name: "Week by week" })).toHaveAttribute("aria-pressed", "true");
  await openHere(page, unitName(browserName));
  await expect(weekRows(page, browserName)).toHaveCount(3);
  await expect(day(page, browserName, "Day one").getByTestId("week-read")).toContainText(`Gas sim ${browserName}`);

  // Back to List: the same items in a list.
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List" }).click();
  await expect(listRows(page, browserName)).toHaveCount(5);
  await expect(page).not.toHaveURL(/view=week/);
});

test("2. Students see units as Week by week: the student gets it, sees only what's shown, switches only if allowed; back to List", async ({ page, browserName }) => {
  await page.goto(`/classes/${chem.id}/settings`);
  await closeTour(page);
  const setting = page.getByTestId("unit-view-setting");
  await expect(setting.getByRole("radio", { name: "List" })).toBeChecked();
  await expect(setting.getByRole("checkbox", { name: "Let students switch views" })).not.toBeChecked();
  await expect(setting).toContainText("Students only see List.");
  await setting.getByRole("radio", { name: "Week by week" }).check();
  await expect(setting.getByTestId("saved-check").first()).toHaveAttribute("data-visible", "true");
  await expect(setting).toContainText("Students only see Week by week.");
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("unit-view-setting").getByRole("radio", { name: "Week by week" })).toBeChecked({ timeout: 2_000 });
  }).toPass();

  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  const student = await context.newPage();
  try {
    // No switch, and asking for List in the address changes nothing.
    await student.goto(`/classes/${chem.id}/work?view=list`);
    await closeTour(student);
    const switcher = student.getByTestId("unit-view-switch");
    const group = student.getByTestId("student-unit").filter({ hasText: unitName(browserName) });
    if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
    const rows = group.getByTestId("student-week-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.getByTestId("student-week-day")).toHaveText("Day one");
    await expect(rows).toContainText("Mon Feb 1");
    await expect(rows.getByTestId("student-week-inClass")).toContainText(`Goggles on (${browserName}).`);
    const link = rows.getByTestId("student-week-read").getByRole("link", { name: `Gas sim ${browserName}` });
    await expect(link).toHaveAttribute("href", "https://phet.colorado.edu/en/simulations/gas-properties");
    await expect(group.getByText("Day two")).toHaveCount(0);
    await expect(group.getByText("Day three")).toHaveCount(0);

    // At phone width each column says what it is.
    await student.setViewportSize({ width: 390, height: 844 });
    await expect(rows.getByTestId("student-week-read").getByText("Read, watch, use")).toBeVisible();
    await expect(rows.getByTestId("student-week-work").getByText("Homework and work due")).toBeVisible();
    await student.setViewportSize({ width: 1280, height: 800 });

    await expect(switcher).toHaveCount(0);

    // The teacher lets students switch: to List and back.
    const allow = page.getByTestId("unit-view-setting").getByRole("checkbox", { name: "Let students switch views" });
    await allow.check();
    await expect(page.getByTestId("unit-view-setting").getByTestId("saved-check").last()).toHaveAttribute("data-visible", "true");
    await expect(page.getByTestId("unit-view-setting")).toContainText("Students start in Week by week and can change to List.");
    await expect(async () => {
      await page.reload();
      await expect(allow).toBeChecked({ timeout: 2_000 });
    }).toPass();
    await student.goto(`/classes/${chem.id}/work`);
    await expect(switcher.getByRole("link", { name: "Week by week" })).toHaveAttribute("aria-current", "page");
    await switcher.getByRole("link", { name: "List" }).click();
    await expect(student).toHaveURL(/view=list/);
    const listed = student.getByTestId("student-unit").filter({ hasText: unitName(browserName) }).filter({ visible: true });
    if ((await listed.getAttribute("open")) === null) await listed.locator("summary").click();
    await expect(listed.getByTestId("student-heading")).toHaveText("Day one · Mon Feb 1");
    await expect(listed.getByTestId("student-week")).toHaveCount(0);
    await student.getByTestId("unit-view-switch").filter({ visible: true }).getByRole("link", { name: "Week by week" }).click();
    await expect(student).toHaveURL(/view=week/);
    await expect(student.getByTestId("student-unit").filter({ visible: true }).filter({ hasText: unitName(browserName) }).getByTestId("student-week-row")).toHaveCount(1);

    // Back to the defaults: only List, even at an old Week by week address.
    await page.getByTestId("unit-view-setting").getByRole("radio", { name: "List" }).check();
    await expect(page.getByTestId("unit-view-setting").getByTestId("saved-check").first()).toHaveAttribute("data-visible", "true");
    await allow.uncheck();
    await expect(page.getByTestId("unit-view-setting").getByTestId("saved-check").last()).toHaveAttribute("data-visible", "true");
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("unit-view-setting").getByRole("radio", { name: "List" })).toBeChecked({ timeout: 2_000 });
      await expect(allow).not.toBeChecked({ timeout: 2_000 });
    }).toPass();
    await student.goto(`/classes/${chem.id}/work?view=week`);
    await expect(student.getByTestId("student-unit").filter({ visible: true }).filter({ hasText: unitName(browserName) })).toHaveCount(1);
    await expect(student.getByTestId("unit-view-switch")).toHaveCount(0);
    await expect(student.getByTestId("student-week")).toHaveCount(0);
  } finally {
    await context.close();
  }
});
