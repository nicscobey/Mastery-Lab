import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seed } from "./seed-data";

// Game mode, step 3: the teacher's side and the period race
// (docs/game-mode-design.md, GS2). Its own class (e2e/stars-fixture.mjs):
// Period 1 at 40% of the unit Proficient, Period 2 at 0%, and a Period 1
// student with 3 stars today. Chromium only: the student part needs full
// screen like the other practice specs.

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

test("settings: the daily goal, the race switch, and Power-ups and Choose your path coming later", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/settings`);
  await closeTour(page);
  const game = page.getByTestId("game-mode-settings");
  const goal = game.getByTestId("game-daily-goal");
  await expect(goal).toHaveValue("20");
  await goal.fill("3");
  await expect(game.getByRole("alert")).toHaveText("Enter a whole number from 5 to 100. The goal stays at 20 until then.");
  await goal.fill("25");
  await goal.blur();
  await expect(game.getByRole("alert")).toHaveCount(0);
  await expect(game.getByTestId("daily-goal-row").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(game.getByTestId("not-default")).toHaveCount(1);
  await expect(game.getByTestId("game-race")).toBeChecked();
  for (const label of ["Power-ups", "Choose your path"]) {
    await expect(game.getByLabel(label)).toBeDisabled();
    await expect(game.getByLabel(label)).not.toBeChecked();
  }
  await expect(game.getByText("Coming later")).toHaveCount(2);
  // The rest of the page has grade settings, which do talk about points.
  await expect(game).not.toContainText(/points|master/i);

  // Saved: a fresh load shows 25. Then back to 20.
  await page.reload();
  await expect(page.getByTestId("game-daily-goal")).toHaveValue("25");
  await page.getByTestId("game-daily-goal").fill("20");
  await page.getByTestId("game-daily-goal").blur();
  await expect(page.getByTestId("game-mode-settings").getByTestId("not-default")).toHaveCount(0);
});

test("Students, a student's page and the class page: practice days, stars, 4 weeks and the race", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/students`);
  const row = page.getByRole("row").filter({ hasText: "Mia Chen" });
  await expect(row.getByTestId("practice-days-7")).toHaveText("1");
  await expect(row.getByTestId("stars-7")).toHaveText("3");
  await expect(page.getByRole("columnheader", { name: /Practice days/ })).toBeVisible();

  await row.getByRole("link", { name: "Mia Chen" }).click();
  const weeks = page.getByTestId("star-weeks");
  await expect(weeks.getByRole("heading", { name: "Practice, last 4 weeks" })).toBeVisible();
  await expect(weeks.getByTestId("star-week")).toHaveCount(4);
  await expect(weeks.getByTestId("star-week").last()).toContainText(/This week\s*1 of 7\s*3/);

  await page.goto(`/classes/${made.courseId}`);
  const race = page.getByTestId("period-race");
  await expect(race.getByRole("heading", { name: "Period race: Moles" })).toBeVisible();
  await expect(race.getByTestId("race-period")).toHaveText([/40%$/, /0%$/]);
  await expect(race).not.toContainText(/Mia|stars/);
});

test("the student sees the race on the start and results screens, their period in bold, no names", async ({ page }) => {
  await signIn(page, made.student);
  await page.goto(`/assignments/${made.practiceP1}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const start = page.getByTestId("quest-start");
  const race = start.getByTestId("period-race");
  await expect(race).toContainText("Your period is in bold.");
  await expect(race.getByTestId("race-period")).toHaveText([/your period\)\s*40%$/, /^P2\s*0%$|Period 2\s*0%$/]);
  await expect(race).not.toContainText(/Mia|stars/);

  await page.getByRole("button", { name: "Start run" }).click();
  await page.getByTestId("practice-area").locator("fieldset label").filter({ hasText: "Right answer" }).click();
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByTestId("quest-results").getByTestId("period-race")).toBeVisible();
});

test("phone width: the class page's race and the student's 4 weeks fit", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await signIn(page, made.teacher);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto(`/classes/${made.courseId}`);
  await expect(page.getByTestId("period-race")).toBeVisible();
  expect(await wide()).toBe(0);
  await page.goto(`/classes/${made.courseId}/students/${made.studentId}`);
  await expect(page.getByTestId("star-weeks")).toBeVisible();
  expect(await wide()).toBe(0);
});
