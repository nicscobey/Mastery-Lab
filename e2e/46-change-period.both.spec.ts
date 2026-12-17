import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// Practice progress follows a student to a new period
// (docs/carry-progress-design.md): what the teacher reads before moving them,
// and what the student finds afterward.

type Made = { teacher: string; student: string; studentId: string; courseId: string; p3: string; p5: string; moles5: string };
let made: Made;

test.beforeAll(() => {
  made = JSON.parse(execFileSync("node", ["e2e/carry-fixture.mjs", seed.password], { encoding: "utf8" }));
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}

test("the teacher reads what continues and what stays, then moves them; the student carries on where they were", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, made.teacher);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/classes/${made.courseId}/students/${made.studentId}`);
  const summary = page.getByTestId("carry-summary");
  await expect(summary).toHaveText("Practices the new period also has continue there. Their work in Period 3 is kept.");
  await page.getByLabel("Period", { exact: true }).selectOption(made.p5);
  await expect(summary.locator("p")).toHaveText([
    "1 practice continues in Period 5, with the work done in Period 3 and its real dates.",
    "1 practice isn't assigned in Period 5, so it stays with Period 3.",
    "Labs and assessments stay with Period 3.",
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "fits a phone").toBe(true);
  await page.getByRole("button", { name: "Change period" }).click();
  await expect(page.getByText(/^Period 5 · last active/)).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/classes/${made.courseId}/grades?period=${made.p5}`);
  await expect(page.getByTestId("grades-row")).toContainText("Ana Ruiz");
  await expect(page.getByTestId("grades-row")).not.toContainText("Not started");

  const context = await browser.newContext();
  const student = await context.newPage();
  await signIn(student, made.student);
  await student.goto(`/assignments/${made.moles5}`);
  await expect(student.getByTestId("carried-from")).toHaveText("Your progress came with you from Period 3.");
  await expect(student.getByTestId("overall-mastery")).toHaveText("100%");
  await expect(student.getByTestId("objective-progress")).toContainText("Proficient");
  await expect(student.getByTestId("objective-progress")).toContainText("9 / 10");
  await context.close();
});
