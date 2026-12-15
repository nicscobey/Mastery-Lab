import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { schoolYearOf } from "../lib/school-calendar";
import { schoolYearFeed } from "../lib/test/fixtures/school-calendar/make-feed.mjs";
import { authFile } from "./seed-data";

// A school calendar that isn't public (the live bug of 2026-12-10), as the
// new teacher. A Calendar ID like "fixture-x@test" with no e2e/.ical/x.ics
// file reads like Google's answer for a calendar that isn't public.
const DIR = path.join(__dirname, ".ical");
const FILE = path.join(DIR, "switch.ics");
const WORKS = "fixture-switch@test";
const PRIVATE = "fixture-private@test";
const start = Number(schoolYearOf(new Date()).slice(0, 4));
// School days until the school year ends (June 30), so the tests have days ahead in June too.
const LAST_DAY = `${start + 1}-06-30`;
const NOT_PUBLIC = "This calendar isn't public.";
// A school website's calendar link: webcal:// is read as https://; in tests, https://fixture.test/<name>.ics reads e2e/.ical/<name>.ics.
const LINK = "webcal://fixture.test/switch.ics";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("newTeacher") });

test.beforeAll(() => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.rmSync(path.join(DIR, "private.ics"), { force: true });
});
test.afterAll(() => fs.rmSync(FILE, { force: true }));

test("a calendar that isn't public is not saved: the setup stays, with the error and \"My school doesn't have one\"", async ({ page }) => {
  await page.goto("/profile/school-calendar");
  await page.getByLabel("Calendar ID").fill(PRIVATE);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("setup-message")).toContainText(NOT_PUBLIC);
  await expect(page.getByTestId("calendar-setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "My school doesn't have one" })).toBeVisible();
  // Links: http:// is refused; a link that isn't there isn't saved either.
  await page.getByLabel("Calendar ID or link").fill("http://fixture.test/switch.ics");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("setup-message")).toContainText("https://");
  await page.getByLabel("Calendar ID or link").fill("webcal://fixture.test/private.ics");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("setup-message")).toContainText("This calendar link didn't work");

  await page.reload();
  await expect(page.getByTestId("calendar-setup")).toBeVisible();
  await expect(page.getByTestId("sync-status")).toHaveCount(0);
});

test("a Google calendar that stops syncing: \"Mark days by hand instead\" keeps the kinds of day and shows the usual week", async ({ page }) => {
  fs.writeFileSync(FILE, schoolYearFeed(start, { last: LAST_DAY }).text);
  await page.goto("/profile/school-calendar");
  await page.getByLabel("Calendar ID").fill(WORKS);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("sync-status")).toContainText("Synced");
  await expect(page.getByTestId("day-type")).toHaveCount(7);
  await expect(page.getByTestId("usual-week")).toHaveCount(0);

  // The school makes its calendar private.
  fs.rmSync(FILE);
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByTestId("sync-error")).toContainText(NOT_PUBLIC);
  await expect(page.getByTestId("sync-error")).toContainText("The last days that synced are still used.");

  await page.getByRole("button", { name: "Mark days by hand instead" }).click();
  const form = page.getByTestId("switch-to-manual");
  await expect(form).toContainText("Your kinds of day, bell times and linked periods stay.");
  await form.getByRole("button", { name: "Mark days by hand" }).click();
  await expect(page.getByTestId("switched-message")).toContainText("Now marked by hand.");
  await expect(page.getByTestId("sync-status")).toContainText("Marked by hand");
  await expect(page.getByTestId("sync-error")).toHaveCount(0);
  await expect(page.getByTestId("day-type")).toHaveCount(7);

  const week = page.getByTestId("usual-week");
  await expect(week).toBeVisible();
  const fill = week.getByRole("button", { name: "Fill the year" });
  await expect(fill).toBeEnabled();
  await fill.click();
  await expect(page.getByTestId("fill-message")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("sync-status")).toContainText("Marked by hand");
  await expect(page.getByTestId("usual-week")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("a by-hand calendar: \"Use a Google Calendar instead\" switches only once the calendar reads (a link works too); hand marks still win", async ({ page }) => {
  await page.goto("/profile/school-calendar");
  await page.getByRole("button", { name: "Use a Google Calendar instead" }).click();
  let form = page.getByTestId("switch-to-google");
  await form.getByLabel("Calendar ID").fill(PRIVATE);
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("switch-message")).toContainText(NOT_PUBLIC);
  await expect(page.getByTestId("sync-status")).toContainText("Marked by hand");

  fs.writeFileSync(FILE, schoolYearFeed(start, { last: LAST_DAY }).text);
  form = page.getByTestId("switch-to-google");
  await form.getByLabel("Calendar ID").fill(LINK);
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByTestId("switched-message")).toContainText("you marked by hand still win over the school calendar");
  await expect(page.getByTestId("sync-status")).toContainText("Synced");
  // The link is stored as https://.
  await expect(page.getByTestId("sync-status")).toContainText("https://fixture.test/switch.ics");
  await expect(page.getByTestId("usual-week")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark days by hand instead" })).toBeVisible();
});
