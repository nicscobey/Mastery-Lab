import { expect, test } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Practicing: only the practice area goes full screen (not the whole page
// with its sidebar), it scrolls on its own, and each new card starts at the
// top with the tally on screen; "Next card" gets focus once enabled. Answers
// Inverse functions practice, so it runs after the student pages tests.
// Classes have the Quest look by default (docs/game-mode-design.md, GQ1), so
// each sitting opens on its start screen: Start run goes full screen.
const { alg } = seed;

test.use({ storageState: authFile("student"), viewport: { width: 1280, height: 560 } });

test("practice: the practice area is full screen; the next card starts at the top", async ({ page }) => {
  await page.goto(`/assignments/${alg.practice.inversePractice}`);
  await page.getByRole("button", { name: "Continue practice" }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);

  await page.getByRole("button", { name: "Start run" }).click();
  const area = page.getByTestId("practice-area");
  const answered = async () =>
    Number((await page.getByTestId("session-tally").textContent())?.match(/(\d+) answered/)?.[1]);
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null))
    .toBe("practice-area");

  await expect(page.getByTestId("prompt")).toBeVisible();
  const before = await answered();
  for (let card = 0; card < 2; card += 1) {
    await expect(page.getByTestId("prompt")).toBeVisible();
    await expect(page.getByTestId("session-tally")).toBeInViewport();
    expect(await area.evaluate((el) => el.scrollTop)).toBe(0);

    await area.locator("fieldset label").first().click();
    await page.getByRole("button", { name: "Check answer" }).click();
    const next = page.getByRole("button", { name: "Next card" });
    await expect(next).toBeFocused();
    // Scroll the area down, as a student reaching "Next card" would.
    await area.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    expect(await area.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await next.click();
  }

  await expect(page.getByTestId("prompt")).toBeVisible();
  await expect(page.getByTestId("session-tally")).toBeInViewport();
  await expect.poll(() => area.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await answered()).toBe(before + 2);
});

// Domain and range starts 2 right answers short of Proficient, and its 2
// unanswered questions come first (e2e/seed.mjs).
test("practice: the next-goal meter counts down to Proficient, and says so once", async ({ page }) => {
  await page.goto(`/assignments/${alg.practice.domainPractice}`);
  await page.getByRole("button", { name: /practice/i }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  await page.getByRole("button", { name: "Start run" }).click();

  const goal = page.getByTestId("next-goal-text");
  const last10 = page.getByTestId("next-goal").getByRole("img");
  const reached = page.getByTestId("goal-reached");
  const answer = async (choice: "Right answer" | "Wrong answer A") => {
    await page.locator("label").filter({ hasText: choice }).click();
    await page.getByRole("button", { name: "Check answer" }).click();
    await expect(page.getByRole("button", { name: "Next card" })).toBeFocused();
  };
  const next = () => page.getByRole("button", { name: "Next card" }).click();

  await expect(goal).toHaveText("2 more right puts you at Proficient");
  await expect(last10).toHaveAccessibleName("8 of your last 10 right");

  await answer("Right answer");
  await expect(goal).toHaveText("1 more right puts you at Proficient");
  await expect(page.getByTestId("objective-feedback")).toContainText("1 more right puts you at Proficient");
  await expect(reached).toHaveCount(0);

  // Leaving and coming back: the meter is read again, not remembered.
  await page.reload();
  await closeTour(page);
  await page.getByRole("button", { name: "Start run" }).click();
  await expect(goal).toHaveText("1 more right puts you at Proficient");

  await answer("Right answer");
  await expect(goal).toHaveText("You’re at Proficient");
  await expect(last10).toHaveAccessibleName("9 of your last 10 right");
  await expect(reached).toContainText("You reached Proficient!");
  await expect(reached).toContainText("Domain and range");
  await next();

  // Still proficient: the meter says so, with no second celebration.
  await expect(page.getByRole("button", { name: "Check answer" })).toBeVisible();
  await expect(reached).toHaveCount(0);
  await expect(goal).toHaveText("You’re at Proficient");
  await answer("Right answer");
  await expect(reached).toHaveCount(0);
  await expect(page.getByTestId("objective-feedback")).toContainText("You’re proficient in Domain and range.");
  await next();

  // A wrong answer shows as ✕ in the newest box.
  await answer("Wrong answer A");
  await expect(page.getByTestId("next-goal").getByTestId("mark").last()).toHaveText("✕");
  await expect(reached).toHaveCount(0);
});

test("practice: the next-goal meter fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`/assignments/${alg.practice.inversePractice}`);
  await page.getByRole("button", { name: /practice/i }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  await page.getByRole("button", { name: "Start run" }).click();
  const boxes = page.getByTestId("next-goal").getByRole("img").locator("> span");
  await expect(boxes).toHaveCount(10);
  // All 10 on one line, and nothing to scroll to sideways.
  const tops = await boxes.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const area = page.getByTestId("practice-area");
  expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});
