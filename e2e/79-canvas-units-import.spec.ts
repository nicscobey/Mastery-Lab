import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { TABLE_FRONTS, tableCourse, zip } from "@/lib/canvas-course/test/made-up-course";
import { closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// Canvas import, U6 (docs/units-page-design.md §5; docs/review/canvas-units-import.md):
// made-up courses, each in a new class of its own (so the browsers never meet).
// 1. A home page that's a table (Date | Topic | Homework): the review offers
//    "Turn it into units" (chosen), moves the dates to this school year, and
//    a row can start a new unit, renamed in place. On the Units page: dated
//    headings, the rows' words, links and the items each row links to, in the
//    table's order, all hidden; no link into Canvas anywhere.
// 2. The same course with modules: "Keep it as a page" puts everything back
//    in the modules, whose headings and links come in Canvas's order; "Keep
//    what was published in Canvas" shows what Canvas showed (the unpublished
//    module stays hidden). The report asks to check the Google Doc and says
//    the practice was published in Canvas.

test.use({ storageState: authFile("teacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.teacher.email, name], { encoding: "utf8" }).trim();
const file = (modules: boolean) => ({
  name: "kitchen-by-the-day.imscc",
  mimeType: "application/octet-stream",
  buffer: Buffer.from(zip(tableCourse({ front: TABLE_FRONTS.basic, modules }))),
});

async function upload(page: Page, id: string, modules: boolean) {
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(file(modules));
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
}
async function importIt(page: Page) {
  const go = page.getByRole("button", { name: "Import", exact: true });
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await go.click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 90_000 });
}
/** A unit on the Units page, opened. */
async function openUnit(page: Page, name: string) {
  const here = unit(page, name);
  const toggle = here.getByRole("button", { name, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return here;
}
/** A unit's rows as "kind:words", in order. */
const listOf = (page: Page, name: string) =>
  unit(page, name)
    .getByTestId("unit-row")
    .evaluateAll((rows) =>
      rows.map((r) => {
        const kind = r.getAttribute("data-kind");
        const heading = r.querySelector<HTMLInputElement>('[data-testid="heading-title"]');
        const linkText = r.querySelector('[data-testid="link-item"], a')?.textContent ?? "";
        const words = heading ? heading.value : kind === "text" ? (r.querySelector('[data-testid="note-text"]')?.textContent ?? "") : linkText;
        return `${kind}:${words.replace("↗ (opens in a new tab)", "").replace(/\s+/g, " ").trim()}`;
      }),
    );

test("1. a home page table turns into units: dated headings, the rows' words and links, the items under them; a row starts a new unit", async ({ page }) => {
  test.setTimeout(180_000);
  const id = newClass("Table import");
  await upload(page, id, false);

  const table = page.getByTestId("import-table");
  await expect(table.getByRole("radio", { name: /Turn it into units/ })).toBeChecked();
  await expect(page.getByTestId("import-visibility").getByRole("radio", { name: /Everything starts hidden/ })).toBeChecked();
  // The course ran in 2025–26: its dates move whole weeks, so a Monday stays a Monday.
  const move = table.getByTestId("import-move-dates");
  await expect(move).toBeChecked();
  await expect(table).toContainText("Mon, Jan 5 becomes Mon, Jan 4");
  await expect(table).toContainText("1 link go to Google Docs or similar");

  // Start a new unit at the third row, and name it.
  await table.getByRole("button", { name: /^See the rows/ }).click();
  const rows = table.getByTestId("import-table-row");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("Dough");
  await expect(rows.nth(0).getByLabel("Unit name")).toHaveValue("Kitchen Science calendar");
  await rows.nth(2).getByRole("checkbox", { name: "Start a new unit here" }).check();
  await expect(rows.nth(2).getByLabel("Unit name")).toBeVisible();
  await rows.nth(2).getByLabel("Unit name").fill("Cake week");
  await expect(page.getByTestId("import-counts")).toContainText("2 units");
  await importIt(page);
  await expect(page.getByTestId("import-report")).toContainText("headings, text and links");

  await page.goto(`/classes/${id}/units`);
  await closeTour(page);
  await openUnit(page, "Kitchen Science calendar");
  await expect.poll(() => listOf(page, "Kitchen Science calendar")).toEqual([
    "heading:Dough", "text:Homework: Read", "resource:Day 1", "resource:Day 2", "link:Worksheet",
    "heading:Rising", "text:Homework: Grades", "practice:Check-in",
  ]);
  const dough = unit(page, "Kitchen Science calendar").getByTestId("unit-row").filter({ has: page.locator('[data-testid="heading-title"][value="Dough"]') });
  await expect(dough.getByTestId("heading-dates-text")).toHaveText("From Mon Jan 4");
  await expect(dough).toHaveAttribute("data-hidden", "");
  await openUnit(page, "Cake week");
  await expect.poll(() => listOf(page, "Cake week")).toEqual([
    "heading:Icing", "resource:Day 3", "resource:Lab report", "link:Oven facts", "heading:Layers", "text:Homework: None", "resource:Day 4",
  ]);
  // Everything hidden, and never a link into Canvas.
  await expect(unit(page, "Cake week").getByRole("button", { name: "Unit hidden from students. Click to show." })).toBeVisible();
  await expect(page.locator('a[href*="school.example.com"], a[href*="instructure"], a[href*="$CANVAS"]')).toHaveCount(0);
});

test("2. with modules: Keep it as a page; headings and links in Canvas's order; Keep what was published in Canvas", async ({ page }) => {
  test.setTimeout(180_000);
  const id = newClass("Modules import");
  await upload(page, id, true);

  await page.getByTestId("import-table").getByRole("radio", { name: "Keep it as a page" }).check();
  await expect(page.getByTestId("import-table").getByTestId("import-move-dates")).toHaveCount(0);
  await page.getByTestId("import-visibility").getByRole("radio", { name: "Keep what was published in Canvas" }).check();
  await expect(page.getByText("What students could see in Canvas is shown. Practice, assessments and hand-ins arrive hidden until you show them.")).toBeVisible();
  // Bread unit's headings and links, flagged where they need checking.
  await page.getByRole("button", { name: /^Bread unit/ }).click();
  const notes = page.getByRole("region", { name: "Bread unit" }).getByTestId("import-note");
  await expect(notes).toHaveCount(4);
  await expect(notes.filter({ hasText: "Class notes" })).toContainText("Check students can open it without Canvas");
  await expect(page.getByRole("region", { name: "Bread unit" })).not.toContainText("Grades");
  await importIt(page);
  const report = page.getByTestId("import-report");
  await expect(report).toContainText("What students could see in Canvas is shown.");
  await expect(report.getByTestId("import-attention")).toContainText("1 link to Google Docs or similar sites");
  await expect(report.getByTestId("import-attention")).toContainText("1 practice or assessment published in Canvas");

  await page.goto(`/classes/${id}/units`);
  await closeTour(page);
  await openUnit(page, "Bread unit");
  await expect.poll(() => listOf(page, "Bread unit")).toEqual([
    "heading:Monday", "resource:Dough notes", "link:Bread video", "heading:Tuesday", "resource:Rising notes", "practice:Check-in", "link:Class notes",
  ]);
  const bread = unit(page, "Bread unit");
  await expect(bread.getByRole("button", { name: "Unit shown to students. Click to hide." })).toBeVisible();
  const monday = bread.getByTestId("unit-row").filter({ has: page.locator('[data-testid="heading-title"][value="Monday"]') });
  await expect(monday).not.toHaveAttribute("data-hidden", "");
  // Unpublished in Canvas: hidden here. The practice: hidden until periods and a due date are picked.
  await expect(bread.getByTestId("unit-row").filter({ hasText: "Rising notes" })).toHaveAttribute("data-hidden", "");
  await expect(bread.getByTestId("unit-row").filter({ hasText: "Check-in" })).toHaveAttribute("data-hidden", "");
  await expect(unit(page, "Cake unit").getByRole("button", { name: "Unit hidden from students. Click to show." })).toBeVisible();
  await expect(page.locator('a[href*="school.example.com"], a[href*="instructure"]')).toHaveCount(0);
});
