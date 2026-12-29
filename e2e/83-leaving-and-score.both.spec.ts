import { expect, test, type Browser, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";
import { withTriggersOff } from "./triggers-off.mjs";

// Where leaving a quiz (e2e/83-leaving-a-test) meets the score so far
// (e2e/83-score-so-far): a student who is locked out, on a quiz with answers
// their teacher grades. "Molarity quiz": 1 and 2 points scored right away, 4
// written and 3 on paper.

test.setTimeout(100_000);

const SECRET = "Which unit is molarity measured in?";

async function owner<T>(work: (s: { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-83-leaving-and-score");
  try {
    return (await work(s)) as T;
  } finally {
    await s.close();
  }
}
/** Their time ends in `seconds` (the app only moves a deadline later, so its check is off for this). */
const endsIn = (c: NumberClass, seconds: number) =>
  owner((s) =>
    withTriggersOff(s, ["assessment_attempts"], () =>
      s.query("update public.assessment_attempts set started_at = now() - interval '1 hour', deadline_at = now() + make_interval(secs => $2) where assignment_id = $1 and status = 'in_progress'", [c.periodQuizId, seconds]),
    ),
  );

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
/** A browser run by a test never hides a tab by itself: this says it does, as a browser would. */
async function acts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __hidden: boolean };
    w.__hidden = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => w.__hidden });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (w.__hidden ? "hidden" : "visible") });
    document.hasFocus = () => !w.__hidden;
  });
}
/** Another tab, and back. */
async function leaves(page: Page) {
  for (const hidden of [true, false]) {
    await page.evaluate((h) => {
      if (h) window.dispatchEvent(new Event("blur"));
      (window as unknown as { __hidden: boolean }).__hidden = h;
      document.dispatchEvent(new Event("visibilitychange"));
      if (!h) window.dispatchEvent(new Event("focus"));
    }, hidden);
  }
  await expect(page.getByTestId("test-locked")).toBeVisible();
  // Nothing of the paper, and no score of any kind.
  await expect(page.getByTestId("test-question")).toHaveCount(0);
  const html = await page.evaluate(() => document.body.innerHTML);
  for (const secret of ["molarity measured", "It expands"]) expect(html).not.toContain(secret);
  await expect(page.getByTestId("score-so-far")).toHaveCount(0);
  await expect(page.getByTestId("test-score")).toHaveCount(0);
}
const main = (page: Page) => page.getByRole("main");
const question = (page: Page, text: string) => main(page).getByTestId("test-question").filter({ hasText: text });
/** Answers the choice question right, and types the written one. */
async function answers(page: Page) {
  await question(page, SECRET).locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  await question(page, "Explain why molarity").getByRole("textbox").click();
  await page.keyboard.type("It expands as it warms up.");
  await expect(main(page).getByTestId("save-status")).toHaveText("Saved · 2 of 4 answered");
}
async function begin(page: Page, label: string, attempts = 1) {
  const c = await seedNumberClass(`meet85-${label}-${page.context().browser()!.browserType().name()}`, { quiz: true, graded: true });
  await owner((s) => s.owner("update public.assessment_assignments set attempts_allowed = $2, attempt_counts = 'highest' where id = $1", [c.periodQuizId, attempts]));
  await acts(page);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  return c;
}
async function teacher(browser: Browser, c: NumberClass, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, c.teacherEmail);
  await page.goto(path);
  await closeTour(page);
  return page;
}
async function look(page: Page, name: string) {
  for (const [size, width, height] of [["phone", 375, 800], ["wide", 1280, 900]] as const) {
    await page.setViewportSize({ width, height });
    await settled(page);
    await expect(page.getByTestId("so-far-points")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} ${size}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/leaving-and-score-${name}-${size}-${page.context().browser()!.browserType().name()}.png`, fullPage: true });
  }
}

test("1. time runs out while they're locked out: handed in, a score so far, and the same on the page after", async ({ page, browser }) => {
  const c = await begin(page, "time");
  // The rules say both things: stay on the quiz, and what they'll see after.
  await expect(main(page).getByTestId("lock-rule")).toContainText("the questions are hidden until your teacher lets you back in");
  await expect(main(page).getByTestId("test-rules")).toContainText("You'll see a score so far right after you submit, and your final score when your teacher has graded the rest.");
  // And when scores show later, the score so far is still said.
  const showScores = (when: string) => owner((s) => s.owner("update public.assessment_assignments set results_release = $2 where id = $1", [c.periodQuizId, when]));
  await showScores("after_close");
  await page.reload();
  await expect(main(page).getByTestId("test-rules")).toContainText("You'll see a score so far after the window closes, and your final score when your teacher has graded the rest.");
  await showScores("on_submit");
  await page.reload();
  await main(page).getByTestId("start-test").click();
  await answers(page);
  await endsIn(c, 20);
  await page.reload();
  // The new time is on the page once it's open again.
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  await leaves(page);

  const done = main(page).getByTestId("test-done");
  await expect(done).toContainText("Time's up: your answers were submitted", { timeout: 50_000 });
  const soFar = done.getByTestId("score-so-far");
  await expect(soFar.getByTestId("so-far-points")).toHaveText("1 of 3 points");
  await expect(soFar).toContainText(/2 questions still being graded \(\d and \d\): 7 points/);
  await expect(page.getByTestId("test-locked")).toHaveCount(0);
  await expect(main(page)).not.toContainText("%");
  await look(page, "done");

  await page.goto(`/tests/${c.periodQuizId}`);
  const result = page.getByTestId("test-result");
  await expect(result).toContainText("Submitted when time ran out");
  await expect(result.getByTestId("so-far-points")).toHaveText("1 of 3 points");
  await expect(page.getByTestId("test-locked")).toHaveCount(0);
  expect(await page.content()).not.toContain("The volume changes");

  // The teacher: nobody left to let in, and the paper is there to grade.
  const tp = await teacher(browser, c, `/classes/${c.courseId}/tests/${c.quizId}/live`);
  await expect(tp.getByTestId("live-row").filter({ hasText: "Nia Student" })).toBeVisible();
  await expect(tp.getByTestId("waiting-to-get-in")).toHaveCount(0);
  await tp.goto(`/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}`);
  await expect(tp.getByTestId("result-so-far").filter({ visible: true })).toHaveText("1 of 3 so far");
  await expect(tp.getByTestId("result-to-grade").filter({ visible: true })).toHaveText("2 answers to grade, 7 points");
  await tp.context().close();
});

test("2. several attempts: locked out on the second while the first is graded, let back in, and each has its own score", async ({ page, browser }) => {
  const c = await begin(page, "attempts", 2);
  await main(page).getByTestId("start-test").click();
  await answers(page);
  await main(page).getByRole("button", { name: "Submit", exact: true }).click();
  await main(page).getByRole("button", { name: "Submit now" }).click();
  await expect(main(page).getByTestId("test-done").getByTestId("so-far-points")).toHaveText("1 of 3 points");

  await page.goto(`/tests/${c.periodQuizId}`);
  await main(page).getByTestId("start-next-attempt").click();
  await main(page).getByTestId("start-test").click();
  await answers(page);
  await question(page, "0.500 mol of NaCl").getByTestId("number-answer-value").fill("0.250");
  await question(page, "0.500 mol of NaCl").getByTestId("number-answer-unit").fill("M");
  await expect(main(page).getByTestId("save-status")).toHaveText("Saved · 3 of 4 answered");
  await leaves(page);

  // The first attempt's final score comes in meanwhile: it doesn't let them in, or show on the blocked page.
  await owner(async (s) => {
    const db = s as unknown as { owner: (sql: string, p?: unknown[]) => Promise<Record<string, unknown>[]>; as: (uid: unknown, sql: string, p?: unknown[]) => Promise<unknown> };
    const [{ id: t }] = await db.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const rows = await db.owner(
      `select i.attempt_id, i.question_id, q.answer_type from public.assessment_attempt_items i join public.questions q on q.id = i.question_id
         join public.assessment_attempts at on at.id = i.attempt_id
        where at.assignment_id = $1 and at.attempt_number = 1 and q.answer_type in ('written', 'paper')`,
      [c.periodQuizId],
    );
    for (const r of rows) await db.as(t, "select public.grade_test_answer($1, $2, $3, null)", [r.attempt_id, r.question_id, r.answer_type === "written" ? 4 : 3]);
  });
  await page.reload();
  await expect(page.getByTestId("test-locked")).toBeVisible();
  await expect(page.getByTestId("test-question")).toHaveCount(0);
  await expect(page.getByTestId("test-score")).toHaveCount(0);

  const tp = await teacher(browser, c, `/classes/${c.courseId}/tests/${c.quizId}/live`);
  await tp.getByTestId("waiting-to-get-in").getByRole("button", { name: "Let Nia Student back in" }).click();
  await page.getByTestId("continue-test").click();
  await expect(main(page).getByTestId("save-status")).toContainText("3 of 4 answered");
  await main(page).getByRole("button", { name: "Submit", exact: true }).click();
  await main(page).getByRole("button", { name: "Submit now" }).click();
  const soFar = main(page).getByTestId("test-done").getByTestId("score-so-far");
  await expect(soFar.getByRole("heading")).toHaveText("Attempt 2 so far");
  await expect(soFar.getByTestId("so-far-points")).toHaveText("3 of 3 points");

  await page.goto(`/tests/${c.periodQuizId}`);
  await expect(page.getByTestId("test-score-title")).toHaveText("Your score now, from attempt 1");
  await expect(page.getByTestId("test-score")).toHaveText("8 / 10 points · 80%");
  await expect(page.getByTestId("score-so-far").getByTestId("so-far-points")).toHaveText("3 of 3 points");
  await look(page, "attempts");
  await tp.context().close();
});
