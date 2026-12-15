import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { dayTitle, schoolYearOf, todayIn } from "../lib/school-calendar";
import { schoolYearFeed } from "../lib/test/fixtures/school-calendar/make-feed.mjs";
import { closeTour, settled } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Profile → School calendar (docs/due-days-design.md Part C), as the main
// teacher. The school's "Google Calendar" is a file this spec writes for the
// current school year (lib/test/fixtures/school-calendar/make-feed.mjs) and
// the e2e server reads instead of Google (STEMWISE_ICAL_FIXTURES_DIR).
const DIR = path.join(__dirname, ".ical");
const CALENDAR_ID = "fixture-school@test";
const start = Number(schoolYearOf(new Date()).slice(0, 4));
// School days until the school year ends (June 30), so the tests have days ahead in June too.
const LAST_DAY = `${start + 1}-06-30`;
const today = todayIn("America/Los_Angeles", new Date());
const { days } = schoolYearFeed(start, { last: LAST_DAY });
const count = (title: string) => days.filter(([, t]) => dayTitle(t) === title).length;
// A plain B day a week or more ahead (or, late in June, the next one after
// today): Moles practice (Chemistry, Period 2) is due then.
const inAWeek = todayIn("America/Los_Angeles", new Date(Date.now() + 7 * 86_400_000));
const plainB = (from: string) => days.find(([d, t]) => d >= from && t === "Day B")?.[0] ?? null;
const dueDay = plainB(inAWeek) ?? days.find(([d, t]) => d > today && t === "Day B")?.[0] ?? null;
const special = days.find(([, t]) => t.endsWith("Minimum Day"))!;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

test.beforeAll(() => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, "school.ics"), schoolYearFeed(start, { last: LAST_DAY }).text);
});

const typeRow = (page: Page, title: string) => page.getByTestId("day-type").filter({ has: page.getByText(title, { exact: true }) });

