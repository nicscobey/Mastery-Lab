import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedBlanksClass, type BlanksClass } from "./blanks-seed";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// K5, Shared passages (docs/canvas-import-phase-2-design.md step 3;
// docs/review/shared-passages.md): the teacher writes a passage on a skill
// page, goes straight on to a question about it (the Passage choice is
// already set), and sees the question under the passage; a student
// practicing a skill whose questions share a long passage sees it above the
// card, folded, with "Show the whole passage"; on a quiz the passage shows
// once before its questions. Chromium (practice and quizzes run full
// screen).

test.describe.configure({ mode: "serial" });

const LONG = `The class measured how fast a tablet dissolved at four temperatures. ${"Each trial used the same mass of tablet and the same volume of water. ".repeat(20)}At the end, every group compared its times.`;

let c: BlanksClass;
let quizPeriodId: string;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedBlanksClass("k76");
  // Every practice question in the first skill shares one long passage.
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-passages-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ id: teacherId }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const [{ p }] = await s.as(teacherId, "select public.create_passage($1, 'Dissolving lab', $2, $3) as p", [
      c.skillId,
      `<p>${LONG}</p><div data-embed="pbs" data-id="made-up-activity:EN" data-title="Dissolving activity" data-aspect="4:3"></div>`,
      LONG,
    ]);
    const questions = await s.owner("select id from public.questions where objective_id = $1", [c.skillId]);
    for (const q of questions) await s.as(teacherId, "select public.set_question_passage($1, $2)", [q.id, p]);
    // A quiz with two of the passage's questions, in order.
    const [{ id: quiz }] = await s.as(teacherId, "select public.new_assessment($1, null) as id", [c.courseId]);
    await s.as(teacherId, "select public.save_assessment_settings($1, $2::jsonb)", [quiz, JSON.stringify({ title: "Dissolving quiz", shuffle_questions: false })]);
    await s.as(teacherId, "select public.set_test_items($1, $2::jsonb)", [
      quiz,
      JSON.stringify(questions.slice(0, 2).map((q: { id: string }) => ({ kind: "question", question_id: q.id, points: 1 }))),
    ]);
    const past = new Date(Date.now() - 60_000).toISOString();
    const later = new Date(Date.now() + 86_400_000).toISOString();
    await s.as(teacherId, "select public.assign_assessment($1, $2, $3, $4, null, $5, null, null, null)", [quiz, c.periodId, past, later, "closed"]);
    const [{ id: aa }] = await s.owner("select id from public.assessment_assignments where assessment_id = $1", [quiz]);
    quizPeriodId = aa;
  } finally {
    await s.close();
  }
});

/** The activity's website, made up: a page with one button. */
const activitySite = (page: Page) =>
  page.route("https://www.pbslearningmedia.org/**", (r) => r.fulfill({ contentType: "text/html", body: `<button onclick="this.textContent='Added'">Add heat</button>` }));
