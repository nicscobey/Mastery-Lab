import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// Bell times by weekday (docs/due-days-design.md §2.2), as the new teacher,
// on the calendar 23-school-calendar-switch.spec.ts leaves connected: Day A
// gets different times on Mon & Fri and on Wed; Wednesday's are Monday's
// "Reverse the order".
test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("newTeacher") });

const typeRow = (page: Page, title: string) => page.getByTestId("day-type").filter({ has: page.getByText(title, { exact: true }) });

test("Different times on Mon & Fri, then Wed copied and reversed", async ({ page }) => {
  await page.goto("/profile/school-calendar");
  const dayA = typeRow(page, "Day A");
  await dayA.getByRole("button", { name: /Set times|Edit times/ }).click();
  let editor = page.getByTestId("times-editor");
  await editor.getByRole("button", { name: "+ Different times on…" }).click();
  let set = editor.getByTestId("time-set").last();
  await set.getByLabel("Monday").check();
  await set.getByLabel("Friday").check();
  await expect(set.locator("legend")).toHaveText("Mon & Fri");
  await set.getByText("Paste from the bell schedule").click();
  await set.getByLabel("Bell schedule to paste").fill("P1 8:00 9:15\nP2 9:25 10:40\nP3 10:50 12:05\nP4 1:10 PM 2:25 PM");
  await set.getByRole("button", { name: "Fill from paste" }).click();
  await expect(set.getByTestId("times-row")).toHaveCount(4);
  await set.getByRole("button", { name: "Save times" }).click();
  await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");
  await expect(dayA.getByTestId("time-sets-summary")).toHaveText("Mon & Fri");

  await dayA.getByRole("button", { name: "Edit times" }).click();
  editor = page.getByTestId("times-editor");
  // Only the weekday set: no "Every weekday" until asked.
  await expect(editor.getByTestId("time-set")).toHaveCount(1);
  await editor.getByRole("button", { name: "+ Different times on…" }).click();
  set = editor.getByTestId("time-set").last();
  // Monday and Friday already have their own times on Day A.
  await expect(set.getByLabel("Monday")).toBeDisabled();
  await expect(set.getByLabel("Friday")).toBeDisabled();
  await set.getByLabel("Wednesday").check();
  await set.getByLabel("Copy from…").selectOption({ label: "Day A · Mon & Fri" });
  await expect(set.getByRole("status")).toContainText("Copied from Day A · Mon & Fri");
  await set.getByRole("button", { name: "Reverse the order" }).click();
  await expect(set.getByLabel("School period, row 1")).toHaveValue("Period 4");
  await expect(set.getByLabel("Period 4 starts")).toHaveValue("08:00");
  await expect(set.getByLabel("Period 1 starts")).toHaveValue("13:10");
  await set.getByRole("button", { name: "Save times" }).click();
  await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");
  await expect(dayA.getByTestId("time-sets-summary")).toHaveText("Mon & Fri · Wed");

  // Saved: reopening shows both sets with their rows.
  await page.reload();
  await typeRow(page, "Day A").getByRole("button", { name: "Edit times" }).click();
  editor = page.getByTestId("times-editor");
  await expect(editor.locator('[data-testid="time-set"][data-weekdays="1,5"]').getByLabel("School period, row 1")).toHaveValue("Period 1");
  await expect(editor.locator('[data-testid="time-set"][data-weekdays="3"]').getByLabel("School period, row 1")).toHaveValue("Period 4");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("phone width: the times editor fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/profile/school-calendar");
  await typeRow(page, "Day A").getByRole("button", { name: "Edit times" }).click();
  await expect(page.getByTestId("times-editor")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
