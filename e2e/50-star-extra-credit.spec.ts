import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// Game mode, step 3: extra credit for stars (docs/game-mode-design.md, GS3).
// Its own class (e2e/stars-fixture.mjs): unit Moles, and Mia Chen with 3
// stars. Off until the teacher adds it; its own column in Grades and the
// export; students don't see it until the due date unless the teacher shows
// it.

type Made = { teacher: string; student: string; studentId: string; courseId: string; practiceP1: string };
let made: Made;

test.beforeAll(() => {
  made = JSON.parse(execFileSync("node", ["e2e/stars-fixture.mjs", seed.password], { encoding: "utf8" }));
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}

test("the teacher adds extra credit for a unit; Grades and the export show it; students see it only when shown", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, made.teacher);
  const student = await (await browser.newContext()).newPage();
  await signIn(student, made.student);
  await student.goto(`/classes/${made.courseId}/work`);
  await expect(student.getByTestId("student-unit").first()).toBeVisible();
  await expect(student.getByTestId("student-extra-credit")).toHaveCount(0);

  // Off until added.
  await page.goto(`/classes/${made.courseId}/settings`);
  await closeTour(page);
  const card = page.getByTestId("star-extra-credit");
  await expect(card.getByTestId("extra-credit-item")).toHaveCount(0);
  await card.getByTestId("extra-credit-for").selectOption({ label: "Moles" });
  await card.getByTestId("extra-credit-add").click();
  const item = card.getByTestId("extra-credit-item");
  await expect(item).toHaveCount(1);
  await expect(item.locator("legend")).toHaveText("Unit: Moles");
  await item.getByTestId("extra-credit-target").fill("10");
  await item.getByTestId("extra-credit-target").blur();
  await expect(item.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(card).not.toContainText(/master/i);

  // Kept: a fresh load shows it with 2 points and a target of 10.
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("extra-credit-target")).toHaveValue("10", { timeout: 2_000 });
  }).toPass();
  await expect(page.getByTestId("extra-credit-points")).toHaveValue("2");

  // Grades: its own column; 3 stars of 10 is 0.6 of 2 points.
  await page.goto(`/classes/${made.courseId}/grades`);
  const column = page.getByTestId("grades-extra-column");
  await expect(column).toContainText("Extra credit");
  await expect(column).toContainText("Moles stars");
  await expect(column).toContainText("Practice · up to 2 points");
  const row = page.getByTestId("grades-row").filter({ hasText: "Mia Chen" });
  await expect(row.getByTestId("grades-extra")).toHaveText("0.6 / 2");
  const csv = await (await page.request.get(`/classes/${made.courseId}/grades/export`)).text();
  expect(csv).toContain("Extra credit: Moles stars (Practice)");
  expect(csv).toMatch(/Mia Chen,[^\r\n]*,0\.6\r\n/);

  // Before the due date students don't see it, until the teacher shows it.
  await student.reload();
  await expect(student.getByTestId("student-unit").first()).toBeVisible();
  await expect(student.getByTestId("student-extra-credit")).toHaveCount(0);
  await page.goto(`/classes/${made.courseId}/settings`);
  await page.getByTestId("extra-credit-show").check();
  await expect(page.getByTestId("extra-credit-item").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(async () => {
    await student.reload();
    await expect(student.getByTestId("student-extra-credit")).toHaveText("Extra credit: Moles stars · 0.6 / 2 points", { timeout: 2_000 });
  }).toPass();
  await page.getByTestId("extra-credit-show-target").check();
  await expect(async () => {
    await student.reload();
    await expect(student.getByTestId("student-extra-credit")).toContainText("3 of 10 stars", { timeout: 2_000 });
  }).toPass();
  await student.context().close();
});
