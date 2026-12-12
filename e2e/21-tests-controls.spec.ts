import { expect, test, type Locator, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, resultsRow } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 8c: the teacher's controls (docs/redesign-phase-8-plan.md). Runs
// after 15-18: "Moles check-in" is open in Periods 2 and 3, and Lena (Period
// 3) and Avery (Period 2) have both submitted it. The teacher gives Lena
// another attempt; she starts it while the teacher pauses her, adds time,
// resumes and submits for her from the live view (none of it is "leaving").
// Then the paper, a score override, extra time on this test for Avery, and
// Avery's own another attempt: a reload isn't leaving, a tab switch is.
const { chem, students } = seed;
const [p2, p3] = chem.periods;
const cls = `/classes/${chem.id}`;
const QUIZ = "Moles check-in";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

/** The test's period row, from the class's Units tab. */
async function openTest(page: Page) {
  await page.goto(`${cls}/units`);
  await closeTour(page);
  await page.getByRole("link", { name: QUIZ, exact: true }).click();
}

async function openResults(page: Page, label: string) {
  await openTest(page);
  await resultsRow(page, label).getByRole("link", { name: "Results" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${QUIZ}: ${label}`);
}

let periodTestId = "";

/** "12:34" or "1:02:03" in seconds. */
const seconds = (clock: string) => clock.trim().split(":").map(Number).reduce((a, n) => a * 60 + n, 0);
const timerSeconds = async (timer: Locator) => seconds((await timer.textContent()) ?? "");

test("Allow another attempt from the results; which attempt counts is on the test", async ({ page }) => {
  await openTest(page);
  // Which attempt counts is on the Settings tab (Highest unless the teacher changes it).
  await page.getByRole("tablist", { name: "Assessment" }).getByRole("tab", { name: /Settings/ }).click();
  const counts = page.getByRole("radiogroup", { name: "The score that counts" });
  await expect(counts.getByLabel("Highest")).toBeChecked();
  await page.getByRole("tablist", { name: "Assessment" }).getByRole("tab", { name: /Periods & results/ }).click();

  const p3Row = page.getByTestId("test-period-row").filter({ hasText: p3.label });
  periodTestId = (await p3Row.getAttribute("data-period-test-id")) ?? "";
  expect(periodTestId).not.toBe("");
  await resultsRow(page, p3.label).getByRole("link", { name: "Results" }).click();
  const lena = page.getByTestId("test-result-row").filter({ hasText: students.lena.name });
  await expect(lena).toContainText("Submitted");
  await lena.getByTestId("student-manage").locator("summary").click();
  const another = lena.getByTestId("student-another-attempt");
  // The quiz is still open for her: her own window is optional.
  await expect(another.getByLabel("Its own window (a make-up time)")).not.toBeChecked();
  await another.getByTestId("allow-another-attempt").click();
  await expect(another.getByRole("status")).toHaveText("Saved.");
});

test("Pause, Add time, Resume and Submit for student reach the student's page at once", async ({ page, browser }) => {
  const student = await browser.newContext({ storageState: authFile("lena") });
  const sp = await student.newPage();
  try {
    // Her result offers attempt 2 (one more than the period's one).
    await sp.goto(`/tests/${periodTestId}`);
    const main = sp.getByRole("main");
    await main.getByTestId("start-next-attempt").click();
    await expect(main.getByTestId("test-attempt-note")).toContainText("Attempt 2 of 2. New questions or a new order.");
    await expect(main.getByTestId("test-attempt-note")).toContainText("Your highest score counts.");
    await main.getByTestId("start-test").click();
    await main.getByTestId("enter-fullscreen").click();
    const timer = main.getByTestId("test-timer");
    await expect(timer).toBeVisible();

    // The teacher's live view: Lena working, with the controls.
    await openTest(page);
    await resultsRow(page, p3.label).getByTestId("open-live-view").click();
    await expect(page.getByTestId("live-connection")).toHaveText("Live");
    const row = page.getByTestId("live-row").filter({ hasText: students.lena.name });
    await expect(row).toContainText("Working", { timeout: 10_000 });

    // Pause: her page covers the paper and stops the clock; the row says Paused.
    await row.getByTestId("live-pause").click();
    await expect(sp.getByTestId("test-paused")).toContainText("Your teacher paused your quiz", { timeout: 5_000 });
    await expect(timer).toHaveAttribute("data-paused", "true");
    await expect(row).toHaveAttribute("data-paused", "true");
    await expect(row).toContainText(/Paused \d+:\d\d/);
    await expect(page.getByTestId("live-needs-look")).toHaveText("Nobody needs a look");
    const frozen = await timerSeconds(timer);
    await sp.waitForTimeout(2_000);
    expect(await timerSeconds(timer)).toBe(frozen);
    await expect(page.getByTestId("live-log")).toContainText("was paused");

    // Add 5 minutes while paused: her stopped clock shows 5 more.
    await row.getByTestId("live-add-time").click();
    const form = row.getByTestId("live-add-form");
    await form.getByLabel("Minutes").fill("5");
    await form.getByRole("button", { name: "Add" }).click();
    await expect.poll(() => timerSeconds(timer), { timeout: 5_000 }).toBe(frozen + 300);
    await expect(page.getByTestId("live-log")).toContainText("got 5 minutes more");

    // Resume: the paper is back and the clock runs from where it stopped.
    await row.getByTestId("live-resume").click();
    await expect(sp.getByTestId("test-paused")).toHaveCount(0, { timeout: 5_000 });
    await expect(timer).not.toHaveAttribute("data-paused", "true");
    await expect.poll(() => timerSeconds(timer), { timeout: 5_000 }).toBeLessThan(frozen + 300);
    expect(await timerSeconds(timer)).toBeGreaterThan(frozen + 300 - 10);
    await expect(page.getByTestId("live-log")).toContainText("was resumed");

    // She answers one question; then the bell: Submit for student.
    await main.getByTestId("test-question").first().getByRole("radio").first().check();
    await expect(main.getByTestId("save-status")).toContainText("Saved");
    page.once("dialog", (d) => void d.accept());
    await row.getByTestId("live-submit-for").click();
    await expect(sp.getByTestId("test-done")).toContainText("Your teacher submitted your answers", { timeout: 5_000 });
    await expect(row).toContainText("Submitted by you", { timeout: 5_000 });
    await expect(page.getByTestId("live-log")).toContainText("was submitted by you");
    // The pause, its cover, the added time and the teacher's submit never count as leaving.
    await expect(row.getByTestId("live-departures")).toHaveText("0");
  } finally {
    await student.close();
  }
});

test("the paper: both attempts, the controls in the timeline, and the teacher's own score", async ({ page }) => {
  await openResults(page, p3.label);
  const lena = page.getByTestId("test-result-row").filter({ hasText: students.lena.name });
  await expect(lena).toContainText("Submitted by you");
  await expect(lena).toContainText("2 attempts");
  await lena.getByRole("link", { name: "View paper" }).click();

  await expect(page.getByTestId("paper-summary")).toContainText("Attempt 2");
  await expect(page.getByTestId("paper-summary")).toContainText("submitted by you");
  const attempts = page.getByTestId("paper-attempts");
  await expect(attempts.getByRole("listitem")).toHaveCount(2);
  await expect(attempts.getByText("Counts")).toHaveCount(1);
  const timeline = page.getByTestId("paper-timeline");
  for (const line of ["You paused it", "You added 5 minutes", /You resumed it/, "Submitted by you"]) {
    await expect(timeline).toContainText(line);
  }
  await expect(timeline).not.toContainText("Left the test");

  const form = page.getByTestId("score-override");
  await form.getByLabel("Score (%)").fill("90");
  await form.getByLabel("Why").fill("Question 2 was worded badly");
  await form.getByRole("button", { name: "Set score" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(page.getByTestId("paper-summary")).toContainText("90% (set by you; graded");
  await expect(page.getByTestId("override-note")).toContainText("Set to 90%: Question 2 was worded badly");

  // With "highest", 90% counts; the results say so.
  await openResults(page, p3.label);
  const row = page.getByTestId("test-result-row").filter({ hasText: students.lena.name });
  await expect(row.getByTestId("result-score")).toHaveText("90%set by you");
});

test("extra time on this test for one student, over their usual extra time", async ({ page }) => {
  await openResults(page, p2.label);
  const avery = page.getByTestId("test-result-row").filter({ hasText: students.avery.name });
  await avery.getByTestId("student-manage").locator("summary").click();
  const form = avery.getByTestId("student-extra-time");
  const select = form.getByLabel("Extra time on this quiz");
  await expect(select).toHaveValue("standing");
  await select.selectOption("2");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  const again = page.getByTestId("test-result-row").filter({ hasText: students.avery.name });
  await again.getByTestId("student-manage").locator("summary").click();
  await expect(again.getByTestId("student-extra-time").getByLabel("Extra time on this quiz")).toHaveValue("2");
});

/** A tab switch as the browser reports it (headless Chromium never hides a tab on its own). */
async function switchTabAndBack(sp: Page) {
  for (const hidden of [true, false]) {
    await sp.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  }
}

test("a reload isn't leaving (\"reloaded\", not counted, no alert); a quick tab switch is", async ({ page, browser }) => {
  // Avery gets another attempt (the quiz is still open in Period 2).
  await openTest(page);
  const p2Row = page.getByTestId("test-period-row").filter({ hasText: p2.label });
  const p2TestId = (await p2Row.getAttribute("data-period-test-id")) ?? "";
  await resultsRow(page, p2.label).getByRole("link", { name: "Results" }).click();
  const avery = page.getByTestId("test-result-row").filter({ hasText: students.avery.name });
  await avery.getByTestId("student-manage").locator("summary").click();
  // Period 2's results were released by hand (spec 16) with the answers: she has seen them.
  acceptConfirm(page, `${students.avery.name} has already seen the right answers for this assessment.`);
  await avery.getByTestId("allow-another-attempt").click();
  await expect(avery.getByTestId("student-another-attempt").getByRole("status")).toHaveText("Saved.");

  await openTest(page);
  await resultsRow(page, p2.label).getByTestId("open-live-view").click();
  await expect(page.getByTestId("live-connection")).toHaveText("Live");
  const row = page.getByTestId("live-row").filter({ hasText: students.avery.name });
  const log = page.getByTestId("live-log");

  const student = await browser.newContext({ storageState: authFile("student") });
  const sp = await student.newPage();
  try {
    await sp.goto(`/tests/${p2TestId}`);
    const main = sp.getByRole("main");
    // Her result offers the attempt the teacher allowed.
    await main.getByTestId("start-next-attempt").click();
    await main.getByTestId("start-test").click();
    await main.getByTestId("enter-fullscreen").click();
    await expect.poll(() => sp.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null)).toBe("test-area");
    await expect(row).toContainText("Working", { timeout: 10_000 });
    await expect(row.getByTestId("live-departures")).toHaveText("0");

    // She reloads: the same attempt opens again within 5 seconds.
    await sp.reload();
    await main.getByTestId("enter-fullscreen").click();
    await expect(log).toContainText("reloaded the page (not counted)", { timeout: 10_000 });
    // Past the live view's hold: still never counted, never alerted, and the
    // page's "left" as it closed isn't in the log.
    await page.waitForTimeout(6_000);
    await expect(row.getByTestId("live-departures")).toHaveText("0");
    await expect(page.getByTestId("live-toast")).toHaveCount(0);
    await expect(log).not.toContainText("closed the page");
    await expect(row).toContainText("Working");

    // A tab switch, however quick, counts and alerts at once.
    await switchTabAndBack(sp);
    await expect(row.getByTestId("live-departures")).toHaveText("1", { timeout: 5_000 });
    await expect(page.getByTestId("live-toast")).toContainText(`${students.avery.name} left the quiz: switched tab`);
    await expect(main.getByTestId("left-notice")).toContainText("You left the quiz");

    await main.getByTestId("submit-test").click();
    await sp.getByRole("button", { name: "Submit now" }).click();
    await expect(main.getByTestId("test-done")).toBeVisible();
  } finally {
    await student.close();
  }

  // Her new paper: "Reloaded the page (not counted)", then the tab switch: left once.
  await openResults(page, p2.label);
  await page.getByTestId("test-result-row").filter({ hasText: students.avery.name }).getByRole("link", { name: "View paper" }).click();
  await expect(page.getByTestId("paper-summary")).toContainText("Attempt 2");
  const timeline = page.getByTestId("paper-timeline");
  await expect(timeline).toContainText("Reloaded the page (not counted)");
  await expect(timeline.getByRole("listitem").filter({ hasText: "Left the test" })).toHaveCount(1);
  await expect(timeline).toContainText("Left the test: switched tabs");
});

test("Assign to more periods: Period 5 by date and time; Close now on its row closes it", async ({ page }) => {
  await openTest(page);
  const planner = page.getByTestId("assign-planner");
  await expect(planner.getByRole("heading", { name: "Assign to more periods" })).toBeVisible();
  for (const box of await planner.getByTestId("assign-period").all()) {
    const label = (await box.evaluate((el) => el.closest("label")?.textContent ?? "")).trim();
    if (label === chem.periods[2].label) await box.check();
    else await box.uncheck();
  }
  const due = new Date(Date.now() + 2 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await planner
    .getByLabel(`Due, ${chem.periods[2].label}`, { exact: true })
    .fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await page.getByTestId("assign-button").click();

  const row = page.getByTestId("test-period-row").filter({ hasText: chem.periods[2].label });
  await expect(row.getByRole("button", { name: "Close now" })).toBeVisible();
  page.once("dialog", (d) => {
    expect(d.message()).toMatch(new RegExp(`^Close this assessment in ${chem.periods[2].label} now\\?`));
    void d.accept();
  });
  await row.getByRole("button", { name: "Close now" }).click();
  await expect(row.getByTestId("row-closed")).toHaveText("Closed");
  await expect(row.getByRole("button", { name: "Close now" })).toHaveCount(0);
});
