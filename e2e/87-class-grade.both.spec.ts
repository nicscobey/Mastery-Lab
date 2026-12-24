import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, saveChanges, settled, unit } from "./helpers";
import { seed } from "./seed-data";

// The class grade (docs/class-grade-design.md), on its own class
// (e2e/grade-fixture.mjs): Practice 40%, Tests 60%. Ana has practice 100, a
// shared quiz 75 and an unshared quiz 0. She and her teacher both see
// 100×.4 + 75×.6 = 85; with the unshared quiz it would be 62.5.
test.describe.configure({ mode: "serial" });

type Made = { teacher: string; student: string; anaId: string; courseId: string; periodId: string; handInId: string; labId: string; looseId: string };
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
  await expect(categories.nth(0)).toContainText("Practice · 40%");
  await expect(categories.nth(0)).toContainText("100%");
  await expect(categories.nth(0)).toContainText("10 of 10 points");
  await expect(categories.nth(1)).toContainText("Tests · 60%");
  await expect(categories.nth(1)).toContainText("75%");

  await expect(page.getByTestId("missing-items").getByTestId("grade-item")).toHaveCount(1);
  await expect(items(page, "Extra practice")).toContainText("Doesn’t count toward your class grade");
  await expect(items(page, "Shared quiz")).toContainText("3 of 4");
  await expect(items(page, "Hidden quiz")).toContainText("Your teacher hasn’t shared this score yet");
  await expect(items(page, "Hidden quiz")).not.toContainText("%");
  // Nor in what the page was sent.
  const html = await (await page.request.get(`/classes/${made.courseId}/grades`)).text();
  expect(html).not.toContain("62.5");
  await expect(page.locator("body")).not.toContainText(/master/i);

  await page.getByText("How your grade is worked out").click();
  await expect(page.getByTestId("how-grade-works")).toContainText("so bigger items count more");
  await items(page, "Moles practice").getByRole("button", { name: /Moles practice/ }).click();
  await items(page, "Moles practice").getByRole("link", { name: "Open the practice" }).click();
  await expect(page).toHaveURL(/\/assignments\//);
});

test("the student's page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toBeVisible();
  // The grade with its categories, then what to do next, then the scores, Missing first.
  const top = async (id: string) => (await page.getByTestId(id).first().boundingBox())!.y;
  expect(await top("class-grade-number")).toBeLessThan(await top("grade-category"));
  expect(await top("grade-category")).toBeLessThan(await top("what-if"));
  expect(await top("what-if")).toBeLessThan(await top("missing-items"));
  expect(await top("missing-items")).toBeLessThan(await top("graded-items"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("the teacher: the column (shared scores only), the breakdown, and a category picked in the notice", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  const row = page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });
  await expect(page.getByTestId("class-grade-column")).toContainText("Class grade");
  await expect(row.getByTestId("class-grade")).toContainText("85%");
  await expect(row.getByTestId("class-grade")).toContainText("1 score not shared");
  await expect(row.getByTestId("grades-cell").filter({ hasText: "Not shared yet" })).toHaveCount(1);
  await expect(page.getByTestId("class-grade-rule")).toContainText("Practice 40% · Tests 60%");
  // One number, not two: All units has no separate average.
  await expect(page.getByRole("columnheader", { name: /average/i })).toHaveCount(0);

  await row.getByTestId("class-grade").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/students/${made.anaId}.*#class-grade$`));
  const summary = page.getByTestId("student-class-grade");
  await expect(summary).toContainText("85%");
  await expect(summary.getByTestId("not-shared")).toHaveText("1 score isn’t in it: not shared with the student yet.");

  // Extra practice (Missing, 0) isn't counted until it has a category: then practice is 50.
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  const notice = page.getByTestId("uncategorized");
  await notice.getByText("1 graded item isn’t in the class grade: no category").click();
  await notice.getByLabel("Extra practice").selectOption({ label: "Practice" });
  await expect(page.getByTestId("toast")).toContainText("“Extra practice” now counts in Practice.");
  await expect(row.getByTestId("class-grade")).toContainText("65%");
  await expect(notice).toHaveCount(0);

  // Worth 30 points, not 10, it counts for more: 10 of 40 is 25.
  await page.goto(`/classes/${made.courseId}/practice/${made.looseId}?tab=settings`);
  const points = page.getByTestId("item-points");
  await points.fill("30");
  await points.press("Enter");
  await saveChanges(page);
  // It's graded in a period, so it can't lose its category: nothing saves, and it can go back.
  await page.getByTestId("category").selectOption({ label: "Not graded" });
  await page.getByTestId("save-changes").click();
  await expect(page.getByTestId("save-problem")).toContainText(/Gradebook category: .*graded in a period, so it needs a category/);
  await page.getByTestId("cancel-one").click();
  await expect(page.getByTestId("save-bar")).toHaveCount(0);
  await expect(page.getByTestId("category").locator("option:checked")).toContainText("Practice");
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(row.getByTestId("class-grade")).toContainText("55%");
});