test("setup: paste the Calendar ID; the kinds of day it found, other events ignored", async ({ page }) => {
  await page.goto("/profile");
  await page.getByTestId("school-calendar-link").click();
  await expect(page).toHaveURL("/profile/school-calendar");
  await expect(page.getByRole("heading", { name: `School calendar ${start}-${String((start + 1) % 100).padStart(2, "0")}` })).toBeVisible();
  await page.getByLabel("Calendar ID").fill("not a calendar");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("setup-message")).toContainText("doesn't look like a Calendar ID");
  await page.getByLabel("Calendar ID").fill(CALENDAR_ID);
  await page.getByRole("button", { name: "Connect" }).click();

  await expect(page.getByTestId("sync-status")).toContainText("Synced");
  await expect(page.getByTestId("day-type")).toHaveCount(7);
  await expect(typeRow(page, "Day B")).toContainText(`${count("Day B")} days`);
  await expect(typeRow(page, "Day A")).toContainText(`${count("Day A")} days`);
  // "Day A – Late Start" (en dash) and "Day A - Late Start" are one kind of day, new until its times are set.
  await expect(typeRow(page, "Day A - Late Start")).toContainText(`${count("Day A - Late Start")} days`);
  await expect(typeRow(page, "Day A - Late Start")).toContainText("New kind of day: set its times");
  await expect(page.getByTestId("ignored-events")).toContainText("3 other events ignored (Winter Break, Spring Break, Thanksgiving Break)");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("bell times: paste Day A, copy it for Day B and change it; link periods as guessed", async ({ page }) => {
  await page.goto("/profile/school-calendar");
  await typeRow(page, "Day A").getByRole("button", { name: "Set times" }).click();
  let editor = page.getByTestId("times-editor");
  await editor.getByText("Paste from the bell schedule").click();
  await editor.getByLabel("Bell schedule to paste").fill("Bell schedule\nPeriod 1 8:00 8:50\nP3 9:55 AM - 10:45 AM\nPeriod 5\t12:30\t1:20");
  await editor.getByRole("button", { name: "Fill from paste" }).click();
  await expect(editor.getByRole("status")).toHaveText("Filled 3 periods; skipped: Bell schedule.");
  await expect(editor.getByTestId("times-row")).toHaveCount(3);
  await editor.getByRole("button", { name: "Save times" }).click();
  await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");

  await typeRow(page, "Day B").getByRole("button", { name: "Set times" }).click();
  editor = page.getByTestId("times-editor");
  await editor.getByLabel("Copy from…").selectOption({ label: "Day A" });
  await expect(editor.getByRole("status")).toContainText("Copied from Day A");
  for (const [i, name] of ["Period 2", "Period 4", "Period 6"].entries()) {
    await editor.getByLabel(`School period, row ${i + 1}`).fill(name);
  }
  await editor.getByRole("button", { name: "Save times" }).click();
  await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");
  await expect(typeRow(page, "Day B")).toContainText(`${count("Day B")} days`);

  const links = page.getByTestId("link-periods");
  const p2 = page.getByLabel(`School period for ${seed.chem.name} Period 2`);
  // Day B's school periods show up once the page has reloaded after the save.
  await expect(p2.getByRole("option", { name: "Period 2 · Day B · 8:00 AM–8:50 AM" })).toHaveCount(1);
  await links.getByRole("button", { name: /as guessed/ }).click();
  await expect(page.getByTestId("link-message")).toContainText(/Linked \d+ periods/);
  await expect(p2.locator("option:checked")).toHaveText("Period 2 · Day B · 8:00 AM–8:50 AM");
});

test("the year view: a day's periods, marked no school, then back to the school calendar", async ({ page }) => {
  await page.goto("/profile/school-calendar");
  const [date, title] = special;
  const base = title.slice(4, 5);
  const cell = page.locator(`[data-testid="year-day"][data-date="${date}"]`);
  await expect(cell).toHaveAttribute("aria-label", new RegExp(`, ${title}$`));
  await cell.click();
  const panel = page.getByTestId("day-panel");
  await expect(panel).toContainText(title);
  await expect(panel.getByTestId("day-meets")).toContainText(`(using Day ${base} times)`);
  await panel.getByLabel(/Mark this day/).selectOption({ label: "No school" });
  await panel.getByRole("button", { name: "Mark", exact: true }).click();
  await expect(page.getByTestId("day-message")).toHaveText("Day marked.");
  await expect(cell).toHaveAttribute("aria-label", /no school, marked by you$/);
  await panel.getByRole("button", { name: "Go back to the school calendar" }).click();
  await expect(page.getByTestId("day-message")).toHaveText("Back to the school calendar.");
  await expect(cell).toHaveAttribute("aria-label", new RegExp(`, ${title}$`));
});

test("a sync that removes a day: Needs attention on Home, then This moves 1 due time and Move", async ({ page }) => {
  test.skip(!dueDay, "No B day left after today in this school year (the last days of June)");
  execFileSync("node", [path.join(__dirname, "calendar-fixture.mjs"), seed.chem.assignments.molesP2, dueDay!, "start_of_class"], { encoding: "utf8" });
  await page.goto("/");
  await closeTour(page);
  await expect(page.getByTestId("calendar-attention")).toContainText("New kind of day: Day A - Late Start. Set its times.");

  // The office cancels school that day.
  fs.writeFileSync(path.join(DIR, "school.ics"), schoolYearFeed(start, { remove: [dueDay!], last: LAST_DAY }).text);
  await page.goto("/profile/school-calendar");
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByTestId("sync-message")).toContainText("Synced:");
  const moves = page.getByTestId("moves");
  await expect(moves.getByRole("heading")).toHaveText("This moves 1 due time.");
  await expect(moves.getByTestId("move-row")).toContainText("Moles practice · Period 2");
  await expect(moves.getByRole("checkbox")).toBeChecked();

  await page.goto("/");
  await closeTour(page);
  await expect(page.getByTestId("calendar-attention")).toContainText("1 due time would move");

  await page.goto("/profile/school-calendar");
  await page.getByTestId("moves").getByRole("button", { name: "Move 1" }).click();
  await expect(page.getByTestId("moves-message")).toHaveText("Moved 1 due time.");
  await expect(page.getByTestId("moves")).toHaveCount(0);
});

test("phone width: nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/profile/school-calendar");
  await expect(page.getByTestId("year-view")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await settled(page);
  await page.screenshot({ path: path.join(screenshotDir, "37-school-calendar-phone.png"), fullPage: true });
  expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
