import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Class-wide attempts (docs/one-page-builder-design.md §7, step 7 of §16):
// the Settings tab's Attempts card; the student's result offering "Start
// attempt 2 of 2", the wait before the next one, and after the lock a
// practice retake that needs no access code.
const { chem } = seed;
const [p2] = chem.periods;

test.describe.configure({ mode: "serial" });

type Made = { unit: string; test: string; assignments: string[] };
const make = (title: string, options: object): Made =>
  JSON.parse(execFileSync("node", [path.join(__dirname, "assessment-fixture.mjs"), chem.id, title, "2", JSON.stringify(options)], { encoding: "utf8" }));

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("the Attempts card: attempts allowed, the wait, Average; saved and kept", async ({ page }) => {
    const made = make("Attempts settings quiz", {});
    await page.goto(`/classes/${chem.id}/tests/${made.test}?tab=settings`);
    const allowed = page.getByTestId("attempts-allowed");
    await expect(allowed.getByLabel("1")).toBeChecked();
    await expect(page.getByTestId("attempt-wait")).toBeHidden();
    await allowed.getByLabel("3").check();
    await expect(page.getByTestId("tab-settings-status")).toContainText("3 attempts");
    const wait = page.getByTestId("attempt-wait");
    await wait.getByLabel("1 hour").check();
    await page.getByTestId("attempt-counts").getByLabel("Average").check();
    // (The note is always there, see-through until a save has finished.)
    await expect(page.getByTestId("attempt-counts").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
    await page.reload();
    await expect(page.getByTestId("attempts-allowed").getByLabel("3")).toBeChecked();
    await expect(page.getByTestId("attempt-wait").getByLabel("1 hour")).toBeChecked();
    await expect(page.getByTestId("attempt-counts").getByLabel("Average")).toBeChecked();
    await page.getByTestId("attempts-allowed").getByLabel("Unlimited").check();
    await expect(page.getByTestId("tab-settings-status")).toContainText("Unlimited attempts");
  });

  test("Allow another attempt warns when the student has seen the right answers (still allowed)", async ({ page }) => {
    const made = make("Answers seen quiz", {
      showAnswers: true,
      backdateJoins: [p2.id],
      periods: [{ classId: p2.id, opensMinutes: -180, dueMinutes: -60, release: "on_submit" }],
      work: [{ period: 0, studentId: seed.studentId, submit: true }],
    });
    await page.goto(`/classes/${chem.id}/tests/${made.test}/periods/${p2.id}`);
    const row = page.getByTestId("test-result-row").filter({ hasText: "Submitted" }).first();
    await row.getByTestId("student-manage").locator("summary").click();
    const another = row.getByTestId("student-another-attempt");
    let message = "";
    page.once("dialog", (dialog) => {
      message = dialog.message();
      void dialog.dismiss();
    });
    await another.getByTestId("allow-another-attempt").click();
    expect(message).toMatch(/ has already seen the right answers for this assessment\.$/);
    await expect(another.getByRole("status")).toBeHidden();
    page.once("dialog", (dialog) => void dialog.accept());
    await another.getByLabel("Opens").fill("2030-01-01T09:00");
    await another.getByLabel("Closes").fill("2030-01-01T10:00");
    await another.getByTestId("allow-another-attempt").click();
    await expect(another.getByRole("status")).toHaveText("Saved.");
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("the result offers attempt 2 of 2; its start page asks for the code again", async ({ page }) => {
    const made = make("Two tries quiz", {
      accessCode: "MOLE42",
      attempts: { allowed: 2 },
      periods: [{ classId: p2.id, opensMinutes: -120, dueMinutes: 24 * 60, release: "on_submit" }],
      work: [{ period: 0, studentId: seed.studentId, submit: true }],
    });
    await page.goto(`/tests/${made.assignments[0]}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-attempts")).toHaveText("Attempt 1 of 2 · Your highest score counts.");
    await main.getByTestId("start-next-attempt").click();
    await expect(main.getByTestId("test-attempt-note")).toContainText("Attempt 2 of 2. New questions or a new order.");
    await expect(main.getByTestId("student-access-code")).toBeVisible();
  });

  test("with a wait, the result says when the next attempt can start", async ({ page }) => {
    const made = make("Wait an hour quiz", {
      attempts: { allowed: 3, wait: "hour" },
      periods: [{ classId: p2.id, opensMinutes: -120, dueMinutes: 24 * 60, release: "on_submit" }],
      work: [{ period: 0, studentId: seed.studentId, submit: true }],
    });
    await page.goto(`/tests/${made.assignments[0]}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-attempt-wait")).toContainText("You can start attempt 2 of 3");
    await expect(main.getByTestId("start-next-attempt")).toBeHidden();
    // Asking for it anyway shows the result again.
    await page.goto(`/tests/${made.assignments[0]}?attempt=next`);
    await expect(main.getByTestId("test-result")).toBeVisible();
  });

  test("after the lock: Retake for practice, with no access code; it won't change the grade", async ({ page }) => {
    const made = make("Practice after lock quiz", {
      accessCode: "MOLE42",
      attempts: { allowed: 1, afterLock: "practice" },
      periods: [{ classId: p2.id, opensMinutes: -180, dueMinutes: -120, lockMinutes: -60, release: "on_submit" }],
      work: [{ period: 0, studentId: seed.studentId, submit: true }],
    });
    await page.goto(`/tests/${made.assignments[0]}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-result")).toContainText("A practice retake won’t change it.");
    await main.getByTestId("start-practice-retake").click();
    await expect(main.getByTestId("test-practice-note")).toContainText("Practice retake. It won’t change your grade.");
    await expect(main.getByTestId("student-access-code")).toBeHidden();
    await expect(main.getByTestId("start-test")).toBeVisible();
  });
});