/** Clicks in the activity: the window loses focus to it, as a real browser says. */
async function useActivity(page: Page) {
  await page.evaluate(() => window.addEventListener("blur", () => document.body.setAttribute("data-blurred", "")));
  const frame = page.getByTestId("passage").frameLocator("iframe");
  await frame.getByRole("button", { name: "Add heat" }).click();
  await expect(frame.getByRole("button", { name: "Added" })).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-blurred", "");
  await page.waitForTimeout(1500); // Longer than the page's own check of its focus.
}

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. the teacher writes a passage, goes on to a question about it, and sees the question under the passage", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  const skill = `/classes/${c.courseId}/skills/${c.otherSkillId}`;
  await page.goto(skill);
  await closeTour(page);
  await page.getByRole("link", { name: "New passage" }).click();
  await expect(page).toHaveURL(new RegExp(`${skill}/passages/new$`));

  // A title alone isn't enough.
  await page.getByLabel("Title").fill("Balloon in the freezer");
  await page.getByRole("button", { name: "Save passage" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Write the passage" })).toHaveText("Write the passage first: it needs some text.");

  await page.getByTestId("passage-editor-box").click();
  await page.keyboard.type("A balloon was filled at 25 °C and then put in a freezer at −18 °C for an hour.");
  await page.getByRole("button", { name: "Save and add a question" }).click();
  await expect(page).toHaveURL(new RegExp(`${skill}/questions/new\\?passage=[0-9a-f-]{36}$`));
  await closeTour(page);
  await expect(page.getByTestId("question-passage").locator("option:checked")).toHaveText("Balloon in the freezer");

  await page.getByLabel("Question", { exact: true }).fill("What happened to the balloon's volume?");
  for (const [letter, text] of [["A", "It got smaller"], ["B", "It got bigger"], ["C", "It stayed the same"], ["D", "It popped"]]) {
    await page.getByLabel(`Choice ${letter}`, { exact: true }).fill(text);
  }
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(new RegExp(`${skill}#q-[0-9a-f-]{36}$`));

  const group = page.getByTestId("passage-group");
  await expect(group).toHaveCount(1);
  await expect(group).toContainText("Passage: Balloon in the freezer");
  await expect(group.locator("li", { hasText: "What happened to the balloon's volume?" })).toHaveCount(1);
  await expect(group.getByRole("link", { name: "+ Add a question about it" })).toBeVisible();

  // Editing the question keeps its passage chosen.
  await group.locator("li", { hasText: "balloon's volume" }).first().locator("summary").click();
  await group.getByRole("link", { name: "Edit", exact: true }).first().click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByTestId("question-passage").locator("option:checked")).toHaveText("Balloon in the freezer");

  // Editing the passage: nobody has been given it, so no note about answers.
  await page.goto(skill);
  await page.getByTestId("passage-group").getByRole("link", { name: "Edit passage" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Balloon in the freezer");
  await expect(page.getByTestId("passage-frozen-note")).toHaveCount(0);
  await expect(page.getByText("1 question is about this passage.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("2. practice: the passage sits above the card, folded when long, and opens with Show the whole passage", async ({ page }) => {
  await activitySite(page);
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${c.assignmentId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();
  await expect(page.getByTestId("prompt")).toBeVisible();

  const passage = page.getByTestId("passage");
  await expect(passage).toBeVisible();
  await expect(passage).toContainText("The class measured how fast a tablet dissolved");
  const show = passage.getByRole("button", { name: "Show the whole passage" });
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await show.click();
  await expect(passage.getByRole("button", { name: "Show less of the passage" })).toHaveAttribute("aria-expanded", "true");
  await expect(passage).toContainText("every group compared its times");
  await expect(page.locator("body")).not.toContainText(/master/i);

  // Using the activity in the passage isn't leaving: the question stays.
  await useActivity(page);
  await expect(page.getByTestId("prompt")).toBeVisible();
  await page.screenshot({ path: "test-results/shots/passage-activity.png" });
});

test("3. the teacher's passage is now frozen: its edit page says the answers keep it as it was", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/skills/${c.skillId}`);
  await closeTour(page);
  await page.getByTestId("passage-group").getByRole("link", { name: "Edit passage" }).click();
  await expect(page.getByTestId("passage-frozen-note")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete passage" })).toHaveCount(0);
});

test("4. a quiz: the passage shows once before its questions, says which ones, and each question links back to it", async ({ page }) => {
  await activitySite(page);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${quizPeriodId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await expect(main.getByTestId("test-question")).toHaveCount(2);
  const passage = main.getByTestId("passage");
  await expect(passage).toHaveCount(1);
  await expect(passage).toContainText("every group compared its times");
  await expect(main.getByText("Questions 1–2 are about this passage.")).toBeVisible();
  await expect(main.getByTestId("test-question").getByRole("link", { name: "Back to the passage" })).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText(/master/i);

  const sent: string[] = [];
  page.on("request", (r) => void (r.method() === "POST" && sent.push(r.postData() ?? "")));
  await useActivity(page);
  expect(sent.filter((b) => b.includes("window_blur"))).toEqual([]);
  await page.evaluate(() => (document.hasFocus = () => false));
  await expect.poll(() => sent.some((b) => b.includes("window_blur"))).toBe(true);
});
