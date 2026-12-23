import { expect, test, type Locator, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { png } from "./test-files";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Pictures in questions, P1 (docs/number-and-picture-questions-design.md,
// Part 2; docs/review/question-pictures.md): the teacher adds a picture to
// the question, one to a choice and one to the explanation, describes two of
// them (the third shows "No description yet"), saves, and sees all three in
// the bank. A student practicing that skill (the question and 9 copies of
// it, as a practice needs 10) sees the question's and the choice's
// pictures, opens one larger, and sees the explanation's picture only after
// answering. Chromium, like the other practice specs.

test.describe.configure({ mode: "serial" });

let c: NumberClass;
let pictureAssignmentId: string;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("p60");
});

const file = (name: string, w: number, h: number, rgb: [number, number, number]) => ({ name, mimeType: "image/png", buffer: png(w, h, rgb) });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function choose(page: Page, open: () => Promise<void>, f: ReturnType<typeof file>) {
  const chooser = page.waitForEvent("filechooser");
  await open();
  await (await chooser).setFiles(f);
}

/** The picture really drew (its file came back), not just its box. */
async function expectDrawn(picture: Locator) {
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
}

const PROMPT = "Which flask holds the most liquid?";

test("1. the teacher adds pictures to the question, a choice and the explanation, and sees them in the bank", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/skills/${c.otherSkillId}/questions/new`);
  await closeTour(page);

  await page.getByLabel("Question", { exact: true }).fill(PROMPT);
  // One editor now (R1b): a second line, then the picture where the cursor is.
  await page.keyboard.press("Enter");
  await page.keyboard.type("Look at the liquid levels.");
  await choose(page, () => page.getByTestId("add-picture-prompt").click(), file("flasks.png", 800, 400, [40, 120, 200]));
  const promptPicture = page.getByRole("group", { name: "Picture 1 in the question" });
  await expect(promptPicture.getByTestId("no-description")).toHaveText("No description yet");
  await promptPicture.getByLabel("Describe picture 1 in the question").fill("Three flasks: A, B and C");
  await expect(promptPicture.getByTestId("no-description")).toHaveCount(0);

  await page.getByLabel("Choice A", { exact: true }).fill("Flask A");
  await page.getByLabel("Choice B", { exact: true }).fill("Flask B");
  await page.getByLabel("Choice C", { exact: true }).fill("Flask C");
  await page.getByLabel("Choice D", { exact: true }).fill("They hold the same");
  await choose(page, () => page.getByRole("button", { name: "Add a picture to choice A" }).click(), file("flask-a.png", 300, 300, [200, 60, 60]));
  const choicePicture = page.getByRole("group", { name: "Picture in choice A" });
  await choicePicture.getByLabel("Describe picture in choice a").fill("A tall flask");

  await page.getByLabel("Explanation (optional)", { exact: true }).fill("Flask A's level is highest.");
  await choose(page, () => page.getByTestId("add-picture-explanation").click(), file("levels.png", 600, 300, [60, 160, 90]));
  await expect(page.getByRole("group", { name: "Picture 1 in the explanation" }).getByTestId("no-description")).toBeVisible();

  // Saving waits for the uploads.
  await expect(page.getByTestId("picture-uploading")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId("picture-save-state")).toHaveCount(0);
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(new RegExp(`/skills/${c.otherSkillId}(#q-.*)?$`));

  const row = page.locator("li", { hasText: PROMPT }).first();
  await row.locator("summary").click();
  const pictures = row.getByTestId("question-picture");
  await expect(pictures).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) await expectDrawn(pictures.nth(i));
  await expect(row.getByText("[[picture:")).toHaveCount(0);
  await expect(row.getByRole("img", { name: "Three flasks: A, B and C" })).toBeVisible();

  // A practice of that skill: it needs 10 active questions, so 9 copies
  // (made as STEMwise copies a question: the copies' pictures are the same
  // files), each dealt with its pictures.
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  // Plain JavaScript helpers: their defaults (courseId = null) aren't types.
  const { createAssignment, createPublishedReview } = (await import("../supabase/tests/lib/fixtures.mjs")) as unknown as Record<
    "createAssignment" | "createPublishedReview",
    (...args: unknown[]) => Promise<string>
  >;
  const s = await Session.open(`e2e-pictures-${Math.random().toString(36).slice(2, 7)}`);
  try {
    await s.owner(
      `do $$
       declare
         v_q public.questions;
         v_new uuid;
         v_key public.question_answer_keys;
       begin
         select * into v_q from public.questions where objective_id = '${c.otherSkillId}' and prompt like '${PROMPT}%';
         select * into v_key from public.question_answer_keys where question_id = v_q.id;
         for i in 1..9 loop
           insert into public.questions (teacher_id, objective_id, prompt, status, copied_from_id, shuffle_choices, answer_type)
           values (v_q.teacher_id, v_q.objective_id, v_q.prompt, 'active', v_q.id, v_q.shuffle_choices, 'choice')
           returning id into v_new;
           insert into public.question_choices (id, question_id, body, position)
             select gen_random_uuid(), v_new, body, position from public.question_choices where question_id = v_q.id;
           insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
             select v_new, c.id, v_key.explanation from public.question_choices c
              where c.question_id = v_new
                and c.position = (select position from public.question_choices where id = v_key.correct_choice_id);
         end loop;
       end $$`,
    );
    const [{ teacher_id: teacherId, class_id: classId }] = await s.owner(
      "select q.teacher_id, a.class_id from public.questions q, public.assignments a where q.objective_id = $1 and a.id = $2 limit 1",
      [c.otherSkillId, c.assignmentId],
    );
    const [{ n }] = await s.owner("select count(*)::int as n from public.question_pictures p join public.questions q on q.id = p.question_id where q.objective_id = $1", [c.otherSkillId]);
    expect(n).toBe(30);
    const reviewId = await createPublishedReview(s, teacherId, [c.otherSkillId], "Flask practice", c.courseId);
    pictureAssignmentId = await createAssignment(s, teacherId, { reviewId, classId });
  } finally {
    await s.close();
  }
});

