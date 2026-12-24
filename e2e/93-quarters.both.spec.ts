import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, saveChanges, settled } from "./helpers";
import { check } from "./look";
import { seed } from "./seed-data";

// Quarters and the other semester choices (docs/letter-grades-semesters-design.md,
// step 6), on the class grade's own class (e2e/grade-fixture.mjs), which gets
// its own dates and settings, so no other class changes. Ana, by weight:
// practice 100%, a shared quiz 75%, one that isn't shared.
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
/** The school's day, some days from now. */
const inDays = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(Date.now() + n * 86_400_000));
const ana = (page: Page) => page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });

test("the admin gives one class quarters, their dates, and a semester grade that averages them", async ({ page, browser }) => {
  // Two people signing in, and about twenty steps.
  test.setTimeout(120_000);
  const theirs = await browser.newContext();
  const teacher = await theirs.newPage();
  await signIn(teacher, made.teacher);
  await teacher.goto(`/classes/${made.courseId}/grades?unit=all`);
  courseName = (await teacher.getByRole("heading", { level: 1 }).innerText()).trim();
  await theirs.close();

  await signIn(page, made.admin);
  await page.goto("/admin/years/dates");
  const box = page.getByTestId("admin-semesters");
  const picker = box.getByLabel("Give a class its own dates");
  await expect(picker).toBeEnabled();
  await picker.selectOption((await picker.locator("option").filter({ hasText: courseName }).getAttribute("value"))!);
  const form = box.getByTestId("new-semesters");
  for (const [label, n] of [["Semester 1 starts", -6], ["Semester 1 ends", 4], ["Semester 2 starts", 5], ["Semester 2 ends", 12]] as const) await form.getByLabel(label).fill(inDays(n));
  await form.getByRole("button", { name: "Use these dates" }).click();
  const dates = box.getByTestId("own-semesters").filter({ hasText: courseName });
  await expect(dates).toBeVisible();
  await expect(dates.getByTestId("quarter-dates")).toHaveCount(0);

  await page.goto("/admin/grading");
  const grading = page.getByTestId("admin-grading");
  const add = grading.getByLabel("Class", { exact: true });
  await add.selectOption((await add.locator("option").filter({ hasText: courseName }).getAttribute("value"))!);
  await grading.getByRole("button", { name: "Use different settings" }).click();
  const rules = grading.getByTestId("own-grading").filter({ hasText: courseName }).getByTestId("semester-rules");
  await rules.getByLabel("Grades are given for").selectOption({ label: "Semesters and quarters" });
  await rules.getByLabel("Semester grade").selectOption({ label: "Set shares, with an exam" });
  await rules.getByLabel("Exam").fill("30");
  await expect(rules.getByRole("alert")).toHaveText("Not saved. The quarters and the exam have to add up to 100.");
  await rules.getByLabel("Semester grade").selectOption({ label: "Average of the quarters" });
  await rules.getByLabel("Year grade").selectOption({ label: "Average of the semesters" });
  await expect(rules.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await rules.getByRole("button", { name: "Apply" }).click();
  await expect(rules.getByTestId("rules-pending")).toHaveCount(0);

  await page.goto("/admin/years/dates");
  const quarters = dates.getByTestId("quarter-dates");
  await quarters.getByLabel("Quarter 1 ends").fill(inDays(4));
  await quarters.getByLabel("Quarter 3 ends").fill(inDays(8));
  await quarters.getByRole("button", { name: "Use these quarters" }).click();
  await expect(quarters.getByRole("alert")).toHaveText("Quarter 1 has to end inside Semester 1.");
  await quarters.getByLabel("Quarter 1 ends").fill(inDays(-3));
  await quarters.getByRole("button", { name: "Use these quarters" }).click();
  await expect(quarters).toContainText("Quarters are in use.");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test("the teacher: Grades opens on this quarter with the semester beside it; work moves between quarters", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  const chips = page.getByTestId("semester-chips");
  await expect(chips.getByRole("link")).toHaveText(["Quarter 1", "Quarter 2", "Semester 1", "Quarter 3", "Quarter 4", "Semester 2", "Year"]);
  await expect(chips.getByRole("link", { name: "Quarter 2" })).toHaveAttribute("aria-current", "page");
  await expect(ana(page).getByTestId("class-grade")).toContainText("85%");
  await expect(ana(page).getByTestId("beside")).toHaveText("Semester 1: 85% B");

  await page.getByRole("link", { name: "Moles practice" }).first().click();
  await page.getByRole("tab", { name: /Settings/ }).click();
  const counts = page.getByTestId("counts-in");
  await expect(counts.locator("option")).toHaveText(["Quarter 2 (from its due date)", "Quarter 1", "Quarter 2", "Quarter 3", "Quarter 4"]);
  await counts.selectOption({ label: "Quarter 1" });
  await saveChanges(page);

  // Quarter 1 is 100%, Quarter 2 is 75%: half each, whatever the categories weigh.
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(ana(page).getByTestId("class-grade")).toContainText("75%");
  await expect(ana(page).getByTestId("beside")).toHaveText("Semester 1: 87.5% B+");
  await page.goto(`/classes/${made.courseId}/settings`);
  await expect(page.getByTestId("semester-rules-text")).toContainText("A semester’s grade is the average of its quarters.");
});

test("the student: what the semester and the year are made of", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toHaveText("75%");
  await expect(page.getByTestId("my-class-grade")).toContainText("Semester 1: 87.5% B+.");
  await page.getByTestId("semester-chips").getByRole("link", { name: "Semester 1" }).click();
  await expect(page.getByTestId("class-grade-number")).toHaveText("87.5%");
  await expect(page.getByTestId("grade-parts").getByRole("listitem")).toHaveText([/Quarter 1 · 50%\s*100%/, /Quarter 2 · 50%\s*75%/]);
  await page.getByTestId("semester-chips").getByRole("link", { name: "Year" }).click();
  await expect(page.getByTestId("class-grade-number")).toHaveText("87.5%");
  await expect(page.getByTestId("grade-parts")).toContainText("No grade yet");
  await expect(page.locator("body")).not.toContainText(/master/i);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

// docs/ux-principles.md §11, with every new part on the page: chips, letters, parts and settings.
test("the pages this added: easy to see at every size", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "measured once");
  test.setTimeout(240_000);
  await signIn(page, made.teacher);
  await check(page, "quarter-grades", `/classes/${made.courseId}/grades?unit=all`);
  await check(page, "quarter-settings", `/classes/${made.courseId}/settings`);
  await check(page, "quarter-student", `/classes/${made.courseId}/students/${made.anaId}?semester=1`);
  await page.context().clearCookies();
  await signIn(page, made.student);
  await check(page, "quarter-my-grades", `/classes/${made.courseId}/grades?semester=1`);
  await page.context().clearCookies();
  await signIn(page, made.admin);
  await check(page, "admin-years", "/admin/years");
  await check(page, "admin-year-dates", "/admin/years/dates");
  await check(page, "admin-new-classes", "/admin/classes/new");
  await check(page, "admin-grading", "/admin/grading");
});
