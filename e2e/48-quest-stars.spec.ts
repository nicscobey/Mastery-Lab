import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Game mode, step 3: stars, the student side (docs/game-mode-design.md, GS1).
// The server decides every star with the answer; the page shows today's
// stars against the daily goal, what each answer earned and why, "How stars
// work" (open the first time), and this run and this week on the results.
// Chromium only (practice needs full screen). Runs after spec 47 in its lane.
const { chem } = seed;
const practiceUrl = `/assignments/${chem.assignments.molesP2}`;

test.use({ storageState: authFile("student") });

async function openPractice(page: Page) {
  await page.goto(practiceUrl);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
}

const today = async (page: Page) => Number((await page.getByTestId("star-chip").first().textContent())?.match(/(\d+) \/ 20 today/)?.[1]);

async function answerRight(page: Page) {
  await page.getByTestId("practice-area").locator("fieldset label").filter({ hasText: "Right answer" }).click();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByRole("button", { name: "Next card" })).toBeFocused();
}

test("How stars work: open the first time, with its first line; Got it closes it for good", async ({ page }) => {
  await openPractice(page);
  const start = page.getByTestId("quest-start");
  await expect(start.getByTestId("star-chip")).toHaveText(/^Stars today: \d+ \/ 20 today/);
  const how = start.getByTestId("how-stars");
  await expect(how).toHaveAttribute("open", "");
  await expect(how.getByTestId("how-stars-lead")).toHaveText(
    "Stars show how much good practice you've done. Your grade comes from reaching Proficient.",
  );
  await expect(page.locator("body")).not.toContainText(/points|extra credit|master/i);
  await how.getByRole("button", { name: "Got it" }).click();
  await expect(how).not.toHaveAttribute("open", "");

  // Kept with the student: closed on the next visit, and still there to open.
  await expect(async () => {
    await page.reload();
    await closeTour(page);
    await expect(page.getByTestId("how-stars")).not.toHaveAttribute("open", "", { timeout: 1_000 });
  }).toPass();
  await page.getByTestId("how-stars").getByText("How stars work").click();
  await expect(page.getByTestId("how-stars")).toHaveAttribute("open", "");
  await expect(page.getByTestId("how-stars").getByRole("button", { name: "Got it" })).toHaveCount(0);
});

test("each right answer earns stars and says why; the daily goal is reached once; results show the run and the week", async ({ page }) => {
  await openPractice(page);
  await page.getByRole("button", { name: "Start run" }).click();
  const before = await today(page);
  expect(before).toBeLessThan(20);

  // Right answers until the day's goal: each says what it earned, and the
  // count moves on with it.
  let reached = 0;
  for (let i = 0; i < 25 && (await today(page)) < 20; i += 1) {
    const was = await today(page);
    await answerRight(page);
    await expect(page.getByTestId("star-award")).toHaveText(/^\+\d+ stars?: right answer(, comeback)?(, reached Proficient)?(, reached Fluent)?$/);
    expect(await today(page)).toBeGreaterThan(was);
    if ((await today(page)) >= 20) {
      reached += 1;
      await expect(page.getByTestId("star-chip")).toContainText("Goal reached");
      await expect(page.getByTestId("salty-says-line")).toHaveText(/goal reached! Keep going if you like|You reached Proficient/);
    }
    await page.getByRole("button", { name: "Next card" }).click();
  }
  expect(reached).toBe(1);

  // Past the goal: the answer still counts toward Proficient, with no answer stars.
  await answerRight(page);
  await expect(page.getByTestId("star-award")).toHaveText(
    /^(Daily goal reached: no stars for this one, but it still counts toward Proficient\.|\+\d+ stars?: reached (Proficient|Fluent))$/,
  );
  expect(await today(page)).toBe(20);

  await page.getByRole("button", { name: "End session" }).click();
  const results = page.getByTestId("quest-results");
  await expect(results.getByTestId("stars-run")).toHaveText(/^\d+ stars? this run$/);
  const run = Number((await results.getByTestId("stars-run").textContent())?.match(/\d+/)?.[0]);
  expect(run).toBeGreaterThanOrEqual(20 - before);
  await expect(results.getByTestId("stars-week")).toHaveText(/^This week: \d+ stars? \(last week: \d+\)$/);
  await expect(results.getByRole("list", { name: "Your stars each day this week" }).getByRole("listitem")).toHaveCount(7);
  await expect(page.locator("body")).not.toContainText(/points|extra credit|rank/i);
});

test("Plain look: no stars on the page", async ({ page }) => {
  await openPractice(page);
  await page.getByTestId("plain-look").check();
  await expect(page.getByTestId("plain-look-state")).toHaveText("✓ Saved");
  await page.getByRole("button", { name: "Enter full screen" }).click();
  await expect(page.getByTestId("star-chip")).toHaveCount(0);
  await answerRight(page);
  await expect(page.getByTestId("star-award")).toHaveCount(0);
  await page.getByTestId("plain-look").uncheck();
  await expect(page.getByTestId("plain-look-state")).toHaveText("✓ Saved");
});

test("phone width: the stars fit, nothing to scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openPractice(page);
  // One chip at a time: on the start screen, then next to the tally.
  await expect(page.getByTestId("star-chip")).toHaveCount(1);
  await expect(page.getByTestId("quest-start").getByTestId("star-chip")).toBeVisible();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await wide()).toBe(0);
  await page.getByRole("button", { name: "Start run" }).click();
  await expect(page.getByTestId("star-chip")).toHaveCount(1);
  await answerRight(page);
  await expect(page.getByTestId("star-award")).toBeVisible();
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByTestId("stars-summary")).toBeVisible();
  expect(await wide()).toBe(0);
});