test("2. a student sees the question's and the choice's pictures, opens one larger, and the explanation's only after answering", async ({ page }) => {
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${pictureAssignmentId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();

  const prompt = page.getByTestId("prompt");
  await expect(prompt).toContainText(PROMPT);
  await expect(prompt).toContainText("Look at the liquid levels.");
  await expect(prompt).not.toContainText("[[picture:");
  await expectDrawn(prompt.getByTestId("question-picture"));
  const tall = page.getByRole("img", { name: "A tall flask" });
  await expect(tall).toBeVisible();
  await expect(page.getByTestId("question-picture")).toHaveCount(2);

  // Larger on a click; Esc closes it, and it didn't pick the choice.
  await prompt.getByTestId("question-picture").click();
  const dialog = page.getByRole("dialog", { name: "Three flasks: A, B and C" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("check-answer")).toBeDisabled();

  // The words, not the picture: a click on that opens it larger.
  await page.locator("label").getByText("Flask A", { exact: true }).click();
  await page.getByTestId("check-answer").click();
  await expect(page.getByTestId("answer-result")).toHaveText("Correct!");
  await expect(page.getByText("Flask A's level is highest.")).toBeVisible();
  await expect(page.getByTestId("question-picture")).toHaveCount(3);
  await expectDrawn(page.getByRole("button", { name: "Picture in the explanation (open larger)" }));
});

// Roadmap, pictures in questions: "Pictures without a description". Each of
// the 10 questions above has one (its explanation's picture).
test("3. the teacher finds the pictures with no description: from Units, then filtered on the skill", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  const notice = page.getByTestId("undescribed-pictures").filter({ visible: true });
  await expect(notice.locator("summary")).toHaveText("10 pictures in 1 skill have no description");
  await notice.locator("summary").click();
  await expect(notice).toContainText("Students using a screen reader hear nothing for these pictures.");
  await notice.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/skills/${c.otherSkillId}\\?pictures=undescribed$`));

  const filter = page.getByTestId("undescribed-filter").filter({ visible: true });
  await expect(filter).toHaveText("✕ Pictures without a description (10)");
  await expect(filter).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("undescribed-note").filter({ visible: true })).toContainText("Open a question to describe its pictures.");
  await expect(page.locator("li[id^='q-']").filter({ visible: true })).toHaveCount(10);

  // Drafts keeps the filter: there are none.
  await page.getByRole("link", { name: /^Drafts \(/ }).click();
  await expect(page).toHaveURL(/\?status=draft&pictures=undescribed$/);
  await expect(page.getByTestId("undescribed-note").filter({ visible: true })).toHaveText("Every picture in these questions has a description.");

  // Off again: back to every active question.
  await page.getByRole("link", { name: /^Active \(/ }).click();
  await expect(page).toHaveURL(new RegExp(`/skills/${c.otherSkillId}\\?pictures=undescribed$`));
  await page.getByTestId("undescribed-filter").filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/skills/${c.otherSkillId}$`));
  await expect(page.getByTestId("undescribed-filter").filter({ visible: true })).toHaveText("Pictures without a description (10)");
});

