import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seed } from "./seed-data";

// Drop the lowest (docs/letter-grades-semesters-design.md, step 3), on the
// class grade's own class (e2e/grade-fixture.mjs). Ana: Practice 40%, one done
// (100%) and, once it has a category, one Missing; Tests 60%, 75% and a score
// that isn't shared.
test.describe.configure({ mode: "serial" });

type Made = { teacher: string; student: string; courseId: string; anaId: string };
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
const ana = (page: Page) => page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" });

test("the teacher: a number for a category waits until it's applied, then the score that hurts most says Dropped", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  const notice = page.getByTestId("uncategorized");
  await notice.getByText("1 graded item isn’t in the class grade: no category").click();
  await notice.getByLabel("Extra practice").selectOption({ label: "Practice" });
  await expect(ana(page).getByTestId("class-grade")).toContainText("65%");

  await page.goto(`/classes/${made.courseId}/settings`);
  const drop = page.getByLabel("Practice: scores to drop");
  const waiting = page.getByTestId("drops-waiting");
  await expect(drop).toBeEnabled();
  await expect(drop).toHaveValue("0");
  await expect(page.getByTestId("drop-lowest")).toHaveCount(0);
  await drop.fill("x");
  await expect(page.getByTestId("drop-lowest").getByRole("alert")).toContainText("Not saved: drop a whole number of scores, from 0 to 20.");
  await drop.fill("1");
  // Ben has two Missing practices: 0% with one dropped too.
  await expect(waiting).toContainText("Not applied yet: changes 1 student’s grade.");
  // Still waiting after a reload, and nothing has changed.
  await page.reload();
  await expect(waiting).toContainText("changes 1 student’s grade.");
  await expect(drop).toHaveValue("1");
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(ana(page).getByTestId("class-grade")).toContainText("65%");
  await page.goto(`/classes/${made.courseId}/settings`);
  await waiting.getByRole("button", { name: "Undo changes" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(drop).toHaveValue("0");
  await drop.fill("1");
  await waiting.getByRole("button", { name: "Apply to 1 grade" }).click();
  await expect(page.getByTestId("toast")).toContainText("Applied. 1 grade changed.");
  await expect(waiting).toHaveCount(0);

  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await expect(ana(page).getByTestId("class-grade")).toContainText("85%");
  await expect(ana(page).getByTestId("grades-cell").filter({ hasText: "Dropped" })).toHaveCount(1);
  await expect(ana(page).getByTestId("grades-cell").filter({ hasText: "Dropped" })).toContainText("Missing");
  await expect(page.getByTestId("class-grade-rule")).toContainText("The lowest score in Practice is dropped.");
  await page.goto(`/classes/${made.courseId}/students/${made.anaId}`);
  await expect(page.getByTestId("student-class-grade")).toContainText("from 1 graded item, with 1 score dropped");
});

test("the student: their Missing work stays in the list, dropped for now; one shared score is never dropped", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toHaveText("85%");
  await expect(page.getByTestId("missing-items").getByTestId("grade-item")).toContainText("Dropped for now. You can still hand it in.");
  await expect(page.getByTestId("grade-category").first()).toContainText("with 1 score dropped");
  await page.getByText("How your grade is worked out").click();
  await expect(page.getByTestId("how-grade-works")).toContainText("The lowest score in Practice is dropped.");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("a hidden score isn't hinted at: with one shared score in Tests, dropping one there changes nothing", async ({ page, browser }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/settings`);
  const waiting = page.getByTestId("drops-waiting");
  await page.getByLabel("Tests: scores to drop").fill("1");
  await expect(waiting).toContainText("Not applied yet: no grade changes.");
  await waiting.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(waiting).toHaveCount(0);
  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, made.student);
  await student.goto(`/classes/${made.courseId}/grades`);
  await expect(student.getByTestId("class-grade-number")).toHaveText("85%");
  await expect(student.getByTestId("grade-item").filter({ hasText: "Shared quiz" })).not.toContainText("Dropped");
  await theirs.close();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
