import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedBlanksClass, type BlanksClass } from "./blanks-seed";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// Random draws pull whole passage groups (docs/review/passage-draw.md; Nic
// chose option A): in the builder, a random block from a skill that is only
// passages says plainly when its number can't be made from whole groups,
// and what to try; a student's quiz with "4 random" from a skill with a
// three-question passage and two questions on their own gets the passage
// once, with its three questions together, and exactly 4 questions.
// Chromium (quizzes run full screen).

test.describe.configure({ mode: "serial" });

let c: BlanksClass;
let draftId: string;
let quizPeriodId: string;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedBlanksClass("k83");
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  // The fixture is plain JavaScript (its course defaults to null), so give it a type here.
  const { createObjective } = (await import("../supabase/tests/lib/fixtures.mjs")) as unknown as {
    createObjective: (s: unknown, teacherId: string, count: number, title: string, courseId: string) => Promise<{ objectiveId: string; questionIds: string[] }>;
  };
  const s = await Session.open(`e2e-passage-draw-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ id: teacherId }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const passage = async (skill: string, title: string, text: string, ids: string[]) => {
      const [{ p }] = await s.as(teacherId, "select public.create_passage($1, $2, $3, $4) as p", [skill, title, `<p>${text}</p>`, text]);
      for (const q of ids) await s.as(teacherId, "select public.set_question_passage($1, $2)", [q, p]);
    };
    // Gas laws: a passage with three questions, and two on their own.
    const gas = await createObjective(s, teacherId, 5, "Gas laws", c.courseId);
    await passage(gas.objectiveId, "Syringe data", "A sealed syringe of air was pressed from 60 mL to 30 mL.", gas.questionIds.slice(0, 3));
    // Rates: only passages, two of three questions each.
    const rates = await createObjective(s, teacherId, 6, "Rates", c.courseId);
    await passage(rates.objectiveId, "Tablet trials", "Tablets dissolved in warm and cold water.", rates.questionIds.slice(0, 3));
    await passage(rates.objectiveId, "Marble chips", "Marble chips reacted with acid.", rates.questionIds.slice(3));

    const [{ id: quiz }] = await s.as(teacherId, "select public.new_assessment($1, null) as id", [c.courseId]);
    await s.as(teacherId, "select public.save_assessment_settings($1, $2::jsonb)", [quiz, JSON.stringify({ title: "Gas laws quiz", shuffle_questions: false })]);
    await s.as(teacherId, "select public.set_test_items($1, $2::jsonb)", [
      quiz,
      JSON.stringify([{ kind: "random", objective_id: gas.objectiveId, count: 4, points: 2 }]),
    ]);
    const past = new Date(Date.now() - 60_000).toISOString();
    const later = new Date(Date.now() + 86_400_000).toISOString();
    await s.as(teacherId, "select public.assign_assessment($1, $2, $3, $4, null, $5, null, null, null)", [quiz, c.periodId, past, later, "closed"]);
    const [{ id: aa }] = await s.owner("select id from public.assessment_assignments where assessment_id = $1", [quiz]);
    quizPeriodId = aa;

    const [{ id: draft }] = await s.as(teacherId, "select public.new_assessment($1, null) as id", [c.courseId]);
    await s.as(teacherId, "select public.save_assessment_settings($1, $2::jsonb)", [draft, JSON.stringify({ title: "Rates quiz" })]);
    draftId = draft;
  } finally {
    await s.close();
  }
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. the builder: a number that can't be made from whole passages says so and what to try; one that can is added", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${draftId}`);
  await closeTour(page);
  await page.getByTestId("add-question").click();
  await page.getByRole("button", { name: "Random from a skill" }).click();
  await page.getByLabel("Skill", { exact: true }).selectOption({ label: "Rates" });
  await expect(page.getByText("6 questions to draw from. A passage’s questions come together and count toward the number.")).toBeVisible();
  await page.getByLabel("How many").fill("4");
  await expect(page.getByTestId("random-questions").getByRole("alert").filter({ hasText: "drawn together" })).toHaveText(
    "A passage's questions are drawn together, so 4 can't be made exactly from this skill. Draw 3 or 6 instead, or add questions that don't use a passage.",
  );
  await expect(page.getByRole("button", { name: "Add random block" })).toBeDisabled();

  await page.getByLabel("How many").fill("3");
  await expect(page.getByTestId("random-questions").getByRole("alert").filter({ hasText: "drawn together" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add random block" }).click();
  const row = page.getByTestId("test-item").filter({ hasText: "3 random from Rates" });
  await expect(row).toContainText("Each student gets 3 questions drawn from 6 questions. A passage’s questions come together.");
  await expect(row.getByTestId("random-block-problem")).toHaveCount(0);
  await expect(page.getByTestId("tab-questions-status")).toContainText("3 questions");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("2. a student's quiz: exactly 4 questions, the passage once with its three questions together", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${quizPeriodId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await expect(main.getByTestId("test-question")).toHaveCount(4);
  const passage = main.getByTestId("passage");
  await expect(passage).toHaveCount(1);
  await expect(passage).toContainText("A sealed syringe of air was pressed from 60 mL to 30 mL.");
  // A question on its own can come before or after the passage's three.
  await expect(main.getByText(/^Questions (1–3|2–4) are about this passage\.$/)).toBeVisible();
  await expect(main.getByTestId("test-question").getByRole("link", { name: "Back to the passage" })).toHaveCount(3);
  await expect(page.locator("body")).not.toContainText(/master/i);
});
