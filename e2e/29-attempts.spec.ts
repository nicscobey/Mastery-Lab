import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { acceptConfirm, cancelConfirm, closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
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

/** Straight in the database, as someone in the seed: what another page did meanwhile. */
async function asPerson(who: "teacher" | "student", sql: string, values: unknown[]): Promise<Record<string, unknown>[]> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-attempts-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const id = who === "student" ? seed.studentId : (await s.owner("select teacher_id as id from public.courses where id = $1", [chem.id]))[0].id;
    return await s.as(id, sql, values);
  } finally {
    await s.close();
  }
}
const asTeacher = (sql: string, values: unknown[]) => asPerson("teacher", sql, values);
const asStudent = (sql: string, values: unknown[]) => asPerson("student", sql, values);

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
    await another.getByTestId("allow-another-attempt").click();
    await cancelConfirm(page, / has already seen the right answers for this assessment\.$/);
    // Cancel really cancels: nothing was saved.
    await expect(another.getByRole("status")).toBeHidden();
    await another.getByLabel("Opens").fill("2030-01-01T09:00");
    await another.getByLabel("Closes").fill("2030-01-01T10:00");
    await another.getByTestId("allow-another-attempt").click();
    await acceptConfirm(page);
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

  test("another attempt the teacher gave them is on Home and in the class until it's taken; one everyone may take isn't", async ({ page }) => {
    const periods = [{ classId: p2.id, opensMinutes: -120, dueMinutes: 24 * 60, release: "on_submit" }];
    const work = [{ period: 0, studentId: seed.studentId, submit: true }];
    const given = make("Given again quiz", { periods, work }).assignments[0];
    const everyone = make("Everyone twice quiz", { attempts: { allowed: 2 }, periods, work }).assignments[0];
    make("Over already quiz", { periods: [{ classId: p2.id, opensMinutes: -180, dueMinutes: -120, lockMinutes: -60, release: "on_submit" }], work });
    const row = (id: string) => page.locator(`[data-testid="home-test"][data-test-id="${id}"]`);
    // The class page: how much of the quiz's unit is done, its row, and Up next.
    const unit = (title: string) => page.getByTestId("student-unit").filter({ hasText: `${title} unit` });
    const inUnit = unit("Given again quiz").getByTestId("student-assignment");
    const next = page.getByTestId("up-next").getByRole("listitem").filter({ hasText: "Given again quiz" });
    const classPage = async (done: string, upNext: boolean) => {
      // Overview, then Unit work: each has Up next.
      for (const path of ["", "/work"]) {
        await page.goto(`/classes/${chem.id}${path}`);
        await expect(page.getByTestId("up-next")).toBeVisible();
        await expect(next).toHaveCount(upNext ? 1 : 0);
        if (upNext) await expect(next.getByRole("link", { name: "Start attempt 2" })).toBeVisible();
      }
      await expect(unit("Given again quiz").locator("summary")).toContainText(done);
      await expect(unit("Everyone twice quiz").locator("summary")).toContainText("All 1 done");
    };
    await classPage("All 1 done", false);
    // Handed in: neither is work to do.
    await page.goto("/");
    await closeTour(page);
    await expect(page.getByTestId("homework")).toBeVisible();
    await expect(row(given)).toHaveCount(0);
    await expect(row(everyone)).toHaveCount(0);

    // Given for later: on the day it opens. The day after tomorrow is always "Coming up" or the next school day.
    const at = (days: number) => new Date(Date.now() + days * 24 * 3600_000).toISOString();
    const give = (opens: string | null, closes: string | null) => asTeacher("select public.allow_another_attempt($1, $2, $3::timestamptz, $4::timestamptz)", [given, seed.studentId, opens, closes]);
    await give(at(3), at(4));
    await page.goto("/my-work");
    await expect(row(given)).toContainText("attempt 2 · opens");
    await expect(row(given).getByRole("link", { name: /^Start/ })).toHaveCount(0);
    await classPage("0 of 1 done", false);
    await expect(inUnit).toContainText("Attempt 2 opens");
    // Handed in, "closes" until it has.
    await expect(inUnit).toContainText("closes ");
    await expect(unit("Everyone twice quiz").getByTestId("student-assignment")).toContainText("closes ");
    await expect(unit("Over already quiz").getByTestId("student-assignment")).toContainText("closed ");

    // Open now, and closing before the rest of the work is due: first in Up next.
    await give(at(-1), at(0.02));
    await classPage("0 of 1 done", true);
    await expect(next).toContainText("You can take it again");
    await give(at(-1), at(1));
    await page.goto("/");
    const open = page.getByTestId("home-tests").locator(`[data-test-id="${given}"]`);
    await expect(open).toContainText("attempt 2");
    await expect(row(everyone)).toHaveCount(0);
    await open.getByRole("link", { name: "Start: Given again quiz" }).click();
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-attempt-note")).toContainText("Attempt 2");
    await expect(main.getByTestId("start-test")).toBeVisible();

    // Started: Resume. Handed in: gone.
    const [{ r }] = await asStudent("select public.start_assessment_attempt($1, null) as r", [given]);
    await page.goto("/");
    await expect(open.getByRole("link", { name: "Resume: Given again quiz" })).toBeVisible();
    await asStudent("select public.submit_assessment_attempt($1)", [(r as { attempt_id: string }).attempt_id]);
    await page.goto("/");
    await expect(page.getByTestId("homework")).toBeVisible();
    await expect(row(given)).toHaveCount(0);
    await classPage("All 1 done", false);
  });
});
