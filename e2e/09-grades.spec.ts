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
const cells = (page: Page, name: string) => row(page, name).getByTestId("grades-cell");
const chips = (page: Page) => page.getByRole("group", { name: "Show period" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("the Grades tab: filters, columns in unit order, no Send to Canvas", async ({ page }) => {
    await page.goto(cls);
    const tabs = page.getByRole("navigation", { name: "Class" });
    await expect(tabs.getByRole("link")).toHaveText(["Overview", "Units", "Students", "Grades", "Syllabus", "Settings"]);
    await tabs.getByRole("link", { name: "Grades" }).click();
    await expect(page).toHaveURL(gradesUrl);
    await expect(tabs.getByRole("link", { name: "Grades" })).toHaveAttribute("aria-current", "page");

    await expect(chips(page).getByRole("link")).toHaveText(["All periods", "P1", "P4"]);
    await expect(page.getByRole("combobox", { name: "Unit" })).toHaveValue(earth.units.rocks);
    await expect(page.getByRole("checkbox", { name: "Only what counts for a grade" })).toBeChecked();
    await expect(page.getByRole("link", { name: "Export CSV" })).toBeVisible();
    await expect(page.getByText("Send to Canvas")).toHaveCount(0);

    // Graded practice only, in the unit's order; due dates differ by period.
    await settled(page);
    const columns = page.getByTestId("grades-column");
    await expect(columns).toHaveCount(2);
    await expect(columns.nth(0)).toContainText("Rocks practice");
    await expect(columns.nth(0)).toContainText("due dates vary");
    await expect(columns.nth(1)).toContainText("Minerals practice");
    await expect(columns.nth(1)).toContainText(/due [A-Z][a-z]{2} \d+/);
    await expect(page.getByRole("columnheader", { name: /Unit average/ })).toContainText("Averages work that’s past due.");

    // Grouped by period, by name within each.
    await expect(page.getByRole("rowheader", { name: e1.label, exact: true })).toBeVisible();
    await expect(page.getByRole("rowheader", { name: e4.label, exact: true })).toBeVisible();
    const names = await page.getByTestId("grades-row").getByRole("rowheader").allTextContents();
    expect(names).toEqual([ada.name, gia.name, lee.name, mo.name, quinn.name]);
  });

  test("cells in words: grade, Missing, Late, Proficient, skills, Not started; averages count only past-due work", async ({ page }) => {
    await page.goto(gradesUrl);
    await chips(page).getByRole("link", { name: "P1", exact: true }).click();
    await expect(page).toHaveURL(`${gradesUrl}?period=${e1.id}&unit=${earth.units.rocks}`);
    await settled(page);

    await expect(cells(page, ada.name)).toHaveText(["85%", "Not started"]);
    await expect(cells(page, gia.name)).toHaveText(["100%", "Proficient"]);
    await expect(cells(page, lee.name)).toHaveText(["0%Late: 100%", "0 of 2 skills"]);
    await expect(cells(page, mo.name)).toHaveText(["Missing", "Not started"]);
    await expect(row(page, quinn.name)).toHaveCount(0);

    // Minerals isn't due yet: only Rocks counts.
    await expect(row(page, ada.name).getByTestId("grades-average")).toHaveText("85%");
    await expect(row(page, gia.name).getByTestId("grades-average")).toHaveText("100%");
    await expect(row(page, lee.name).getByTestId("grades-average")).toHaveText("0%");
    await expect(row(page, mo.name).getByTestId("grades-average")).toHaveText("0%");

    // P1 average: (85 + 100 + 0 + 0) / 4.
    const average = page.getByTestId("grades-period-average");
    await expect(average).toHaveCount(1);
    await expect(average.getByRole("rowheader")).toHaveText("P1 average");
    await expect(average.getByRole("cell")).toHaveText([
      "46.3%",
      "46%2 of 4 proficient",
      "Not due yet1 of 4 proficient",
      "46%",
    ]);
    await expect(page.getByText("Click a cell to open that student’s work.")).toBeVisible();
  });

  test("All periods: a row per period, then All periods; P4 isn't due yet", async ({ page }) => {
    await page.goto(gradesUrl);
    await settled(page);
    await expect(cells(page, quinn.name)).toHaveText(["Not started", "—"]);
    await expect(row(page, quinn.name).getByTestId("grades-average")).toHaveText("Not due yet");
    const averages = page.getByTestId("grades-period-average");
    await expect(averages.getByRole("rowheader")).toHaveText(["P1 average", "P4 average", "All periods"]);
    // Each period's average closes its group; All periods is last.
    const order = await page
      .locator("tbody tr, tfoot tr")
      .evaluateAll((rows) => rows.map((r) => r.querySelector("th")?.textContent?.trim() ?? ""));
    expect(order).toEqual([e1.label, ada.name, gia.name, lee.name, mo.name, "P1 average", e4.label, quinn.name, "P4 average", "All periods"]);
    await expect(averages.nth(1).getByRole("cell").nth(1)).toHaveText("Not due yet0 of 1 proficient");
    await expect(averages.nth(2).getByRole("cell").nth(1)).toHaveText("46%2 of 5 proficient");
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

  test("a cell opens that student's work on the practice", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await cells(page, mo.name).first().getByRole("link").click();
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
      "Student,Period,Class grade,Rocks practice,Minerals practice,Unit average,Missing,Late",
      `${ada.name},Period 1,85,85,0,85,0,0`,
      `${gia.name},Period 1,100,100,100,100,0,0`,
      `${lee.name},Period 1,0,0,0,0,0,1`,
      `${mo.name},Period 1,0,0,0,0,1,0`,
    ]);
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
    const line = page.getByTestId("attention-summary").filter({ hasText: earth.name });
    await expect(line).toHaveText(`${earth.name}: 1 missing, 1 inactive` + "Students →");
    await line.click();
    await expect(page).toHaveURL(`${cls}/students`);
  });

  test("Mark as helped clears missing (the grade stays Missing); so does Overview's Mark as helped for inactive", async ({ page }) => {
    await page.goto(`${cls}/students/${mo.id}`);
    const section = page.getByRole("region", { name: "Needs attention" });
    await expect(section).toContainText("Missing: Rocks practice");
    await section.getByRole("button", { name: "Mark as helped" }).click();
    await expect(section).toHaveCount(0);
    // The work list still says Missing: the grade doesn't change.
    await expect(page.getByRole("region", { name: "Work" }).getByRole("listitem").filter({ hasText: "Rocks practice" })).toContainText(
      "Missing",
    );
    await expect(page.getByRole("region", { name: "Work" })).not.toContainText(/Rocks practice\s*Not started/);
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await expect(cells(page, mo.name).first()).toHaveText("Missing");

    await page.goto(cls);
    const attention = card(page, "Needs your attention");
    await expect(attention.getByRole("link", { name: mo.name })).toHaveCount(0);
    const quinnItem = attention.getByRole("listitem").filter({ has: page.getByRole("link", { name: quinn.name }) });
    await quinnItem.getByRole("button", { name: "Mark as helped" }).click();
    await expect(attention.getByRole("link", { name: quinn.name })).toHaveCount(0);

    await page.goto("/");
    await closeTour(page);
    await expect(page.getByTestId("attention-summary").filter({ hasText: earth.name })).toHaveCount(0);
  });
});
