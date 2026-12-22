import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seed } from "./seed-data";

// The class grade (docs/class-grade-design.md), on its own class
// (e2e/grade-fixture.mjs): Practice 40%, Tests 60%. Ana has practice 100, a
// shared quiz 75 and an unshared quiz 0. She sees 100×.4 + 75×.6 = 85; her
// teacher, 100×.4 + 37.5×.6 = 62.5.
test.describe.configure({ mode: "serial" });

type Made = { teacher: string; student: string; anaId: string; courseId: string; periodId: string };
let made: Made;
test.beforeAll(() => {
  test.setTimeout(90_000);
  made = JSON.parse(execFileSync("node", ["e2e/grade-fixture.mjs", seed.password], { encoding: "utf8" }));
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}
const items = (page: Page, title: string) => page.getByTestId("grade-item").filter({ hasText: title });

test("a student's Grades page: the grade, categories, Missing first, and nothing about the unshared score", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}`);
  await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Grades" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${made.courseId}/grades$`));
  await expect(page.getByRole("link", { name: "Grades", exact: true })).toHaveAttribute("aria-current", "page");
  await settled(page);

  await expect(page.getByTestId("class-grade-number")).toHaveText("85%");
  await expect(page.getByTestId("my-class-grade")).toContainText("From 2 graded items. 1 item you handed in isn’t in it yet.");
  const categories = page.getByTestId("grade-category");
  await expect(categories.nth(0)).toContainText("Practice · 40% of the grade");
  await expect(categories.nth(0)).toContainText("100%");
  await expect(categories.nth(1)).toContainText("Tests · 60% of the grade");
  await expect(categories.nth(1)).toContainText("75%");

  await expect(page.getByTestId("missing-items").getByTestId("grade-item")).toHaveCount(1);
  await expect(items(page, "Extra practice")).toContainText("Doesn’t count toward your class grade");
  await expect(items(page, "Shared quiz")).toContainText("75% · 3 / 4");
  await expect(items(page, "Hidden quiz")).toContainText("Your teacher hasn’t shared this score yet");
  await expect(items(page, "Hidden quiz")).not.toContainText("%");
  // Nor in what the page was sent.
  const html = await (await page.request.get(`/classes/${made.courseId}/grades`)).text();
  expect(html).not.toContain("62.5");
  await expect(page.locator("body")).not.toContainText(/master/i);

  await page.getByText("How your grade is worked out").click();
  await expect(page.getByTestId("how-grade-works")).toContainText("Each category is the average of its graded items");
  await items(page, "Moles practice").getByRole("link").click();
  await expect(page).toHaveURL(/\/assignments\//);
});

test("the student's page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toBeVisible();
  // Missing work comes right after the grade, above the categories.
  const top = async (id: string) => (await page.getByTestId(id).first().boundingBox())!.y;
  expect(await top("class-grade-number")).toBeLessThan(await top("missing-items"));
  expect(await top("missing-items")).toBeLessThan(await top("grade-category"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("the teacher: the column, what the student sees, the breakdown, and a category picked in the notice", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  const row = page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });
  await expect(page.getByTestId("class-grade-column")).toContainText("Class grade");
  await expect(row.getByTestId("class-grade")).toContainText("62.5%");
  await expect(row.getByTestId("class-grade")).toContainText("Student sees 85%");
  await expect(page.getByTestId("class-grade-rule")).toContainText("Practice 40% · Tests 60%");
  // One number, not two: All units has no separate average.
  await expect(page.getByRole("columnheader", { name: /average/i })).toHaveCount(0);

  await row.getByTestId("class-grade").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/students/${made.anaId}.*#class-grade$`));
  const summary = page.getByTestId("student-class-grade");
  await expect(summary).toContainText("62.5%");
  await expect(summary.getByTestId("student-sees")).toHaveText("Ana Ortiz sees 85%: 1 score not shared yet.");

  // Extra practice (Missing, 0) isn't counted until it has a category: then practice is 50.
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  const notice = page.getByTestId("uncategorized");
  await notice.getByText("1 graded item isn’t in the class grade: no category").click();
  await notice.getByLabel("Extra practice").selectOption({ label: "Practice" });
  await expect(page.getByTestId("toast")).toContainText("“Extra practice” now counts in Practice.");
  await expect(row.getByTestId("class-grade")).toContainText("42.5%");
  await expect(notice).toHaveCount(0);
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(row.getByTestId("class-grade")).toContainText("62.5%");
  await expect(notice).toHaveCount(1);
});
