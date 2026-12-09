import { expect, test } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Practicing: only the practice area goes full screen (not the whole page
// with its sidebar), it scrolls on its own, and each new card starts at the
// top with the tally on screen; "Next card" gets focus once enabled. Answers
// Inverse functions practice, so it runs after the student pages tests.
const { alg } = seed;

test.use({ storageState: authFile("student"), viewport: { width: 1280, height: 560 } });

test("practice: the practice area is full screen; the next card starts at the top", async ({ page }) => {
  await page.goto(`/assignments/${alg.practice.inversePractice}`);
  await page.getByRole("button", { name: "Continue practice" }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);

  await page.getByRole("button", { name: "Enter full screen" }).click();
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

    await area.locator("label").first().click();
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
