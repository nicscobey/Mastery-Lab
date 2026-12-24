import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { check } from "./look";
import { seed } from "./seed-data";

// Closing a semester (docs/letter-grades-semesters-design.md, step 5), on the
// class grade's own class (e2e/grade-fixture.mjs), given its own dates so its
// Semester 1 ends today. Ana: a practice (100%), a shared quiz (75%) and one
// that isn't shared (0%): 85% for now, 62.5% with every score in it.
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
/** Semester 1's line on Admin › School years, this year. */
const term1 = (page: Page) => page.getByTestId("term-1").first();

test("the semester ends: the class's Dashboard says what's left, and the teacher says their grades are ready", async ({ page, browser }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}`);
  courseName = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  await expect(page.getByTestId("semester-ended")).toHaveCount(0);

  const theirs = await browser.newContext();
  const admin = await theirs.newPage();
  await signIn(admin, made.admin);
  await admin.goto("/admin/years/dates");
  const box = admin.getByTestId("admin-semesters");
  const picker = box.getByLabel("Give a class its own dates");
  await expect(picker).toBeEnabled();
  await picker.selectOption((await picker.locator("option").filter({ hasText: courseName }).getAttribute("value"))!);
  const form = box.getByTestId("new-semesters");
  for (const [label, n] of [["Semester 1 starts", -1], ["Semester 1 ends", 0], ["Semester 2 starts", 1], ["Semester 2 ends", 2]] as const) await form.getByLabel(label).fill(inDays(n));
  await form.getByRole("button", { name: "Use these dates" }).click();
  await expect(box.getByTestId("own-semesters").filter({ hasText: courseName })).toBeVisible();
  await admin.goto("/admin/years");
  await term1(admin).getByRole("button", { name: "Close Semester 1" }).click();
  await expect(admin.getByTestId("not-ready").filter({ hasText: courseName })).toContainText("1 score isn’t shared");
  await theirs.close();

  await page.reload();
  const card = page.getByTestId("semester-ended");
  await expect(card).toContainText("Semester 1 has ended. 1 score isn’t shared.");
  await card.getByRole("link").click();
  await closeTour(page);
  await expect(ana(page).getByTestId("class-grade")).toContainText("85%");
  const closing = page.getByTestId("semester-closing");
  await closing.getByRole("button", { name: "My grades are ready" }).click();
  await expect(closing).toContainText("You said your Semester 1 grades are ready.");
  await expect(closing.getByTestId("changed-since")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test("the admin closes it, seeing counts and no student", async ({ page }) => {
  await signIn(page, made.admin);
  await page.goto("/admin/years");
  await expect(page.getByTestId("admin-page")).not.toContainText("Ana Ortiz");
  await term1(page).getByRole("button", { name: "Close Semester 1" }).click();
  const closing = page.getByTestId("close-term");
  await expect(closing.getByTestId("not-ready").filter({ hasText: courseName })).toHaveCount(0);
  await closing.getByRole("button", { name: /^Close \d+ class/ }).click();
  await expect(closing).toHaveCount(0);
  await term1(page).getByRole("button", { name: "Reopen…" }).click();
  await expect(page.getByTestId("closed-class").filter({ hasText: courseName })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
});

test("the student doesn't see a closed grade with a score that isn't shared", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades?semester=1`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toHaveText("Not shared yet");
  await expect(page.getByTestId("my-class-grade")).toContainText("Semester 1 grade · Closed");
  await expect(page.locator("body")).not.toContainText("62.5%");
});

test("the teacher: the saved grade stays when something changes, and Ask to update sends it to the admin", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all&semester=1`);
  await closeTour(page);
  await expect(ana(page).getByTestId("class-grade")).toContainText("62.5%");
  const closing = page.getByTestId("semester-closing");
  await expect(closing).toContainText("Semester 1 is closed.");
  await expect(closing.getByTestId("would-be")).toHaveCount(0);

  await settled(page);
  await ana(page).getByTestId("grades-cell").filter({ hasText: "Not shared yet" }).click();
  await page.keyboard.type("ex");
  await page.keyboard.press("Enter");
  const change = closing.getByTestId("would-be").getByRole("listitem").filter({ hasText: "Ana Ortiz" });
  await expect(change).toContainText("closed with 62.5% D, would now be 85% B");
  await expect(ana(page).getByTestId("class-grade")).toContainText("62.5%");
  await change.getByRole("button", { name: "Ask to update Ana Ortiz’s grade" }).click();
  await expect(change).toContainText("Asked. Waiting for an admin.");
});

test("the admin sees both grades and updates it; the student sees their final grade", async ({ page, browser, browserName }) => {
  await signIn(page, made.admin);
  await page.goto("/admin/years");
  const request = page.getByTestId("update-request").filter({ hasText: courseName });
  await expect(request).toContainText("from 62.5% D to 85% B");
  await request.getByRole("button", { name: "Change the grade" }).click();
  await expect(request).toHaveCount(0);

  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, made.student);
  await student.goto(`/classes/${made.courseId}/grades?semester=1`);
  await settled(student);
  await expect(student.getByTestId("class-grade-number")).toHaveText("85%");
  await expect(student.getByTestId("class-grade-letter")).toHaveText("B");
  await expect(student.getByTestId("my-class-grade")).toContainText("This is your final grade.");
  await expect(student.locator("body")).not.toContainText(/master/i);
  if (browserName === "chromium") await check(student, "closed-student-grades", `/classes/${made.courseId}/grades?semester=1`);
  await theirs.close();

  // Reopened, it's the teacher's to finish again.
  await term1(page).getByRole("button", { name: "Reopen…" }).click();
  const closed = page.getByTestId("closed-class").filter({ hasText: courseName });
  await closed.getByRole("button", { name: /^Reopen/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^Reopen/ }).click();
  await expect(closed).toHaveCount(0);
});
