import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { seedAfterScore } from "./after-score-seed";
import { seedFamily } from "./family-seed";
import { makeLogin } from "./grader-seed";
import { closeTour, renewalDue, settled } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass } from "./number-seed";
import { seed } from "./seed-data";

// A page checks who is signed in before it starts a quiz, lesson, practice or
// lab (lib/whose-page.ts). Before it saves: 85-shared-browser. Local database only.

type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; as: (uid: string, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]> };
async function db<T>(run: (s: Db) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-start-${Math.random().toString(36).slice(2, 8)}`);
  try {
    return await run(s as unknown as Db);
  } finally {
    await s.close();
  }
}

type Who = { id: string; email: string };
const LESSON = "lesson-mole-ratios";
/** Every lab a student can be given that works its own way (the other dissections are the same page as the abs). */
const LABS = ["titration", "unlabeled-jar", "dissection-abs"] as const;
let w: { kim: Who; leo: Who; quiz: string; practice: string; given: Record<string, string> };

/** Leo, in the same period as Kim. */
const joins = async (s: Db, period: string): Promise<Who> => {
  const leo = (await makeLogin(s as never, `leo.start-${Math.random().toString(36).slice(2, 8)}@stemwise.test`)) as Who;
  const [{ code }] = await s.owner("select code from public.class_join_codes where class_id = $1", [period]);
  await s.as(leo.id, "select public.join_class($1)", [code]);
  return leo;
};
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  const c = await seedNumberClass(`start-${browserName}`, { quiz: true });
  w = await db(async (s) => {
    const idOf = async (email: string) => String((await s.owner("select id from auth.users where email = $1", [email]))[0].id);
    const teacher = await idOf(c.teacherEmail);
    const given: Record<string, string> = {};
    for (const lab of [LESSON, ...LABS]) {
      const [{ id: activity }] = await s.as(teacher, "select public.add_lab_activity($1, null, $2) as id", [c.courseId, lab]);
      const [{ id }] = await s.as(teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '3 days', true) as id", [activity, c.periodId]);
      given[lab] = String(id);
    }
    return { kim: { id: await idOf(c.studentEmail), email: c.studentEmail }, leo: await joins(s, c.periodId!), quiz: c.periodQuizId!, practice: c.assignmentId, given };
  });
});

const count = (table: string, who: Who, assignment: string) =>
  db(async (s) => Number((await s.owner(`select count(*)::int as n from public.${table} where student_id = $1 and assignment_id = $2`, [who.id, assignment]))[0].n));

async function signIn(page: Page, who: { email: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
/** A second tab. */
async function besides(context: BrowserContext, who: Who): Promise<Page> {
  const tab = await context.newPage();
  await signIn(tab, who);
  return tab;
}
const notMine = (page: Page) => page.getByTestId("someone-else");
const tryAgain = (page: Page) => notMine(page).getByRole("button", { name: "Try again" });
const openMine = (page: Page, what: string) => notMine(page).getByRole("button", { name: `Open my own ${what}` });
test.setTimeout(120_000);

test("a quiz: Start checks who is signed in", async ({ page, context }) => {
  await signIn(page, w.kim);
  await page.goto(`/tests/${w.quiz}`);
  await settled(page);
  const start = page.getByTestId("start-test");
  const other = await besides(context, w.leo);
  await page.bringToFront();
  await start.click();
  await expect(notMine(page)).toContainText("Someone else is signed in now, so this quiz didn’t start.");
  await expect(notMine(page)).toContainText("then press Start.");
  expect(await count("assessment_attempts", w.leo, w.quiz)).toBe(0);
  await signIn(other, w.kim);
  await page.bringToFront();
  await start.click();
  await expect(page.getByTestId("test-question").first()).toBeVisible();
  await expect(notMine(page)).toHaveCount(0);
  expect(await count("assessment_attempts", w.kim, w.quiz)).toBe(1);
  expect(await count("assessment_attempts", w.leo, w.quiz)).toBe(0);
});

test("a quiz: the message opens your own page, ready to start", async ({ page, context }) => {
  // A student who hasn't started yet: a started attempt opens by itself.
  const mia = await db(async (s) => {
    const [{ class_id }] = await s.owner("select class_id from public.assessment_assignments where id = $1", [w.quiz]);
    return joins(s, String(class_id));
  });
  await signIn(page, mia);
  await page.goto(`/tests/${w.quiz}`);
  await settled(page);
  await besides(context, w.leo);
  await page.bringToFront();
  await page.getByTestId("start-test").click();
  await openMine(page, "quiz").click();
  await expect(notMine(page)).toHaveCount(0);
  await settled(page);
  await page.getByTestId("start-test").click();
  await expect(page.getByTestId("test-question").first()).toBeVisible();
  expect(await count("assessment_attempts", w.leo, w.quiz)).toBe(1);
  expect(await count("assessment_attempts", mia, w.quiz)).toBe(0);
});

test("a lesson: Start checks who is signed in", async ({ page, context }) => {
  await signIn(page, w.kim);
  await page.goto(`/labs/${LESSON}?assignment=${w.given[LESSON]}`);
  await settled(page);
  const other = await besides(context, w.leo);
  await page.bringToFront();
  await page.getByTestId("lesson-start").click();
  await expect(notMine(page)).toContainText("Someone else is signed in now, so this lesson didn’t open.");
  expect(await count("lab_attempts", w.leo, w.given[LESSON])).toBe(0);
  // The page as the server has it.
  await openMine(page, "lesson").click();
  await expect(page.getByTestId("lesson-start")).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(w.kim.id));
  // Kim is back.
  await page.goBack();
  await signIn(other, w.kim);
  await page.bringToFront();
  await tryAgain(page).click();
  await expect(page.getByTestId("lesson-player").getByRole("button", { name: "Leave the lesson" })).toBeVisible();
  expect(await count("lab_attempts", w.kim, w.given[LESSON])).toBe(1);
  expect(await count("lab_attempts", w.leo, w.given[LESSON])).toBe(0);
});

test("a lesson: the check is made as it opens too", async ({ page, context }) => {
  await signIn(page, w.kim);
  await page.goto(`/labs/${LESSON}?assignment=${w.given[LESSON]}`);
  await settled(page);
  // The lesson's page arrives once the sign-in is over.
  let arrive = () => {};
  const signedIn = new Promise<void>((done) => (arrive = done));
  let asked = () => {};
  const fetched = new Promise<void>((done) => (asked = done));
  const run = new RegExp(`/labs/${LESSON}/lab\\?`);
  await page.route(run, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    asked();
    await signedIn;
    await route.fulfill({ response });
  });
  await page.getByTestId("lesson-start").or(page.getByTestId("lesson-resume")).click({ noWaitAfter: true });
  await fetched;
  const other = await besides(context, w.leo);
  arrive();
  await page.bringToFront();
  await expect(notMine(page)).toContainText("this lesson didn’t open");
  expect(await count("lab_attempts", w.leo, w.given[LESSON])).toBe(0);
  await signIn(other, w.kim);
  await page.bringToFront();
  await tryAgain(page).click();
  await expect(page.getByTestId("lesson-player").getByRole("button", { name: "Leave the lesson" })).toBeVisible();
  await expect(notMine(page)).toHaveCount(0);
  expect(await count("lab_attempts", w.leo, w.given[LESSON])).toBe(0);
});

test("practice: Start and Practice again check who is signed in", async ({ page, context }) => {
  // No full screen, as on an iPhone: End session is then always in reach.
  await page.addInitScript(() => Object.defineProperty(Document.prototype, "fullscreenEnabled", { configurable: true, get: () => false }));
  await signIn(page, w.kim);
  await page.goto(`/assignments/${w.practice}`);
  await settled(page);
  let other = await besides(context, w.leo);
  await page.bringToFront();
  const start = page.getByRole("button", { name: "Start practice" });
  await start.click();
  await expect(notMine(page)).toContainText("Someone else is signed in now, so practice didn’t start.");
  await expect(notMine(page)).toContainText("then press Start practice.");
  expect(await count("practice_attempts", w.leo, w.practice)).toBe(0);
  await signIn(other, w.kim);
  await page.bringToFront();
  await start.click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(page.getByTestId("prompt")).toBeVisible();
  await page.getByRole("button", { name: "End session" }).click();
  const again = page.getByRole("button", { name: "Practice again" });
  await expect(again).toBeVisible();
  await other.close();
  other = await besides(context, w.leo);
  await page.bringToFront();
  await again.click();
  await expect(notMine(page)).toContainText("practice didn’t start");
  expect(await count("practice_attempts", w.leo, w.practice)).toBe(0);
  await signIn(other, w.kim);
  await page.bringToFront();
  await again.click();
  await expect.poll(() => count("practice_attempts", w.kim, w.practice)).toBe(2);
  expect(await count("practice_attempts", w.leo, w.practice)).toBe(0);
});

/** Someone else in the class, with the same quiz and the same mistakes. */
const alsoMissed = (c: Awaited<ReturnType<typeof seedAfterScore>>) =>
  db(async (s) => {
    const who = await joins(s, c.periodId);
    await s.owner("update public.assessment_assignments set closes_at = now() + interval '1 day' where id = $1", [c.assignmentId]);
    const [{ r }] = (await s.as(who.id, "select public.start_assessment_attempt($1, null) as r", [c.assignmentId])) as { r: { attempt_id: string } }[];
    await s.as(who.id, "select public.submit_assessment_attempt($1)", [r.attempt_id]);
    await s.owner("update public.assessment_assignments set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 second' where id = $1", [c.assignmentId]);
    return who;
  });

test("“Practice what you missed” checks who is signed in", async ({ page, context, browserName }) => {
  const c = await seedAfterScore(`start-${browserName}`, { practice_missed: true });
  const leo = await alsoMissed(c);
  await signIn(page, c.student);
  await page.goto(`/tests/${c.assignmentId}/practice`);
  await expect(page.getByTestId("prompt")).toBeVisible();
  const other = await besides(context, leo);
  await page.bringToFront();
  // Back from the other tab, it asks for a new question by itself.
  const lookAway = (away: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    }, away);
  await lookAway(true);
  await lookAway(false);
  await expect(notMine(page)).toContainText("Someone else is signed in now, so there’s no new question.");
  expect(await count("missed_practice_cards", leo, c.assignmentId)).toBe(0);
  await signIn(other, c.student);
  await page.bringToFront();
  await tryAgain(page).click();
  await expect(page.getByTestId("prompt")).toBeVisible();
  await expect(notMine(page)).toHaveCount(0);
  expect(await count("missed_practice_cards", leo, c.assignmentId)).toBe(0);
});

for (const lab of LABS) {
  test(`a lab (${lab}): its page and its Start check who is signed in`, async ({ page, context }) => {
    const given = w.given[lab];
    await signIn(page, w.kim);
    // From the lab's page.
    await page.goto(`/labs/${lab}?assignment=${given}`);
    await settled(page);
    let other = await besides(context, w.leo);
    await page.bringToFront();
    await page.getByTestId("lab-enter").click();
    await expect(notMine(page)).toContainText("Someone else is signed in now, so this lab didn’t open.");
    // And from the lab itself, open and not started.
    await signIn(other, w.kim);
    await page.bringToFront();
    await tryAgain(page).click();
    const enter = page.getByTestId("enter-lab");
    await expect(enter).toBeVisible({ timeout: 45_000 });
    await other.close();
    other = await besides(context, w.leo);
    await page.bringToFront();
    await enter.click();
    await expect(notMine(page)).toContainText("Someone else is signed in now, so this lab didn’t start.");
    expect(await count("lab_attempts", w.leo, given)).toBe(0);
    await signIn(other, w.kim);
    await page.bringToFront();
    await tryAgain(page).click();
    await expect(notMine(page)).toHaveCount(0);
    await expect.poll(() => count("lab_attempts", w.kim, given)).toBe(1);
    expect(await count("lab_attempts", w.leo, given)).toBe(0);
  });
}

test("a lab: the message opens your own page of it", async ({ page, context }) => {
  const given = w.given.titration;
  await signIn(page, w.kim);
  await page.goto(`/labs/titration/lab?mode=guided&assignment=${given}&for=${w.kim.id}`);
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 45_000 });
  await besides(context, w.leo);
  await page.bringToFront();
  await page.getByTestId("enter-lab").click();
  await openMine(page, "lab").click();
  await expect(page).toHaveURL(new RegExp(`/labs/titration\\?assignment=${given}$`));
  // Leo hasn't started: his page says Enter, not Resume.
  await expect(page.getByTestId("lab-enter")).toBeVisible();
});

/** Someone new in the class. */
const newcomer = () =>
  db(async (s) => {
    const [{ class_id }] = await s.owner("select class_id from public.assessment_assignments where id = $1", [w.quiz]);
    return joins(s, String(class_id));
  });

test("a quiz and practice, once refused, are checked in the same way until you're back", async ({ page, context }) => {
  const [mia, noah] = [await newcomer(), await newcomer()];
  const works = [
    { path: `/tests/${w.quiz}`, start: page.getByTestId("start-test"), table: "assessment_attempts", given: w.quiz, open: page.getByTestId("test-question").first() },
    { path: `/assignments/${w.practice}`, start: page.getByRole("button", { name: "Start practice" }), table: "practice_attempts", given: w.practice, open: page.getByRole("button", { name: /^Start/ }) },
  ];
  for (const { path, start, table, given, open } of works) {
    await signIn(page, mia);
    await page.goto(path);
    await settled(page);
    const other = await besides(context, noah);
    await page.bringToFront();
    await renewalDue(context);
    for (let i = 0; i < 3; i++) {
      await start.click();
      await page.waitForTimeout(1_500);
      await expect(notMine(page)).toBeVisible();
      await expect(start).toBeEnabled();
    }
    expect(await count(table, noah, given)).toBe(0);
    await signIn(other, mia);
    await page.bringToFront();
    await start.click();
    await expect.poll(() => count(table, mia, given)).toBe(1);
    await expect(open).toBeVisible();
    await expect(notMine(page)).toHaveCount(0);
    expect(await count(table, noah, given)).toBe(0);
    await other.close();
  }
});

test("a lab opened from an old bookmark, once refused, is checked in the same way until you're back", async ({ page, context }) => {
  const [mia, noah] = [await newcomer(), await newcomer()];
  const given = w.given.titration;
  await signIn(page, mia);
  await page.goto(`/labs/titration/lab?mode=guided&assignment=${given}`);
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 45_000 });
  const other = await besides(context, noah);
  await page.bringToFront();
  await renewalDue(context);
  await page.getByTestId("enter-lab").click();
  for (let i = 0; i < 2; i++) {
    await expect(notMine(page)).toContainText("this lab didn’t start");
    await page.waitForTimeout(1_500);
    await tryAgain(page).click();
  }
  await page.waitForTimeout(1_500);
  await expect(notMine(page)).toBeVisible();
  expect(await count("lab_attempts", noah, given)).toBe(0);
  await signIn(other, mia);
  await page.bringToFront();
  await tryAgain(page).click();
  await expect.poll(() => count("lab_attempts", mia, given)).toBe(1);
  expect(await count("lab_attempts", noah, given)).toBe(0);
});

test("“Practice what you missed”: Check answer checks who is signed in", async ({ page, context, browserName }) => {
  const c = await seedAfterScore(`answer-${browserName}`, { practice_missed: true });
  const leo = await alsoMissed(c);
  await signIn(page, c.student);
  await page.goto(`/tests/${c.assignmentId}/practice`);
  const prompt = page.getByTestId("prompt");
  await expect(prompt).toBeVisible();
  const asked = await prompt.innerText();
  await page.getByTestId("question-card").locator("label.answer").first().click();
  const other = await besides(context, leo);
  await page.bringToFront();
  await renewalDue(context);
  await page.getByTestId("check-answer").click();
  for (let i = 0; i < 2; i++) {
    await expect(notMine(page)).toContainText("Someone else is signed in now, so your answer wasn’t checked.");
    await page.waitForTimeout(1_500);
    await expect(prompt).toHaveText(asked);
    await tryAgain(page).click();
  }
  await expect(notMine(page)).toBeVisible();
  expect(await count("missed_practice_cards", leo, c.assignmentId)).toBe(0);
  await signIn(other, c.student);
  await page.bringToFront();
  await tryAgain(page).click();
  await expect(page.getByTestId("next-missed")).toBeVisible();
  await expect(notMine(page)).toHaveCount(0);
  expect(await count("missed_practice_cards", leo, c.assignmentId)).toBe(0);
});

test("a page left and opened again by its link is the page of whoever is signed in by then", async ({ page, context }) => {
  const [mia, noah] = [await newcomer(), await newcomer()];
  const start = page.getByRole("button", { name: "Start practice" });
  // By links, with no load: Next keeps the page that was left, and shows it again.
  const open = async () => {
    await page.locator(`main a[href*="/assignments/${w.practice}"]`).first().click();
    await expect(start).toBeVisible();
    await settled(page);
  };
  const home = async () => {
    await page.getByRole("link", { name: "Home", exact: true }).first().click();
    await expect(start).toBeHidden();
  };
  await signIn(page, mia);
  await settled(page);
  await page.evaluate(() => Object.assign(window, { sameLoad: true }));
  await open();
  await home();
  await open();
  await besides(context, noah);
  await page.bringToFront();
  await renewalDue(context);
  await start.click();
  await expect(notMine(page)).toBeVisible();
  await home();
  await open();
  expect(await page.evaluate(() => "sameLoad" in window)).toBe(true);
  await expect(notMine(page)).toHaveCount(0);
  await start.click();
  await expect.poll(() => count("practice_attempts", noah, w.practice)).toBe(1);
  await expect(page).toHaveURL(/\/attempts\//);
  expect(await count("practice_attempts", mia, w.practice)).toBe(0);
});

test("a student's own link to a lab or a lesson says so to a teacher and to an observer", async ({ page }) => {
  const f = await seedFamily("student-link", true);
  const link = page.getByTestId("student-link");
  for (const [lab, what, there] of [["titration", "lab", "lab-preview"], [LESSON, "lesson", "lab-preview"]] as const) {
    const path = `/labs/${lab}/lab?mode=guided&assignment=${w.given[lab]}&for=${w.kim.id}`;
    await signIn(page, { email: f.teacherEmail });
    await page.goto(path);
    await expect(link).toContainText(`This link is a student’s own, so this ${what} opens only for them.`);
    await expect(notMine(page)).toHaveCount(0);
    await link.getByRole("button", { name: `Open the ${what}’s page` }).click();
    await expect(page).toHaveURL(new RegExp(`/labs/${lab}$`));
    await expect(page.getByTestId(there).first()).toBeVisible();
    await signIn(page, f.parent);
    await page.goto(path);
    await expect(link).toContainText(`this ${what} opens only for them`);
    await link.getByRole("button", { name: "Go to Home" }).click();
    await expect(page).toHaveURL(/3\d+\/(family.*)?$/);
  }
});
