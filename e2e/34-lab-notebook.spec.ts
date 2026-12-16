import { expect, test } from "@playwright/test";
import type { AttemptRecord } from "@/lib/labs/titration/attempt";
import { SALTY_QUESTIONS, SALTY_SCRIPT } from "@/lib/labs/titration/salty-script";
import { ANSWER_IDS, scoreAttempt } from "@/lib/labs/titration/scoring";
import { authFile } from "./seed-data";

// The titration lab's notebook widgets (app/ui/labs/notebook/): the data
// table on the in-room screen, the answer boxes and Salty's questions on the
// results sheet. A guided run in a teacher's Preview with the test panel
// (?dev=1) to the end: a reading typed in the table, the results sheet
// filled in and checked, and handed in. The score on the report is the
// scoring module's score for the record the page kept (the same score).

test.use({
  storageState: authFile("teacher"),
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

type LabState = { reading: number; attempt: AttemptRecord };
const stepIndex = (id: string) => {
  const i = SALTY_SCRIPT.steps.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`No step ${id}`);
  return i;
};

test("a guided run to the end through the notebook widgets gives the same score", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/labs/titration/lab?preview=1&dev=1");
  await page.getByTestId("enter-lab").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  const labState = () => page.evaluate(() => (window as unknown as { __labState: LabState }).__labState);
  const jump = async (index: number) => {
    await page.getByTestId("jump-select").selectOption(String(index));
    await page.getByTestId("jump-go").click();
  };

  // The data table: the step's cell is selected; typing the reading records it in that cell.
  await jump(stepIndex("initial-1"));
  // The live table only shows with the camera at the computer (as a student clicks it).
  await page.evaluate(() => (window as unknown as { __labPicks: { activate(id: string): void } }).__labPicks.activate("computer"));
  const cell = page.locator('[data-testid^="cell-"][aria-pressed="true"]');
  await expect(cell).toHaveCount(1);
  await expect(cell).toHaveAttribute("data-testid", /^cell-\d-initial$/);
  const label = (await cell.getAttribute("aria-label"))!.replace(/, empty$/, "");
  const reading = (await labState()).reading.toFixed(2);
  const box = page.getByTestId("reading-input");
  await box.fill(reading, { force: true });
  await page.getByTestId("record").dispatchEvent("click");
  // Recording moves the selection on, so find the cell by its name.
  const recorded = page.getByRole("button", { name: `${label}, ${reading}` });
  await expect(recorded).toHaveText(reading);

  // To the end: the last step, then on through Salty's lines until the results sheet opens.
  await jump(SALTY_SCRIPT.steps.length - 1);
  const sheet = page.getByTestId("results-sheet");
  for (let i = 0; i < 30 && !(await sheet.isVisible()); i += 1) {
    const next = page.getByTestId("salty-next");
    if (await next.isVisible()) await next.click();
    else await page.waitForTimeout(500);
  }
  await expect(sheet).toBeVisible();

  // Answer boxes: type all four; one check gives each a note.
  const typed = { [ANSWER_IDS.average]: "23.45 mL", [ANSWER_IDS.molesNaOH]: "0.002345 mol", [ANSWER_IDS.molesHCl]: "0.002345 mol", [ANSWER_IDS.concentration]: "0.0938 M" };
  for (const [id, text] of Object.entries(typed)) await page.getByTestId(`answer-${id}`).fill(text);
  await page.getByTestId("check-answers").click();
  for (const id of Object.keys(typed)) await expect(page.getByTestId(`${id}-check-result`)).toBeVisible();

  // Salty's questions: one choice each. Hand in appears once everything is answered, and asks first.
  await expect(page.getByTestId("hand-in")).toHaveCount(0);
  for (const q of SALTY_QUESTIONS) await page.getByTestId(`answer-${q.id}-0`).check();
  await page.getByTestId("hand-in").click();
  const confirm = page.getByTestId("hand-in-confirm");
  await expect(confirm).toContainText("Hand in your lab?");
  await confirm.getByTestId("hand-in-yes").click();

  const report = page.getByTestId("lab-report");
  await expect(report).toBeVisible();
  const { attempt } = await labState();
  // The page kept what was typed and chosen.
  for (const [id, text] of Object.entries(typed)) expect(attempt.answers[id]).toBe(text);
  for (const q of SALTY_QUESTIONS) expect(attempt.answers[q.id]).toBe(0);
  // And its score is the scoring module's for that record.
  const score = scoreAttempt(attempt, SALTY_QUESTIONS);
  expect(score).not.toBeNull();
  const points = Number.isInteger(score!.total) ? String(score!.total) : score!.total.toFixed(1);
  await expect(page.getByTestId("report-total")).toHaveText(`${points} / ${score!.outOf}`);
});
