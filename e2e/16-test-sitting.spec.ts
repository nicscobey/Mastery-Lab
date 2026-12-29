import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, saveChanges } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 8a: the student's sitting (docs/redesign-phase-8-plan.md). Runs after
// 15-test-builder, which made "Moles check-in" (45 minutes, results when the
// teacher releases them, answers shown in Period 2) and assigned it to
// Periods 2 and 3. Avery (the student account) is in Period 2 with 1.5×
// extra time. These tests change data, so they run in this order.
const { chem } = seed;
const [p2] = chem.periods;
const cls = `/classes/${chem.id}`;
const QUIZ = "Moles check-in";
let periodTestId = "";

test.describe.configure({ mode: "serial" });

const fullscreenId = (page: Page) => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null);

async function openBuilder(page: Page) {
  await page.goto(`${cls}/units`);
  await closeTour(page);
  await page.getByRole("link", { name: QUIZ, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: QUIZ })).toBeVisible();
}

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  // This file, 18 and 21 follow the quiz where leaving only alerts; where it
  // locks the student out (the default) is 83-leaving-a-test.
  test("Lock students out if they leave: on by default, turned off for this quiz", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("tablist", { name: "Assessment" }).getByRole("tab", { name: /Settings/ }).click();
    const lock = page.getByTestId("lock-on-leave");
    await expect(lock).toBeChecked();
    await expect(page.getByRole("main")).toContainText("The questions stay hidden until you let them back in.");
    await lock.click();
    await saveChanges(page);
    await page.reload();
    await expect(lock).not.toBeChecked();
  });

  test("Preview as student: the rules, full screen, a working paper, nothing saved", async ({ page }) => {
    await openBuilder(page);
    const row = page.getByTestId("test-period-row").filter({ hasText: p2.label });
    periodTestId = (await row.getAttribute("data-period-test-id")) ?? "";
    expect(periodTestId).not.toBe("");

    await page.getByRole("link", { name: "Preview as student" }).click();
    const main = page.getByRole("main");
    await expect(main.getByTestId("preview-banner")).toBeVisible();
    await expect(main.getByTestId("test-minutes")).toContainText("You’ll have 45 minutes.");
    await main.getByTestId("start-test").click();
    await expect.poll(() => fullscreenId(page)).toBe("test-area");
    const questions = main.getByTestId("test-question");
    expect(await questions.count()).toBeGreaterThan(3);
    await questions.first().getByRole("radio").first().check();
    await expect(main.getByTestId("save-status")).toContainText("1 of");

    await main.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(main.getByTestId("submit-confirm")).toContainText("unanswered. Submit anyway?");
    await main.getByRole("button", { name: "Submit now" }).click();
    await expect(main.getByTestId("preview-score")).toContainText("Nothing was saved.");

    // Nothing reached the period.
    await openBuilder(page);
    await expect(page.getByTestId("test-period-row").filter({ hasText: p2.label }).getByTestId("test-period-counts")).toContainText(
      "0 in progress · 0 submitted",
    );
  });

  test("Preview: Submit from the bottom of the paper shows the confirm in view; Tab stays in it, Esc cancels", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("link", { name: "Preview as student" }).click();
    const main = page.getByRole("main");
    await main.getByTestId("start-test").click();
    await expect.poll(() => fullscreenId(page)).toBe("test-area");

    // Scroll to the bottom of the paper.
    await main.getByTestId("test-area").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(main.getByTestId("test-question").last()).toBeInViewport();
    await expect(main.getByTestId("test-question").first()).not.toBeInViewport();

    const submit = main.getByTestId("submit-test");
    await expect(submit).toBeInViewport();
    await submit.click();
    const dialog = main.getByRole("alertdialog");
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog).toContainText("unanswered. Submit anyway?");
    const keep = dialog.getByRole("button", { name: "Keep working" });
    const now = dialog.getByRole("button", { name: "Submit now" });
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(now).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(now).toBeFocused();

    // Esc cancels; focus goes back to Submit, still in full screen.
    await dialog.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(submit).toBeFocused();
    expect(await fullscreenId(page)).toBe("test-area");

    await submit.click();
    await expect(now).toBeInViewport({ ratio: 1 });
    await now.click();
    await expect(main.getByTestId("preview-score")).toContainText("Nothing was saved.");
    await expect(main.getByTestId("test-done").getByRole("heading", { level: 1 })).toBeInViewport();
  });

  test("Preview: the 5-minute warning, then auto-submit at 0:00", async ({ page }) => {
    await page.clock.install();
    await openBuilder(page);
    await page.getByRole("link", { name: "Preview as student" }).click();
    const main = page.getByRole("main");
    await main.getByTestId("start-test").click();
    await expect(main.getByTestId("test-timer")).toHaveText(/^4[45]:\d\d$/);
    await page.clock.fastForward("40:30");
    await expect(main.getByText("5 minutes left.")).toBeVisible();
    await page.clock.fastForward("05:00");
    await expect(main.getByTestId("test-done")).toContainText("Time's up: your answers were submitted");
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("start page: extra time, sheets, full screen and when scores show", async ({ page }) => {
    await page.goto(`/tests/${periodTestId}`);
    const rules = page.getByRole("main").getByTestId("test-rules");
    // 45 minutes × 1.5, rounded up.
    await expect(rules.getByTestId("test-minutes")).toContainText("You’ll have 68 minutes (your extra time is included).");
    await expect(rules.getByTestId("test-size")).toHaveText(/^\d+ questions · 68 minutes$/);
    await expect(rules).toContainText("Reference sheets you can open: Periodic table.");
    await expect(rules).toContainText("Start opens the quiz in full screen");
    await expect(rules).toContainText("You'll see your score when your teacher releases it.");
    await expect(rules).not.toContainText(/master/i);
  });

  test("a browser that refuses full screen costs no time: the clock hasn't started", async ({ page }) => {
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("refused"));
    });
    await page.goto(`/tests/${periodTestId}`);
    const main = page.getByRole("main");
    await main.getByTestId("start-test").click();
    await expect(main.getByRole("alert")).toContainText("the clock hasn't started");
    // Still the start page after a reload: there's no attempt.
    await page.reload();
    await expect(main.getByTestId("test-rules")).toBeVisible();
    await expect(main.getByTestId("start-test")).toHaveText("Start");
  });

  test("sitting: full screen, saves, flag, resume after a reload, departure, submit", async ({ page }) => {
    await page.goto(`/tests/${periodTestId}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-minutes")).toContainText("The clock starts when the first question shows");
    await expect(main.getByTestId("item-steps").filter({ visible: true })).toHaveCount(1); // nothing is running yet
    await main.getByTestId("start-test").click();
    // Straight to the first question: no step in between with the clock running.
    await expect(main.getByTestId("test-question").first()).toBeVisible();
    await expect(main.getByTestId("enter-fullscreen")).toHaveCount(0);
    await expect.poll(() => fullscreenId(page)).toBe("test-area");
    await expect(main.getByTestId("test-timer")).toHaveText(/^(1:0[78]|6[78]):\d\d$/);

    const questions = main.getByTestId("test-question");
    const total = await questions.count();
    await questions.nth(0).getByRole("radio").nth(1).check();
    await questions.nth(1).getByLabel("Flag for review").check();
    await expect(main.getByTestId("save-status")).toHaveText(`Saved · 1 of ${total} answered · 1 flagged`);

    // A reload resumes the same attempt with its answers.
    await page.reload();
    await expect(main).toContainText("You’ve already started, so the clock is running.");
    // Nothing here leads away from a running clock.
    await expect(main.getByTestId("item-steps").filter({ visible: true })).toHaveCount(0);
    await main.getByTestId("enter-fullscreen").click();
    await expect.poll(() => fullscreenId(page)).toBe("test-area");
    await expect(questions.nth(0).getByRole("radio").nth(1)).toBeChecked();
    await expect(questions.nth(1).getByLabel("Flag for review")).toBeChecked();

    // Leaving full screen is reported.
    await page.evaluate(() => document.exitFullscreen());
    await expect(main.getByTestId("test-away")).toContainText("You left the quiz");
    await main.getByRole("button", { name: "Return to full screen" }).click();
    await expect(main.getByTestId("test-away")).toHaveCount(0);
    await expect(main.getByTestId("left-notice")).toContainText("You left the quiz. Your teacher has been notified.");

    await main.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(main.getByTestId("submit-confirm")).toContainText(`${total - 1} unanswered, 1 flagged. Submit anyway?`);
    await main.getByRole("button", { name: "Submit now" }).click();
    await expect(main.getByTestId("test-done")).toContainText("Your answers were submitted");
    await expect(main.getByTestId("test-done")).toContainText("You'll see your score when your teacher releases it.");
    await expect.poll(() => fullscreenId(page)).toBe(null);

    // Coming back shows the result page, not a new attempt.
    await page.goto(`/tests/${periodTestId}`);
    await expect(main.getByTestId("test-result")).toContainText("You'll see your score when your teacher releases it.");
  });
});

test.describe("teacher releases", () => {
  test.use({ storageState: authFile("teacher") });

  test("Release results in Period 2", async ({ page }) => {
    await openBuilder(page);
    const row = page.getByTestId("test-period-row").filter({ hasText: p2.label });
    await expect(row.getByTestId("test-period-counts")).toContainText("1 submitted");
    // Answers are shown here and classmates haven't taken it yet: the confirm says so (8c).
    await row.getByRole("button", { name: "Release results" }).click();
    await acceptConfirm(page, /^\d+ students? can still take this assessment\. Release answers anyway\?$/);
    await expect(row).toContainText("(released)");
  });
});

test.describe("student sees the score", () => {
  test.use({ storageState: authFile("student") });

  test("the score and each answer once released by hand (even while classmates can still take it)", async ({ page }) => {
    await page.goto(`/tests/${periodTestId}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-score")).toContainText(/ points · [\d.]+%$/);
    await expect(main.getByTestId("test-answers").getByText("Correct answer").first()).toBeVisible();
  });
});
