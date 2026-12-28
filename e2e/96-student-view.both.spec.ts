import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Student view (docs/student-view-design.md): the frame and bar, Switch
// period, Reset, Leave, the browser's other tabs, a phone, and what it says
// when it can't open. Its own teacher and class per browser. What the Test
// student's work looks like to the teacher is 97.

test.describe.configure({ mode: "serial" });

let c: NumberClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`sv96-${browserName}`, { quiz: true, morePeriods: ["Period 1", "Period 3"] });
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const bar = (page: Page) => page.getByTestId("student-view-bar");

async function enter(page: Page, from: string) {
  await page.goto(from);
  await closeTour(page);
  await page.getByTestId("see-as-student").click();
  await expect(bar(page)).toBeVisible();
}

test("1. opens the class as the Test student; the bar stays from page to page; Switch period; Leave goes back", async ({ page }) => {
  await signIn(page);
  await enter(page, `/classes/${c.courseId}/units`);
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/work$`));
  await expect(page.getByTestId("student-view-said")).toContainText("Student view is on. You're the Test student in Period 1.");
  await expect(bar(page)).toContainText("Student view: you’re the Test student in Period 1");
  // The practice is Period 2's only.
  await expect(page.getByText("Molarity practice")).toHaveCount(0);

  // The page ends above the bar.
  const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));
  expect(gap).toBeGreaterThanOrEqual(56);

  // Any other page: still on. A teacher's page isn't one it can see.
  await page.goto("/");
  await closeTour(page);
  await expect(bar(page)).toBeVisible();

  await page.goto(`/classes/${c.courseId}/work`);
  await bar(page).locator("summary", { hasText: "Switch period" }).click();
  await expect(bar(page).getByRole("button", { name: "Period 1", exact: true })).toHaveAttribute("aria-current", "true");
  await bar(page).getByRole("button", { name: "Period 2", exact: true }).click();
  await expect(bar(page)).toContainText("Test student in Period 2");
  await expect(page.getByTestId("student-view-said")).toContainText("Switched to Period 2.");
  await expect(page.getByRole("main").getByText("Molarity practice").first()).toBeVisible();

  await bar(page).getByRole("button", { name: "Leave student view" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/units$`));
  await expect(page.getByTestId("student-view")).toHaveCount(0);
  await expect(page.getByTestId("student-view-said")).toHaveText("You left student view.");
  await expect(page.getByTestId("see-as-student")).toBeVisible();
});

test("2. from an item, it opens that item, in a period that has it; Reset asks first and says when there's nothing to clear", async ({ page }) => {
  await signIn(page);
  await enter(page, `/classes/${c.courseId}/tests/${c.quizId}`);
  await expect(page).toHaveURL(new RegExp(`/tests/${c.periodQuizId}$`));
  await expect(page.getByTestId("start-test")).toBeVisible();

  await bar(page).getByRole("button", { name: "Reset" }).click();
  const ask = page.getByTestId("student-reset");
  await expect(ask).toContainText("Clear everything the Test student has done in Period 2?");
  await expect(page.getByTestId("student-reset-work")).toContainText("It hasn't done any");
  await expect(ask).toContainText("Your students’ work isn’t touched.");
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(ask.getByRole("button", { name: "Clear Period 2" })).toBeVisible();
  await expect(ask.getByRole("button", { name: "Clear all periods" })).toBeVisible();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toHaveCount(0);

  await bar(page).getByRole("button", { name: "Leave student view" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/tests/${c.quizId}`));
});

test("3. another tab waits while student view is on, and keeps what was typed", async ({ page, context }) => {
  await signIn(page);
  await page.goto(`/classes/${c.courseId}/skills/${c.skillId}/questions/new`);
  await closeTour(page);
  const typed = page.getByLabel("Question", { exact: true });
  await typed.click();
  await page.keyboard.type("Half written");

  const second = await context.newPage();
  await enter(second, `/classes/${c.courseId}/units`);
  const waiting = page.getByTestId("student-view-other-tab");
  await expect(waiting).toContainText("You're in student view");
  await expect(waiting).toContainText("Nothing on it is lost.");
  await waiting.getByRole("button", { name: "Leave student view" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(typed).toContainText("Half written");

  // The tab that was in student view is told it ended.
  const ended = second.getByTestId("student-view-other-tab");
  await expect(ended).toContainText("Student view has ended");
  await ended.getByRole("button", { name: "Back to my page" }).click();
  await expect(second).toHaveURL(new RegExp(`/classes/${c.courseId}/units$`));
});

test("4. on a phone: the short words, and everything under Options", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await enter(page, `/classes/${c.courseId}/units`);
  await expect(bar(page).getByText("Student view · Period 1")).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Leave student view" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await bar(page).getByText("Options").click();
  await expect(bar(page).getByRole("button", { name: "Period 3", exact: true }).last()).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Reset" })).toBeVisible();
  await bar(page).getByRole("button", { name: "Leave student view" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/units$`));
});

test("5. it couldn't open: the page says so and stays as it was", async ({ page }) => {
  await signIn(page);
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  await page.route("**/api/student-view", (route) => route.abort());
  await page.getByTestId("see-as-student").click();
  await expect(page.getByTestId("see-as-student-error")).toHaveText("Student view didn't open. Try again.");
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/units$`));
  await expect(page.getByTestId("student-view")).toHaveCount(0);
  await page.unroute("**/api/student-view");
  await page.getByRole("button", { name: "OK" }).click();
  await page.getByTestId("see-as-student").click();
  await expect(bar(page)).toBeVisible();
});

test("6. switching just after the page opens, with a slow next page: it still says so", async ({ page }) => {
  await signIn(page);
  await enter(page, `/classes/${c.courseId}/units`);
  await expect(page.getByTestId("student-view-said")).toContainText("Student view is on.");
  // This page's 300 ms wait ends while the next page is still on its way.
  await page.addInitScript(() => {
    const real = window.setTimeout;
    const first = !sessionStorage.getItem("later");
    sessionStorage.setItem("later", "1");
    window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => real(f, ms === 300 && first ? 3000 : ms, ...a)) as typeof window.setTimeout;
  });
  await page.goto(`/classes/${c.courseId}`);
  await page.route("**/classes/**", async (r) => {
    if (r.request().isNavigationRequest()) await new Promise((d) => setTimeout(d, 5000));
    await r.continue();
  });
  await bar(page).locator("summary", { hasText: "Switch period" }).click();
  await bar(page).getByRole("button", { name: "Period 2", exact: true }).click();
  await expect(bar(page)).toContainText("Test student in Period 2", { timeout: 20000 });
  await expect(page.getByTestId("student-view-said")).toContainText("Switched to Period 2.");
});
