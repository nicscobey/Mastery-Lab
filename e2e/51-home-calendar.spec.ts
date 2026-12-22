import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// The calendar view on student Home (docs/hand-in-grader-calendar-design.md,
// Part 3; queue C1), with its own student in two classes
// (e2e/home-calendar-fixture.mjs): Chem has a practice due in 2 days, one
// that's Missing, and a school calendar with one weekday off; Phys has a
// practice due in 3 days and a quiz opening in 2 days.
type Made = {
  student: string;
  chem: string;
  phys: string;
  due: string;
  noSchool: string;
  dueDay: string;
  quizDay: string;
  physicsDay: string;
  missingDay: string;
};
let made: Made;

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  made = JSON.parse(execFileSync("node", [path.join(__dirname, "home-calendar-fixture.mjs"), seed.password], { encoding: "utf8" }));
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(made.student);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
  await expect(page.getByTestId("homework")).toBeVisible();
}

const day = (page: Page, key: string) => page.locator(`[data-testid="calendar-day"][data-day="${key}"]`);
const item = (page: Page, key: string, title: RegExp | string) => day(page, key).getByTestId("calendar-item").filter({ hasText: title });

/** Pages forward (at most 3 times) until the day is on screen. */
async function showDay(page: Page, key: string) {
  for (let i = 0; i < 3 && (await day(page, key).count()) === 0; i += 1) {
    await page.getByRole("button", { name: /Next (month|week)/ }).click();
  }
  await expect(day(page, key)).toBeVisible();
}

