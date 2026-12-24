import { expect, test, type Page } from "@playwright/test";
import { seedAfterScore, type AfterScore } from "./after-score-seed";
import { closeTour, settled } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// Help (docs/help-design.md): anyone says what's broken, confusing or an
// idea from any page; a student in a quiz tells their teacher about a
// question; the teacher sees it in Needs attention; an admin answers in
// Problems and ideas, and News tells the sender.
test.describe.configure({ mode: "serial" });

let c: AfterScore;
/** A quiz of three questions that's open now. */
let open = "";
/** What the teacher's list calls the question reported in test 3. */
let reported = "";
// One list holds everyone's, so each run writes its own words.
const run = Math.random().toString(36).slice(2, 6);
const COVERS = `The calculator covers the question ${run}`;
const IN_THE_WAY = `The calculator is in the way ${run}`;

async function withDb<T>(work: (s: { as: (who: string, sql: string, params?: unknown[]) => Promise<never[]>; owner: (sql: string, params?: unknown[]) => Promise<never[]> }) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-help");
  try {
    return await work(s);
  } finally {
    await s.close();
  }
}

test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedAfterScore(`h84-${browserName}`, { practice_missed: true });
  open = await withDb(async (s) => {
    const [{ id: t }] = (await s.owner("select id from auth.users where email = $1", [c.teacherEmail])) as { id: string }[];
    const ids = ((await s.owner("select q.id from public.questions q where q.teacher_id = $1 and q.prompt like 'Moles practice%' order by q.prompt limit 3", [t])) as { id: string }[]).map((q) => q.id);
    const [{ id: quiz }] = (await s.as(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId])) as { id: string }[];
    await s.as(t, "select public.set_test_items($1, $2::jsonb)", [quiz, JSON.stringify(ids.map((id) => ({ kind: "question", question_id: id, points: 2 })))]);
    await s.as(t, "select public.publish_test($1)", [quiz]);
    const [{ id }] = (await s.as(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [quiz, c.periodId])) as { id: string }[];
    return id;
  });
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/help-${name}.png` });
const helpButton = (page: Page) => page.getByRole("button", { name: "Help", exact: true }).filter({ visible: true });
const panel = (page: Page) => page.getByTestId("help-panel").filter({ visible: true });
const toast = (page: Page) => page.getByTestId("toast");
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), page.url()).toBeLessThanOrEqual(0);

async function send(page: Page, kind: RegExp, words: string) {
  await helpButton(page).click();
  await panel(page).getByRole("button", { name: kind }).click();
  await panel(page).getByRole("textbox").fill(words);
  await panel(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel(page).getByText("Sent. Thank you!")).toBeVisible();
}

test("1. a student says something is broken, with a picture that has a part covered", async ({ page }) => {
  await signIn(page, c.student.email);
  await helpButton(page).click();
  await expect(panel(page)).toContainText("Ask your teacher.");
  await expect(panel(page).getByRole("button", { name: "What you’ve sent (0)" })).toBeVisible();
  await shot(page, "start");
  // Escape closes it, and the button has the keyboard again.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(helpButton(page)).toBeFocused();

  await helpButton(page).click();
  await panel(page).getByRole("button", { name: /^Something’s broken/ }).click();
  const sendIt = panel(page).getByRole("button", { name: "Send", exact: true });
  await expect(sendIt).toBeDisabled();
  await panel(page).getByRole("textbox").fill(COVERS);
  await expect(panel(page)).toContainText("Your name, this page (");
  // Closing keeps what's written.
  await panel(page).getByRole("button", { name: "Close Help" }).click();
  await helpButton(page).click();
  await expect(panel(page).getByRole("textbox")).toHaveValue(COVERS);

  await panel(page).getByRole("checkbox", { name: "Add a picture of this page" }).check();
  await expect(panel(page).getByRole("img", { name: "The picture that will be sent" })).toBeVisible({ timeout: 30_000 });
  // The page itself, without Help over it.
  await shot(page, "picture");
  await panel(page).getByRole("button", { name: "Cover part of it" }).click();
  const cover = page.getByTestId("cover-picture");
  await cover.getByRole("button", { name: "Add a box" }).click();
  await shot(page, "cover");
  await cover.getByRole("button", { name: "Use this picture" }).click();
  await expect(panel(page).getByTestId("help-picture").locator("span")).toHaveCount(1);
  await sendIt.click();
  await expect(panel(page).getByText("Sent. Thank you!")).toBeVisible({ timeout: 20_000 });
  await panel(page).getByRole("button", { name: "See what you’ve sent" }).click();
  await expect(page.getByTestId("help-mine").filter({ visible: true })).toContainText(COVERS);
  await expect(page.getByTestId("help-mine").filter({ visible: true })).toContainText("New");
  // A press anywhere else closes it.
  await page.getByRole("heading", { level: 1 }).first().click();
  await expect(panel(page)).toHaveCount(0);
});

test("2. on a phone, held either way: the ? beside the bell, and Help in the menu", async ({ page }) => {
  await signIn(page, c.student.email);
  for (const [width, height] of [[375, 740], [812, 375]]) {
    await page.setViewportSize({ width, height });
    await settled(page);
    // Held sideways the bar is gone, and Help is in the menu.
    if (width > height) await page.getByRole("button", { name: "Menu", exact: true }).click();
    await helpButton(page).click();
    await expect(panel(page)).toBeInViewport({ ratio: 0.99 });
    await panel(page).getByRole("button", { name: /^I have an idea/ }).click();
    // An idea has no picture.
    await expect(panel(page).getByRole("checkbox")).toHaveCount(0);
    await panel(page).getByRole("textbox").fill("Bigger buttons");
    await shot(page, `phone-${width}`);
    await fits(page);
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(panel(page)).toHaveCount(0);
  }
});

test("3. in a quiz: a question goes to the teacher, STEMwise not working to the list, and neither counts as leaving", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/tests/${open}`);
  await page.getByTestId("start-test").click();
  await expect(page.getByTestId("test-question").first()).toBeVisible();
  // Each student's questions come in their own order; the teacher is told the number on the quiz itself.
  reported = `Moles quiz, question ${/Moles practice (\d)/.exec(await page.getByTestId("test-question").nth(1).innerText())![1]}`;
  const button = page.getByTestId("question-help-button");
  await button.click();
  const help = page.getByTestId("question-help");
  await expect(help.getByRole("radio", { name: /^Question 1/ })).toBeChecked();
  await expect(help).toContainText("Goes to Ms. Rivera");
  await expect(help).toContainText("Using Help doesn’t count as leaving the quiz.");
  await help.getByLabel("Another question").selectOption({ label: "2" });
  await help.getByLabel("What’s wrong?").fill("Two of the choices look the same");
  await shot(page, "quiz");
  await help.getByRole("button", { name: "Send", exact: true }).click();
  await expect(help).toContainText("Ms. Rivera will see it. Pick your best answer and keep going.");
  await help.getByRole("button", { name: "Back to the quiz" }).click();
  await expect(help).toHaveCount(0);
  await expect(button).toBeFocused();

  await button.click();
  await help.getByRole("radio", { name: /^STEMwise isn’t working/ }).check();
  await help.getByLabel("What’s wrong?").fill("The page froze for a minute");
  await help.getByRole("button", { name: "Send", exact: true }).click();
  await expect(help).toContainText("Keep going with your quiz.");
  await help.getByRole("button", { name: "Back to the quiz" }).click();
  await expect(page.getByTestId("left-notice")).toHaveCount(0);
  await expect(page.getByTestId("test-away")).toHaveCount(0);
  const [{ n }] = await withDb(
    async (s) =>
      (await s.owner("select count(*)::int as n from public.assessment_events where assignment_id = $1 and kind in ('left', 'returned', 'page_modified')", [open])) as { n: number }[],
  );
  expect(n).toBe(0);
});

