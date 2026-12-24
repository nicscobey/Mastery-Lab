import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seed } from "./seed-data";

// Letter grades (docs/letter-grades-semesters-design.md, step 2), on the class
// grade's own class (e2e/grade-fixture.mjs), where Ana has 85%: a B. The
// school's own settings are only drafted here, never applied: every class in
// this database follows them.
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

test("the letter is beside the class grade: for the student, in Grades, on the student's page and in the export", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toHaveText("85%");
  await expect(page.getByTestId("class-grade-letter")).toHaveText("B");
  // Items and categories keep their percent only.
  await expect(page.getByTestId("class-grade-letter")).toHaveCount(1);
  await page.getByText("How your grade is worked out").click();
  await expect(page.getByTestId("letter-scale")).toContainText("B+ 86.45%");
  await expect(page.getByTestId("letter-scale")).toContainText("Grades round up from .45: 92.45% counts as 93, an A.");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test("the teacher sees it, and can turn it off and on for the class, but not change the scale", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  courseName = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  const row = page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });
  await expect(row.getByTestId("letter")).toHaveText("B");
  const csv = await (await page.request.get(`/classes/${made.courseId}/grades/export?unit=all`)).text();
  expect(csv).toContain("Student,Period,Class grade,Letter grade,");
  expect(csv).toContain("Ana Ortiz,Period 1,85,B,");
  await page.goto(`/classes/${made.courseId}/students/${made.anaId}`);
  await expect(page.getByTestId("student-class-grade").getByTestId("letter")).toHaveText("B");

  await page.goto(`/classes/${made.courseId}/settings`);
  const box = page.getByTestId("letter-setting");
  await expect(box).toContainText("Set by your school");
  await expect(box.getByRole("textbox")).toHaveCount(0);
  const letters = box.getByRole("switch", { name: "Show letter grades" });
  await expect(letters).toBeChecked();
  await letters.click();
  // "✓ Saved" is on the page all along, see-through until the save is done: wait for that, or leaving stops the save.
  await expect(box.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(row.getByTestId("class-grade")).toContainText("85%");
  await expect(row.getByTestId("letter")).toHaveCount(0);
  await page.goto(`/classes/${made.courseId}/settings`);
  await expect(letters).not.toBeChecked();
  await letters.click();
  await expect(box.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
});

test("an admin: a change waits for Apply; one class can differ and go back", async ({ page }) => {
  await signIn(page, made.admin);
  await page.goto("/admin/grading");
  const section = page.getByTestId("admin-grading");
  const school = section.getByTestId("grading-form").first();
  await expect(school.getByRole("radio", { name: "Plus and minus, from A to F" })).toBeChecked();
  await expect(school.getByRole("radio", { name: "Round up from .45" })).toBeChecked();
  await expect(school.getByTestId("scale-table").getByRole("row").nth(2)).toContainText("89.45%");

  // The school's: drafted, still there after a reload, undone.
  await school.getByRole("radio", { name: "Plain A to F" }).click();
  await expect(school.getByTestId("grading-pending")).toContainText("Not applied yet.");
  await expect(school.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await page.reload();
  await expect(school.getByRole("radio", { name: "Plain A to F" })).toBeChecked();
  await school.getByRole("button", { name: "Undo changes" }).click();
  await expect(school.getByTestId("grading-pending")).toHaveCount(0);
  await expect(school.getByRole("radio", { name: "Plus and minus, from A to F" })).toBeChecked();

  // One class, with its own scale: 85 becomes an A.
  const option = section.getByLabel("Class", { exact: true }).locator("option").filter({ hasText: courseName });
  await section.getByLabel("Class", { exact: true }).selectOption((await option.getAttribute("value"))!);
  await section.getByRole("button", { name: "Use different settings" }).click();
  // Its semester settings are in the same box, with their own Saved.
  const own = section.getByTestId("own-grading").filter({ hasText: courseName }).getByTestId("grading-form");
  await own.getByRole("radio", { name: "Make your own" }).click();
  const from = own.getByLabel("A starts at", { exact: true });
  await from.fill("89.5");
  await expect(own.getByRole("alert")).toContainText("Type a whole number from 0 to 100.");
  await expect(own.getByRole("button", { name: "Apply" })).toBeDisabled();
  await own.getByRole("radio", { name: "Plain A to F" }).click();
  await own.getByRole("radio", { name: "Make your own" }).click();
  await from.fill("85");
  await expect(own.getByTestId("grading-pending")).toContainText("Applying uses this for 2 students.");
  await expect(own.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await own.getByRole("button", { name: "Apply" }).click();
  await expect(own.getByTestId("grading-pending")).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test("the class uses its own scale, and the school's again once it goes back", async ({ page, browser }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await expect(page.getByTestId("class-grade-letter")).toHaveText("A");
  const theirs = await browser.newContext();
  const admin = await theirs.newPage();
  await signIn(admin, made.admin);
  await admin.goto("/admin/grading");
  const own = admin.getByTestId("own-grading").filter({ hasText: courseName });
  await own.getByRole("button", { name: "Go back to the school’s settings" }).click();
  await expect(own).toHaveCount(0);
  await theirs.close();
  await page.reload();
  await expect(page.getByTestId("class-grade-letter")).toHaveText("B");
  // A student has no Admin page.
  await page.goto("/admin");
  await expect(page).not.toHaveURL(/\/admin/);
});