test("List is the default; Calendar shows each item on its day, with its status, and is remembered", async ({ page }) => {
  await signIn(page);
  const work = page.getByTestId("homework");
  await expect(work.getByRole("heading", { name: "My work" })).toBeVisible();
  await expect(page.getByTestId("my-work-list")).toHaveAttribute("aria-pressed", "true");
  await expect(work.getByRole("link", { name: "Cal due", exact: true })).toBeVisible();

  await page.getByTestId("my-work-calendar").click();
  await expect(page.getByTestId("my-work-calendar")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("home-calendar")).toHaveAttribute("data-mode", "month");
  await expect(page.getByTestId("calendar-month")).toHaveAttribute("aria-pressed", "true");

  await showDay(page, made.missingDay);
  await expect(item(page, made.missingDay, "Cal missing")).toHaveAttribute("data-status", "Missing");
  await showDay(page, made.dueDay);
  await expect(item(page, made.dueDay, "Cal due")).toContainText("Due 3:00 PM");
  // The quiz is bold, on the day it opens.
  const quiz = item(page, made.quizDay, "Quiz: Cal quiz");
  await expect(quiz).toContainText("Opens 10:00 AM");
  expect(Number(await quiz.getByRole("link").evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(700);
  expect(Number(await item(page, made.dueDay, "Cal due").getByRole("link").evaluate((el) => getComputedStyle(el).fontWeight))).toBeLessThan(700);

  // The no-school weekday from Chem's school calendar is shaded and labeled.
  await showDay(page, made.noSchool);
  await expect(day(page, made.noSchool)).toHaveAttribute("data-no-school", "true");
  await expect(day(page, made.noSchool)).toContainText("No school");
  await expect(day(page, made.dueDay)).not.toHaveAttribute("data-no-school", "true");

  await page.reload();
  await expect(page.getByTestId("home-calendar")).toBeVisible();
  await expect(page.getByTestId("my-work-calendar")).toHaveAttribute("aria-pressed", "true");
});

test("class switches hide a class from this student's calendar only, and are remembered", async ({ page }) => {
  await signIn(page);
  await page.getByTestId("my-work-calendar").click();
  const switches = page.getByTestId("calendar-class");
  await expect(switches).toHaveCount(2);
  await expect(page.getByTestId("calendar-classes-count")).toHaveText("2 of 2 shown");
  const phys = switches.filter({ hasText: made.phys });
  await expect(phys).toHaveAttribute("aria-pressed", "true");

  await showDay(page, made.physicsDay);
  await expect(item(page, made.physicsDay, "Cal physics")).toBeVisible();
  await phys.click();
  await expect(phys).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("calendar-classes-count")).toHaveText("1 of 2 shown");
  await expect(item(page, made.physicsDay, "Cal physics")).toHaveCount(0);
  await expect(item(page, made.quizDay, "Cal quiz")).toHaveCount(0);
  await expect(item(page, made.dueDay, "Cal due")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("calendar-classes-count")).toHaveText("1 of 2 shown");
  await page.getByTestId("calendar-class").filter({ hasText: made.phys }).click();
  await expect(page.getByTestId("calendar-classes-count")).toHaveText("2 of 2 shown");
});

test("keyboard: the grid is one Tab stop, arrows move between days, Enter lists the day; click an item to open it", async ({ page }) => {
  await signIn(page);
  await page.getByTestId("my-work-calendar").click();
  const grid = page.getByTestId("calendar-grid");
  await expect(grid.locator('[role="gridcell"][tabindex="0"]')).toHaveCount(1);

  // Today's cell is the Tab stop; step right until the due day.
  await page.getByTestId("calendar-today").click();
  await grid.locator('[role="gridcell"][tabindex="0"]').focus();
  const today = await page.evaluate(() => document.activeElement?.getAttribute("data-day"));
  const steps = Math.round((Date.parse(made.dueDay) - Date.parse(today!)) / 86_400_000);
  for (let i = 0; i < steps; i += 1) await page.keyboard.press("ArrowRight");
  const focused = page.locator(`[data-testid="calendar-day"][data-day="${made.dueDay}"]`);
  await expect(focused).toBeFocused();
  // "Thursday, December 17, 2 items" (Cal due and the quiz are on this day).
  await expect(focused).toHaveAttribute("aria-label", /^[A-Z][a-z]+day, [A-Z][a-z]+ \d{1,2}, 2 items$/);
  await page.keyboard.press("Enter");
  const list = page.getByTestId("calendar-day-list");
  await expect(list).toBeFocused();
  await expect(list.getByTestId("calendar-day-item")).toHaveCount(2);
  await expect(list).toContainText(made.chem);

  await list.getByRole("link", { name: "Cal due" }).click();
  await page.waitForURL((url) => url.pathname !== "/");
  await expect(page).not.toHaveURL(/\/login/);
});

test("Week, Today, an empty month, and Add to my phone's calendar", async ({ page }) => {
  await signIn(page);
  await page.getByTestId("my-work-calendar").click();
  await page.getByTestId("calendar-week").click();
  await expect(page.getByTestId("home-calendar")).toHaveAttribute("data-mode", "week");
  await expect(page.getByTestId("calendar-day")).toHaveCount(7);
  await expect(page.getByTestId("calendar-title")).toContainText("–");

  await page.getByTestId("calendar-month").click();
  for (let i = 0; i < 4; i += 1) await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByTestId("calendar-empty")).toHaveText("Nothing due this month.");
  await page.getByTestId("calendar-today").click();
  await expect(page.getByTestId("calendar-empty")).toHaveCount(0);

  await page.getByTestId("calendar-add-to-phone").click();
  await expect(page.getByTestId("calendar-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("calendar-dialog")).toBeHidden();
  await expect(page.getByTestId("calendar-add-to-phone")).toBeFocused();
});

test("phone width: opens in Week with the days listed below; the class switches are one menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.getByTestId("my-work-calendar").click();
  await expect(page.getByTestId("home-calendar")).toHaveAttribute("data-mode", "week");
  await expect(page.getByTestId("calendar-day")).toHaveCount(7);
  await expect(page.getByTestId("calendar-week-list")).toBeVisible();
  const menu = page.getByTestId("calendar-classes-menu");
  await expect(menu).toContainText("Classes: 2 of 2 shown");
  await expect(page.getByTestId("calendar-class").first()).toBeHidden();
  await menu.locator("summary").click();
  await expect(page.getByTestId("calendar-class")).toHaveCount(2);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});