test("excusing work: the details or EX, the score kept but not counted, what the student sees, and stopping it", async ({ page, browser }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  const row = page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });
  const grade = row.getByTestId("class-grade");
  await expect(grade).toContainText("55%");

  // Missing work, with the button: 100×.4 + 75×.6 = 85.
  const cell = (title: string) => row.getByRole("gridcell", { name: `Ana Ortiz, ${title}` });
  await settled(page);
  await cell("Extra practice").click();
  await page.keyboard.press("Space");
  const status = page.getByTestId("grade-panel").getByRole("group", { name: "Status" });
  await expect(status.getByRole("radio", { name: "Missing" })).toBeChecked();
  await status.getByRole("radio", { name: "Excused" }).check();
  await expect(page.getByTestId("toast")).toContainText("Ana Ortiz, Extra practice: Excused");
  await expect(cell("Extra practice")).toHaveText(/^Excused/);
  await expect(grade).toContainText("85%");

  // Scored work, typing EX in its cell: only the practice is left.
  await cell("Shared quiz").click();
  await page.keyboard.type("ex");
  await page.keyboard.press("Enter");
  await expect(cell("Shared quiz").getByTestId("grades-cell-text")).toHaveText("Excused");
  await expect(grade).toContainText("100%");

  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, made.student);
  await student.goto(`/classes/${made.courseId}/grades`);
  await settled(student);
  await expect(student.getByTestId("class-grade-number")).toHaveText("100%");
  await expect(student.getByTestId("missing-items")).toHaveCount(0);
  await expect(items(student, "Extra practice")).toContainText("Excused");
  await expect(items(student, "Shared quiz")).toContainText("Excused");
  await items(student, "Shared quiz").getByRole("button", { name: /Shared quiz/ }).click();
  await items(student, "Shared quiz").getByRole("link").click();
  await expect(student.getByTestId("excused-note")).toContainText("Your teacher excused you from this quiz: it won’t count toward your grade.");
  await student.goto(`/classes/${made.courseId}/grades`);
  await items(student, "Extra practice").getByRole("button", { name: /Extra practice/ }).click();
  await items(student, "Extra practice").getByRole("link").click();
  await expect(student.getByTestId("excused-note")).toContainText("You can still practice.");
  await theirs.close();

  // Stopping brings back the score, and Missing.
  for (const title of ["Shared quiz", "Extra practice"]) {
    await cell(title).click();
    await status.getByRole("radio", { name: "None" }).check();
    await expect(cell(title)).toContainText(title === "Shared quiz" ? "3 / 4" : "Missing");
  }
  await expect(grade).toContainText("55%");
});

test("a hand-in and a lab need a category before they're assigned; picking one there is enough", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/hand-ins/${made.handInId}?tab=periods`);
  await closeTour(page);
  const plan = page.getByTestId("hand-in-assign");
  await expect(plan.getByTestId("hand-in-assign-submit")).toHaveText("Pick a grade category first");
  await expect(plan.getByTestId("hand-in-assign-submit")).toBeDisabled();
  await plan.getByLabel("Grade category").selectOption({ label: "Tests" });
  await expect(plan.getByTestId("hand-in-assign-submit")).toHaveText("Choose periods");
  await plan.getByRole("checkbox").check();
  await plan.getByTestId("hand-in-assign-submit").click();
  await acceptConfirm(page, /now\? Students can start right away\. No due date is set\.$/);
  await expect(page.getByText("Assigned to every period of this class.")).toBeVisible();

  await page.goto(`/classes/${made.courseId}/labs/${made.labId}`);
  const form = page.getByTestId("lab-assign-form");
  await expect(form.getByTestId("category-first")).toContainText("Graded work needs a category");
  await expect(form.getByRole("button", { name: "Pick a grade category first" })).toBeDisabled();
  await page.getByTestId("lab-item-grading").getByLabel("Grade category").selectOption({ label: "Practice" });
  await form.getByRole("checkbox").check();
  await expect(form.getByRole("button", { name: /^Open to .+ now$/ })).toBeEnabled();
  await expect(form.getByTestId("category-first")).toHaveCount(0);
});

test("adding a lab with Assign now asks for its category too", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/units`);
  await closeTour(page);
  await unit(page, "Moles").getByText("+ Add to unit").click();
  await page.getByRole("button", { name: /^Lab here/ }).click();
  const picker = page.getByTestId("lab-picker");
  await picker.getByTestId("assign-now-toggle").check();
  const category = picker.getByTestId("assign-now-category");
  await expect(category.locator("option:checked")).toHaveText("Choose a category");
  // Not graded needs none.
  await picker.getByRole("radio", { name: /^Not graded/ }).check();
  await expect(category).toHaveCount(0);
  await picker.getByRole("radio", { name: /^Score/ }).check();
  await category.selectOption({ label: "Practice" });
  await picker.getByLabel("Due", { exact: true }).fill("2099-01-05T15:00");
  await picker.getByTestId("assign-now").getByRole("checkbox", { name: /^Period/ }).check();
  await picker.getByTestId("lab-picker-add").first().click();
  await acceptConfirm(page);
  await expect(picker).toBeHidden();
  // The unit already has a lab, not assigned: open the new one, once it's listed.
  await unit(page, "Moles").locator(`a[href*="/labs/"]:not([href*="${made.labId}"])`).click();
  await expect(page).toHaveURL(/\/labs\//);
  await expect(page.getByTestId("lab-item-grading").getByLabel("Grade category").locator("option:checked")).toHaveText("Practice");
  await expect(page.getByTestId("lab-period-row")).toContainText("Graded on the score");
});
