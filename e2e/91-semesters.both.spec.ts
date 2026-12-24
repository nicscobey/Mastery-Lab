import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, saveChanges, settled } from "./helpers";
import { seed } from "./seed-data";

// Semesters (docs/letter-grades-semesters-design.md, step 4), on the class
// grade's own class (e2e/grade-fixture.mjs): Ana has 85%, from a practice
// (100%) and a quiz (75%). The admin gives only this class dates: the school's
// reach every class in this database.
test.describe.configure({ mode: "serial" });

type Made = { admin: string; teacher: string; student: string; courseId: string; anaId: string };
let made: Made;
let courseName = "";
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
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const ana = (page: Page) => page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });

test("the admin gives one class its own dates; wrong ones are refused in words", async ({ page, browser }) => {
  const theirs = await browser.newContext();
  const teacher = await theirs.newPage();
  await signIn(teacher, made.teacher);
  await teacher.goto(`/classes/${made.courseId}/grades?unit=all`);
  courseName = (await teacher.getByRole("heading", { level: 1 }).innerText()).trim();
  await expect(teacher.getByTestId("semester-chips")).toHaveCount(0);
  await theirs.close();

  await signIn(page, made.admin);
  await page.goto("/admin/years/dates");
  const box = page.getByTestId("admin-semesters");
  const picker = box.getByLabel("Give a class its own dates");
  const option = picker.locator("option").filter({ hasText: courseName });
  await expect(picker).toBeEnabled();
  await picker.selectOption((await option.getAttribute("value"))!);
  const form = box.getByTestId("new-semesters");
  // Today is in Semester 1, and so is everything in the class.
  await form.getByLabel("Semester 1 starts").fill(inDays(-1));
  await form.getByLabel("Semester 1 ends").fill(inDays(2));
  await form.getByLabel("Semester 2 starts").fill(inDays(2));
  await form.getByLabel("Semester 2 ends").fill(inDays(4));
  await form.getByRole("button", { name: "Use these dates" }).click();
  await expect(form.getByRole("alert")).toHaveText("Semester 2 has to start after Semester 1 ends.");
  await form.getByLabel("Semester 2 starts").fill(inDays(3));
  await form.getByRole("button", { name: "Use these dates" }).click();
  const own = box.getByTestId("own-semesters").filter({ hasText: courseName });
  await expect(own.getByTestId("semester-status")).toContainText("In use. Semester 1 ends");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test('the teacher: Grades opens on this semester; "Counts in" moves an item to the other', async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  const chips = page.getByTestId("semester-chips");
  await expect(chips.getByRole("link", { name: "Semester 1" })).toHaveAttribute("aria-current", "page");
  await expect(ana(page).getByTestId("class-grade")).toContainText("85%");

  await page.getByRole("link", { name: "Moles practice" }).first().click();
  await page.getByRole("tab", { name: /Settings/ }).click();
  const counts = page.getByTestId("counts-in");
  await expect(counts).toHaveValue("");
  await expect(counts.locator("option").first()).toHaveText("Semester 1 (from its due date)");
  await counts.selectOption({ label: "Semester 2" });
  await saveChanges(page);
  await page.reload();
  await expect(counts).toHaveValue("2");

  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(ana(page).getByTestId("class-grade")).toContainText("75%");
  await expect(page.getByRole("columnheader").filter({ hasText: "Moles practice" })).toHaveCount(0);
  await chips.getByRole("link", { name: "Semester 2" }).click();
  await expect(ana(page).getByTestId("class-grade")).toContainText("100%");
  await expect(page.getByRole("columnheader").filter({ hasText: "Shared quiz" })).toHaveCount(0);
  const csv = await (await page.request.get(`/classes/${made.courseId}/grades/export?unit=all&semester=2`)).text();
  expect(csv).toContain("Moles practice");
  expect(csv).not.toContain("Shared quiz");
  await page.goto(`/classes/${made.courseId}/students/${made.anaId}?semester=2`);
  await expect(page.getByTestId("student-class-grade")).toContainText("Semester 2 grade");
  await expect(page.getByTestId("student-class-grade")).toContainText("100%");
});

test("the student: this semester's grade, the other one tap away, and work for a semester that hasn't started", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toHaveText("75%");
  await expect(page.getByText("Semester 1 grade so far")).toBeVisible();
  await page.getByTestId("semester-chips").getByRole("link", { name: "Semester 2" }).click();
  await expect(page.getByTestId("class-grade-number")).toHaveText("100%");
  await expect(page.getByText("Semester 2 hasn’t started: this work counts there, not in Semester 1.")).toBeVisible();
  await page.getByText("How your grade is worked out").click();
  await expect(page.getByTestId("how-grade-works")).toContainText("Each semester has its own grade.");
  await expect(page.locator("body")).not.toContainText(/master/i);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test("a class that runs for one semester has one grade again", async ({ page }) => {
  await signIn(page, made.admin);
  await page.goto("/admin/classes");
  // The list shows 50 at a time.
  await page.getByRole("searchbox", { name: "Find a class" }).fill(courseName);
  const change = page.getByRole("button", { name: `Change when ${courseName} meets` });
  await change.click();
  const meets = page.getByTestId("meets");
  await expect(meets.getByRole("radio", { name: /^All year/ })).toBeChecked();
  await meets.getByRole("radio", { name: /^Semester 1 only/ }).check();
  await meets.getByRole("button", { name: "Save" }).click();
  await expect(meets).toHaveCount(0);
  await expect(page.getByRole("row").filter({ has: change })).toContainText("Semester 1");
  await page.context().clearCookies();
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(page.getByTestId("semester-chips")).toHaveCount(0);
  await expect(ana(page).getByTestId("class-grade")).toContainText("85%");
});