test("4. the teacher sees the question in Needs attention, dismisses it, takes that back, and opens it", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  const row = page.getByTestId("reported-question").filter({ visible: true });
  await expect(row).toContainText(reported);
  await expect(row).toContainText("Kim Park, Period 2 · ");
  await expect(row).toContainText("“Two of the choices look the same”");
  await row.scrollIntoViewIfNeeded();
  await shot(page, "teacher");
  await row.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(row).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(row).toHaveCount(0);

  await page.goto("/needs-attention");
  const gone = page.getByTestId("dismissed-question");
  await expect(gone).toContainText(reported);
  await gone.getByRole("button", { name: /^Put .* back$/ }).click();
  await expect(page.getByTestId("reported-questions")).toContainText(reported);
  await fits(page);
  await page.getByTestId("reported-questions").getByRole("link", { name: "Open the question" }).click();
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]+\/edit/);
  // The list of problems and ideas is for admins.
  await page.goto("/admin/problems-and-ideas");
  await expect(page).toHaveURL(/\/$/);
});

test("5. an admin reads it, answers, and puts two that say the same together", async ({ page }) => {
  // Someone else's, about the same thing.
  await signIn(page, c.teacherEmail);
  await send(page, /^Something’s confusing/, IN_THE_WAY);
  await signIn(page, c.admin.email);
  await page.goto("/admin");
  await expect(page.getByRole("main")).toContainText(/\d+ new/);
  await page.getByRole("link", { name: "Open the list" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Problems and ideas" })).toBeVisible();
  const list = page.getByTestId("help-list");
  const detail = page.getByTestId("help-detail");
  const line = (words: string) => list.getByRole("button").filter({ hasText: words });
  await line(COVERS).click();
  await expect(detail).toContainText("Kim Park, student");
  await expect(detail).toContainText(/on /);
  await shot(page, "admin");
  await detail.getByRole("button", { name: "Open it" }).click();
  await expect(page.getByTestId("help-picture-open").getByRole("img")).toHaveJSProperty("complete", true);
  expect(await page.getByTestId("help-picture-open").getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(300);
  await shot(page, "admin-picture");
  await page.keyboard.press("Escape");

  // The teacher's joins it, and comes apart again with Undo.
  await line(IN_THE_WAY).click();
  const same = detail.getByLabel("Same as another one?");
  const wanted = await same.locator("option").filter({ hasText: COVERS }).first().getAttribute("value");
  await same.selectOption(wanted!);
  await detail.getByRole("button", { name: "Put together" }).click();
  await expect(line(COVERS)).toContainText("2 people");
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(line(IN_THE_WAY)).toHaveCount(1);
  await line(IN_THE_WAY).click();
  await detail.getByLabel("Same as another one?").selectOption(wanted!);
  await detail.getByRole("button", { name: "Put together" }).click();
  await expect(line(IN_THE_WAY)).toHaveCount(0);

  await line(COVERS).click();
  await expect(detail).toContainText("1 other person said the same");
  // Won't do needs a reason.
  await detail.getByRole("button", { name: "Won’t do", exact: true }).click();
  await expect(detail.getByRole("button", { name: /^Mark as Won’t do/ })).toBeDisabled();
  await expect(detail).toContainText("Say why, so they know you read it.");
  await detail.getByRole("button", { name: "Fixed", exact: true }).click();
  await detail.getByLabel(/^Message to Kim/).fill("You can move it now");
  await detail.getByRole("button", { name: "Mark as Fixed and tell Kim and 1 other" }).click();
  await expect(toast(page)).toContainText("Marked as Fixed. Kim and 1 other are told.");
  await expect(line(COVERS)).toHaveCount(0);
  await page.getByRole("tab", { name: /^Fixed/ }).click();
  await expect(line(COVERS)).toHaveCount(1);

  // On a phone: the list, then the one you open, then back.
  await page.setViewportSize({ width: 375, height: 740 });
  await expect(detail).toBeHidden();
  await shot(page, "admin-phone-list");
  await line(COVERS).click();
  await expect(detail).toBeVisible();
  await expect(list).toBeHidden();
  await fits(page);
  await shot(page, "admin-phone");
  await page.getByRole("button", { name: "← Problems and ideas" }).click();
  await expect(list).toBeVisible();
});

test("6. News tells both senders, and opens what they've sent", async ({ page }) => {
  for (const [email, words] of [
    [c.student.email, COVERS],
    [c.teacherEmail, IN_THE_WAY],
  ]) {
    await signIn(page, email);
    await page.locator("aside").getByRole("button", { name: /^News/ }).click();
    await page.getByTestId("news-list").filter({ visible: true }).getByRole("button", { name: new RegExp(`Fixed: “${words}”`) }).click();
    const mine = page.getByTestId("help-mine").filter({ visible: true });
    await expect(mine).toContainText("You can move it now");
    await expect(mine.locator("li").filter({ hasText: words })).toContainText("Fixed");
  }
  await shot(page, "mine");
});

test("7. an observer has Help too, and is told where to look", async ({ page }) => {
  await signIn(page, c.parent.email);
  await helpButton(page).click();
  await expect(panel(page).getByRole("button", { name: "Show the tips again" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await send(page, /^I have an idea/, "Show me the week ahead");
  await expect(panel(page)).toContainText("Look here again to see what happens with it.");
});

test("8. in practice, and in Practice what you missed: a question goes to the teacher", async ({ page }) => {
  await signIn(page, c.student.email);
  const ask = async (words: string) => {
    await page.getByTestId("question-help-button").click();
    const help = page.getByTestId("question-help");
    await expect(help.getByRole("radio", { name: /^This question/ })).toBeChecked();
    await help.getByLabel("What’s wrong?").fill(words);
    await help.getByRole("button", { name: "Send", exact: true }).click();
    await expect(help).toContainText("Ms. Rivera will see it. Keep going with your practice.");
    await help.getByRole("button", { name: "Back to the practice" }).click();
    await expect(page.getByTestId("question-help-button")).toBeFocused();
  };
  await page.getByRole("main").getByRole("link", { name: "Moles practice" }).first().click();
  await page.getByRole("main").getByRole("button", { name: /^(Resume|Continue|Start)/ }).first().click();
  await expect(page.getByTestId("quest-start")).toBeVisible();
  await closeTour(page);
  // Nothing is asked yet, so there's only one thing it could be about.
  await page.getByTestId("question-help-button").click();
  await expect(page.getByTestId("question-help")).toContainText("Is STEMwise not working?");
  await page.keyboard.press("Escape");
  await page.getByTestId("quest-start").locator('[data-tour="enter-fullscreen"]').click();
  await expect(page.getByTestId("prompt")).toBeVisible();
  await ask("The picture is blurry");
  await shot(page, "practice");
  await page.goto(`/tests/${c.assignmentId}/practice`);
  await closeTour(page);
  await ask("None of these is right");
  await shot(page, "missed");

  await signIn(page, c.teacherEmail);
  await page.goto("/needs-attention");
  const all = page.getByTestId("reported-questions");
  await expect(all).toContainText("A question in Moles practice");
  await expect(all).toContainText("“The picture is blurry”");
  await expect(all).toContainText("“None of these is right”");
  await shot(page, "needs-attention");
});
