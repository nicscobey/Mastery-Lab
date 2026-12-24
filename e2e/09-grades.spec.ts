import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { card, closeTour, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 5: the Grades tab, Export CSV, and missing and inactive in Needs
// attention (docs/redesign-phase-5-plan.md). Uses the Earth Science class
// from the seed; the last tests clear flags, so they run in this order.
const { earth } = seed;
const { gia, mo, lee, ada, quinn } = earth.students;
const [e1, e4] = earth.periods;
const cls = `/classes/${earth.id}`;
const gradesUrl = `${cls}/grades`;

/** A gradebook row, found by the student's name. */
const row = (page: Page, name: string) =>
  page.getByTestId("grades-row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
const cells = (page: Page, name: string) => row(page, name).getByTestId("grades-cell-text");
const chips = (page: Page) => page.getByRole("group", { name: "Show period" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("the Grades tab: filters, columns in unit order, no Send to Canvas", async ({ page }) => {
    await page.goto(cls);
    const tabs = page.getByRole("navigation", { name: "Class" });
    await expect(tabs.getByRole("link")).toHaveText(["Dashboard", "Overview", "Units", "Materials", "Students", "Grades", "Syllabus", "Settings"]);
    await tabs.getByRole("link", { name: "Grades" }).click();
    await expect(page).toHaveURL(gradesUrl);
    await expect(tabs.getByRole("link", { name: "Grades" })).toHaveAttribute("aria-current", "page");

    await expect(chips(page).getByRole("link")).toHaveText(["All periods", "P1", "P4"]);
    await expect(page.getByRole("combobox", { name: "Unit" })).toHaveValue(earth.units.rocks);
    await expect(page.getByRole("checkbox", { name: "Only what counts for a grade" })).toBeChecked();
    await expect(page.getByRole("link", { name: "Export CSV" })).toBeVisible();
    await expect(page.getByText("Send to Canvas")).toHaveCount(0);

    // Graded practice only, in the unit's order. Due dates differ by period, so they're in each item's menu.
    await settled(page);
    const columns = page.getByTestId("grades-column");
    await expect(columns).toHaveCount(2);
    await expect(columns.nth(0)).toContainText("Rocks practice");
    await expect(columns.nth(1)).toContainText("Minerals practice");
    for (const i of [0, 1]) await expect(columns.nth(i)).not.toContainText(/due/i);
    await expect(page.getByRole("columnheader", { name: /Unit average/ })).toContainText("Scores you’ve shared, due or not.");

    // Grouped by period, by name within each.
    await expect(page.getByRole("rowheader", { name: e1.label })).toBeVisible();
    await expect(page.getByRole("rowheader", { name: e4.label })).toBeVisible();
    const names = await page.getByTestId("grades-row").getByRole("rowheader").allTextContents();
    expect(names).toEqual([ada.name, gia.name, lee.name, mo.name, quinn.name]);
  });

  test("cells in words: grade, Missing, Late, Proficient, skills, Not started; averages count graded work, due or not", async ({ page }) => {
    await page.goto(gradesUrl);
    await chips(page).getByRole("link", { name: "P1", exact: true }).click();
    await expect(page).toHaveURL(`${gradesUrl}?period=${e1.id}&unit=${earth.units.rocks}`);
    await settled(page);

    await expect(cells(page, ada.name)).toHaveText(["85%", "Not started"]);
    await expect(cells(page, gia.name)).toHaveText(["100%", "Proficient"]);
    await expect(cells(page, lee.name)).toHaveText(["0%", "15% so far"]);
    await expect(row(page, lee.name).getByTestId("grades-cell").nth(1)).toContainText("0 of 2 skills");
    await expect(row(page, lee.name).getByTestId("grades-cell").first()).toContainText("Late: 100%");
    await expect(cells(page, mo.name)).toHaveText(["0%Missing", "Not started"]);
    await expect(row(page, quinn.name)).toHaveCount(0);

    // Minerals isn't due yet: it counts only for Gia, who is proficient in all of it.
    await expect(row(page, ada.name).getByTestId("grades-average")).toHaveText("85%");
    await expect(row(page, gia.name).getByTestId("grades-average")).toHaveText("100%");
    await expect(row(page, lee.name).getByTestId("grades-average")).toHaveText("0%");
    await expect(row(page, mo.name).getByTestId("grades-average")).toHaveText("0%");

    // P1 average: (85 + 100 + 0 + 0) / 4.
    const average = page.getByTestId("grades-period-average");
    await expect(average).toHaveCount(1);
    await expect(average.getByRole("rowheader")).toHaveText("P1 average");
    await expect(average.getByRole("gridcell")).toHaveText([
      "46.3%",
      "46%2 of 4 proficient",
      "100%1 of 4 proficient",
      "46%",
    ]);
    await expect(page.getByText("Click a cell and type a score")).toBeVisible();
  });

  test("All periods: a row per period, then All periods; P4 isn't due yet", async ({ page }) => {
    await page.goto(gradesUrl);
    await settled(page);
    await expect(cells(page, quinn.name)).toHaveText(["Not started", "—"]);
    await expect(row(page, quinn.name).getByTestId("grades-average")).toHaveText("None yet");
    const averages = page.getByTestId("grades-period-average");
    await expect(averages.getByRole("rowheader")).toHaveText([`${e1.label}Average`, `${e4.label}Average`, "All periods"]);
    // Each period's average is in its bar, above its students; All periods is last.
    const order = await page
      .locator("tbody tr, tfoot tr")
      .evaluateAll((rows) => rows.map((r) => r.querySelector("th")?.textContent?.trim() ?? ""));
    expect(order).toEqual([`${e1.label}Average`, ada.name, gia.name, lee.name, mo.name, `${e4.label}Average`, quinn.name, "All periods"]);
    await expect(averages.nth(1).getByRole("gridcell").nth(1)).toHaveText("None yet0 of 1 proficient");
    await expect(averages.nth(2).getByRole("gridcell").nth(1)).toHaveText("46%2 of 5 proficient");
  });

  test("Only what counts off shows formative practice as No grade; the unit picker changes the columns", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await page.getByRole("checkbox", { name: "Only what counts for a grade" }).uncheck();
    await expect(page).toHaveURL(/all=1/);
    const columns = page.getByTestId("grades-column");
    await expect(columns).toHaveCount(3);
    await expect(columns.nth(2)).toContainText("Warm-up");
    await expect(columns.nth(2)).toContainText("No grade");
    await expect(cells(page, gia.name).nth(2)).toHaveText("Not started");
    // Formative practice never counts: averages unchanged.
    await expect(row(page, ada.name).getByTestId("grades-average")).toHaveText("85%");

    await page.getByRole("combobox", { name: "Unit" }).selectOption("all");
    await expect(page).toHaveURL(/unit=all/);
    // All units: the class grade is the one number.
    await expect(page.getByRole("columnheader", { name: /^Class grade/ })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /average/i })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Unit" }).selectOption({ label: "Unit 2: Water" });
    await expect(page.getByText("No practice, labs or tests in Unit 2: Water are assigned to Period 1 yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
  });

  test("a cell's details open that student's work on the practice", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await settled(page);
    await cells(page, mo.name).first().click();
    await page.keyboard.press("Space");
    await page.getByTestId("grade-panel").getByRole("link", { name: /^Open .* work$/ }).click();
    await expect(page).toHaveURL(`${cls}/practice/${earth.practice.rocksPractice}/periods/${e1.id}/students/${mo.id}`);
  });

  test("Export CSV: what's on screen, numbers, Missing as 0, the past-due average, counts", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Export CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      new RegExp(`^Earth Science ${seed.tag} - Period 1 - Unit 1 Rocks - grades \\d{4}-\\d{2}-\\d{2}\\.csv$`),
    );
    const text = readFileSync(await download.path(), "utf8").replace(/^﻿/, "");
    const lines = text.trim().split("\r\n");
    expect(lines).toEqual([
      "Student,Period,Class grade,Letter grade,Rocks practice,Minerals practice,Unit average,Missing,Late",
      `${ada.name},Period 1,85,B,85,0,85,0,0`,
      `${gia.name},Period 1,100,A,100,100,100,0,0`,
      // Part credit so far: 3 right in one of Minerals' two skills (30% and 0%).
      `${lee.name},Period 1,0,F,0,15,0,0,1`,
      `${mo.name},Period 1,0,F,0,0,0,1,0`,
    ]);
  });

  test("filters: several at once, kept on reload and in the export, never changing an average", async ({ page }) => {
    await page.goto(gradesUrl);
    await settled(page);
    const bar = page.getByTestId("grade-filters");
    const rows = page.getByTestId("grades-row").getByRole("rowheader");
    await bar.getByRole("button", { name: "Status" }).click();
    await bar.getByRole("checkbox", { name: "Missing" }).check();
    await expect(rows).toHaveText([mo.name]);
    await expect(page.getByTestId("grades-column")).toHaveCount(1);
    // Missing or Late: any choice in one filter matches.
    await bar.getByRole("checkbox", { name: "Late", exact: true }).check();
    await expect(rows).toHaveText([lee.name, mo.name]);
    await page.keyboard.press("Escape");
    await expect(bar.getByRole("checkbox")).toHaveCount(0);
    // And a student: every filter must match.
    await bar.getByRole("button", { name: "Students" }).click();
    await bar.getByRole("searchbox", { name: "Find a student" }).fill(lee.name.toLowerCase());
    await bar.getByRole("checkbox", { name: lee.name }).check();
    await expect(rows).toHaveText([lee.name]);
    await expect(bar.getByRole("status")).toHaveText("Showing 1 of 5 students · 1 of 2 items");
    // Whole-period numbers, and no student's name in the address.
    await expect(page.getByTestId("grades-period-average").first().getByRole("gridcell").first()).toHaveText("46.3%");
    expect(decodeURIComponent(page.url())).not.toContain(lee.name);
    await page.reload();
    await expect(rows).toHaveText([lee.name]);
    const csv = await (await page.request.get((await page.getByRole("link", { name: "Export CSV" }).getAttribute("href"))!)).text();
    expect(csv.trim().split("\r\n")).toHaveLength(2);

    await bar.getByRole("button", { name: `Remove filter: ${lee.name}` }).click();
    await expect(rows).toHaveText([lee.name, mo.name]);
    await bar.getByRole("button", { name: "Clear filters" }).click();
    await expect(rows).toHaveCount(5);
    await bar.getByRole("button", { name: "Type" }).click();
    await bar.getByRole("checkbox", { name: "Labs" }).check();
    await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(rows).toHaveCount(5);
    // Due long ago: nothing. Then from then on: both.
    await bar.getByRole("button", { name: "Due dates" }).click();
    await bar.getByLabel("Due on or before").fill("2020-01-01");
    await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
    await bar.getByLabel("Due on or before").fill("");
    await bar.getByLabel("Due on or after").fill("2020-01-01");
    await expect(page.getByTestId("grades-column")).toHaveCount(2);
  });

  test("points or percent for one item, and the class's default in Settings", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    // The choice is in the item's menu.
    const shown = async (title: string) => {
      await page.getByRole("button", { name: `Options for ${title}` }).click();
      await page.getByRole("menuitem", { name: /^Show scores as/ }).click();
      const on = await page.getByRole("menuitemradio", { checked: true }).textContent();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("column-menu")).toHaveCount(0);
      return on!.replace("✓", "");
    };
    const show = async (title: string, as: string) => {
      await page.getByRole("button", { name: `Options for ${title}` }).click();
      await page.getByRole("menuitem", { name: /^Show scores as/ }).click();
      await page.getByRole("menuitemradio", { name: as }).click();
      await expect(page.getByTestId("column-menu")).toHaveCount(0);
    };
    expect(await shown("Rocks practice")).toBe("Percent");
    await show("Rocks practice", "Points");
    await expect(cells(page, ada.name).first()).toHaveText("8.5 / 10");
    await expect(row(page, ada.name).getByTestId("grades-average")).toHaveText("85%");

    // The class's default moves the other item; Rocks already says points.
    const setView = async (label: string) => {
      await page.goto(`${cls}/settings`);
      const setting = page.getByTestId("grade-view-setting");
      await setting.getByRole("radio", { name: label, exact: true }).check();
      // "Saved" is on the page all along, see-through until the save is done: wait for that, or leaving stops the save.
      await expect(setting.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
      await page.goto(`${gradesUrl}?period=${e1.id}`);
    };
    await setView("Points");
    expect(await shown("Minerals practice")).toBe("Points");
    await setView("Points for assessments, percent for the rest");
    expect(await shown("Minerals practice")).toBe("Percent");
    expect(await shown("Rocks practice")).toBe("Points");
    await show("Rocks practice", "Percent");
    await expect(cells(page, ada.name).first()).toHaveText("85%");
  });

  test("scrolled right on a narrow screen, the period stays readable; an item's name opens its page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(gradesUrl);
    await settled(page);
    const label = page.getByRole("rowheader", { name: e1.label }).locator("span").first();
    const before = (await label.boundingBox())!.x;
    await page.getByRole("grid").evaluate((t) => t.parentElement!.scrollTo({ left: 300 }));
    expect(await page.getByRole("grid").evaluate((t) => t.parentElement!.scrollLeft)).toBeGreaterThan(100);
    expect(Math.abs((await label.boundingBox())!.x - before)).toBeLessThan(2);
    // The dropdown arrow has room beside it.
    const unitPicker = page.getByRole("combobox", { name: "Unit" });
    expect(await unitPicker.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight))).toBeGreaterThanOrEqual(30);
    await page.getByTestId("grades-column").first().getByRole("link", { name: "Rocks practice" }).click();
    await expect(page).toHaveURL(new RegExp(`${cls}/practice/${earth.practice.rocksPractice}$`));
  });

  test("group by period, off and on: one list by name, remembered, and the export follows", async ({ page }) => {
    await page.goto(gradesUrl);
    await settled(page);
    const names = page.getByTestId("grades-row").getByRole("rowheader");
    const averages = page.getByTestId("grades-period-average").getByRole("rowheader");
    const group = page.getByRole("switch", { name: "Group by period" });
    await group.uncheck();
    await expect(page.getByRole("rowheader", { name: e1.label })).toHaveCount(0);
    await expect(names).toHaveText([`${ada.name}P1`, `${gia.name}P1`, `${lee.name}P1`, `${mo.name}P1`, `${quinn.name}P4`]);
    await expect(averages).toHaveText(["All periods"]);
    await page.reload();
    await expect(averages).toHaveText(["All periods"]);
    await expect(group).not.toBeChecked();
    const csv = await (await page.request.get((await page.getByRole("link", { name: "Export CSV" }).getAttribute("href"))!)).text();
    expect(csv.trim().split("\r\n").slice(1).map((l) => l.split(",").slice(0, 2).join(" "))).toEqual([
      ...[ada, gia, lee, mo].map((s) => `${s.name} Period 1`),
      `${quinn.name} Period 4`,
    ]);
    // One period on its own has nothing to group.
    await chips(page).getByRole("link", { name: "P1", exact: true }).click();
    await expect(averages).toHaveText(["P1 average"]);
    await expect(group).toHaveCount(0);
    await page.goto(gradesUrl);
    await settled(page);
    await group.check();
    await expect(averages).toHaveText([`${e1.label}Average`, `${e4.label}Average`, "All periods"]);
  });

  test("another teacher can't export this class", async ({ browser }) => {
    const other = await browser.newContext({ storageState: authFile("oneTeacher") });
    const res = await other.request.get(`${gradesUrl}/export`);
    expect(res.status()).toBe(404);
    await other.close();
  });

  test("missing and inactive: Overview, Students tab, Home's summary line", async ({ page }) => {
    await page.goto(cls);
    await settled(page);
    const attention = card(page, "Needs your attention");
    await expect(attention.getByText(/^Missing: Rocks practice \(due [A-Z][a-z]{2} \d+\)$/)).toBeVisible();
    await expect(attention.getByRole("link", { name: mo.name })).toBeVisible();
    await expect(attention.getByText(/^Inactive: no work in \d+ days$/)).toBeVisible();
    await expect(attention.getByRole("link", { name: quinn.name })).toBeVisible();

    await page.goto(`${cls}/students`);
    await settled(page);
    const roster = (name: string) =>
      page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
    await expect(roster(mo.name)).toContainText(/Missing: Rocks practice \(due [A-Z][a-z]{2} \d+\)/);
    await expect(roster(quinn.name)).toContainText(/Inactive: no work in \d+ days/);
    await expect(roster(lee.name)).not.toContainText("Missing");

    await page.goto("/");
    await closeTour(page);
    await page.goto(`/needs-attention?class=${earth.id}`);
    const line = (name: string) => page.getByTestId("attention-row").filter({ hasText: name });
    await expect(page.getByTestId("attention-row")).toHaveCount(2);
    await expect(line(mo.name)).toContainText(/Missing: Rocks practice, due/);
    await expect(line(quinn.name)).toContainText(/No work in \d+ days/);
    await line(mo.name).getByRole("link", { name: mo.name }).click();
    await expect(page).toHaveURL(new RegExp(`${cls}/students/${mo.id}`));
  });

  test("Dismiss clears missing (the grade stays Missing); so does the Dashboard's Dismiss for inactive", async ({ page }) => {
    await page.goto(`${cls}/students/${mo.id}`);
    const section = page.getByRole("region", { name: "Needs attention" });
    await expect(section).toContainText("Missing: Rocks practice");
    await section.getByRole("button", { name: "Dismiss" }).click();
    await expect(section).toHaveCount(0);
    // The work list still says Missing: the grade doesn't change.
    await expect(page.getByRole("region", { name: "Work" }).getByRole("listitem").filter({ hasText: "Rocks practice" })).toContainText(
      "Missing",
    );
    await expect(page.getByRole("region", { name: "Work" })).not.toContainText(/Rocks practice\s*Not started/);
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await expect(cells(page, mo.name).first()).toHaveText("0%Missing");

    await page.goto(cls);
    const attention = card(page, "Needs your attention");
    await expect(attention.getByRole("link", { name: mo.name })).toHaveCount(0);
    const quinnItem = attention.getByRole("listitem").filter({ has: page.getByRole("link", { name: quinn.name }) });
    await quinnItem.getByRole("button", { name: "Dismiss" }).click();
    await expect(attention.getByRole("link", { name: quinn.name })).toHaveCount(0);

    await page.goto("/");
    await closeTour(page);
    await expect(page.getByTestId("needs-attention")).toBeVisible();
    await expect(page.getByTestId("attention-row").filter({ hasText: earth.name })).toHaveCount(0);
  });
});