// Roadmap, pictures in questions: the assessment's quick "Write new" form
// takes pictures too, as the bank's editor does.
test("4. Write new on an assessment: a picture in the question, described, saved with it", async ({ page }) => {
  test.setTimeout(90_000);
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-write-pictures-${Math.random().toString(36).slice(2, 7)}`);
  let testId = "";
  try {
    const [{ id: teacherId }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    [{ id: testId }] = await s.as(teacherId, "select public.new_assessment($1, null) as id", [c.courseId]);
  } finally {
    await s.close();
  }

  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${testId}`);
  await closeTour(page);
  await page.getByRole("tab", { name: "Write new" }).click();
  const form = page.getByTestId("write-question");
  await form.getByLabel("Question", { exact: true }).fill("Which beaker is fullest?");
  await choose(page, () => form.getByTestId("add-picture-prompt").click(), file("beakers.png", 600, 300, [90, 90, 200]));
  const picture = form.getByRole("group", { name: "Picture 1 in the question" });
  await expect(picture.getByTestId("no-description")).toHaveText("No description yet");
  await picture.getByLabel("Describe picture 1 in the question").fill("Three beakers, the middle one fullest");
  for (const [i, letter] of ["A", "B", "C", "D"].entries()) {
    await form.getByLabel(`Choice ${letter}`, { exact: true }).fill(["Left", "Middle", "Right", "All the same"][i]);
  }
  await form.getByLabel("Choice B is correct").check();
  await expect(form.getByTestId("picture-uploading")).toHaveCount(0, { timeout: 20_000 });
  await expect(form.getByTestId("picture-save-state")).toHaveCount(0);
  await form.getByRole("button", { name: "Save and add to test" }).click();
  await expect(page.getByTestId("test-item").filter({ hasText: "Which beaker is fullest?" })).toBeVisible();
  // A fresh form, and the question kept its picture and description.
  await expect(form.getByRole("group", { name: "Picture 1 in the question" })).toHaveCount(0);
  const s2 = await Session.open(`e2e-write-pictures-check-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const rows = await s2.owner(
      `select p.place, p.alt_text from public.question_pictures p join public.questions q on q.id = p.question_id
        where q.prompt like 'Which beaker is fullest?%'`,
    );
    expect(rows).toEqual([{ place: "prompt", alt_text: "Three beakers, the middle one fullest" }]);
  } finally {
    await s2.close();
  }

  // Preview as student shows the picture (Dec 21 hand test, bug 2: it said
  // "This picture didn't load" in a sliver of a box).
  await page.goto(`/classes/${c.courseId}/tests/${testId}/preview`);
  await page.getByRole("button", { name: "Start preview" }).click();
  await expectDrawn(page.getByTestId("question-picture").first());
  await expect(page.getByTestId("question-picture-failed")).toHaveCount(0);
  await expect(page.getByTestId("question-picture").first().locator("img")).toHaveAttribute("alt", "Three beakers, the middle one fullest");
});
