import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Full screen is the teacher's choice for each practice
// (docs/practice-integrity-design.md, rule 8). Not required (the default):
// switching tabs swaps in a new question, with no full screen, no penalty and
// no alert. Required, on a device without full screen (an iPhone): said
// before starting, with no Start button.
const { alg, chem } = seed;

/** The student looks at another tab, or comes back to this one. */
const lookAway = (page: Page, away: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, away);
const noFullScreen = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(Document.prototype, "fullscreenEnabled", { configurable: true, get: () => false }));

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("not required: no full screen, and switching tabs swaps in a new question", async ({ page }) => {
    await noFullScreen(page); // an iPhone can do this one
    await page.goto(`/assignments/${alg.practice.linearReview}`);
    await expect(page.getByTestId("needs-full-screen")).toHaveCount(0);
    await page.getByRole("button", { name: /practice/i }).click();
    await expect(page).toHaveURL(/\/attempts\//);
    await closeTour(page);
    await expect(page.locator("body")).toContainText("you’ll get a new question. It won’t count against you.");
    await page.getByRole("button", { name: "Start run" }).click();
    const prompt = page.getByTestId("prompt");
    await expect(prompt).toBeVisible();
    expect(await page.evaluate(() => document.fullscreenElement)).toBe(null);
    const before = await prompt.textContent();

    await lookAway(page, true);
    await expect(prompt).toHaveCount(0);
    await lookAway(page, false);
    await expect(page.getByTestId("swapped-notice")).toContainText("The last one doesn’t count for or against you.");
    await expect(prompt).toBeVisible();
    await expect(prompt).not.toHaveText(before!);
    await expect(page.getByRole("button", { name: "Check answer" })).toBeVisible();
  });

  test("required, on an iPhone: said before starting, everywhere it's listed, with no Start", async ({ page }) => {
    await noFullScreen(page);
    await page.goto(`/assignments/${alg.practice.inversePractice}`);
    await expect(page.getByTestId("needs-full-screen")).toHaveText(
      "Your teacher requires full screen for this practice, and iPhones can’t do that. Use a laptop, Chromebook or iPad.",
    );
    await expect(page.getByRole("button", { name: /(Start|Continue) practice/ })).toHaveCount(0);
    await page.goto(`/classes/${alg.period.id}`);
    await closeTour(page);
    await expect(page.getByTestId("needs-full-screen").first()).toBeVisible();
  });
});

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("Settings: Required says what it means for iPhones; the course default is for new practice", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/practice/${chem.practice.atomsReview}?tab=settings`);
    await closeTour(page);
    const card = page.getByTestId("full-screen");
    await expect(card.getByRole("radio", { name: "Not required" })).toBeChecked();
    await card.getByRole("radio", { name: /^Required/ }).check();
    await expect(page.getByText("Students can't do this practice on an iPhone.")).toBeVisible();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
    await page.reload();
    await expect(card.getByRole("radio", { name: /^Required/ })).toBeChecked();
    await card.getByRole("radio", { name: "Not required" }).check();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

    await page.goto(`/classes/${chem.id}/settings`);
    await closeTour(page);
    await page.getByTestId("course-defaults").getByRole("tab", { name: "Practice" }).click();
    await expect(page.getByTestId("full-screen-default").getByRole("radio", { name: "Not required" })).toBeChecked();
  });
});
