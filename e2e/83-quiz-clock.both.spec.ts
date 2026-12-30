import { expect, test, type Page } from "@playwright/test";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";
import { withTriggersOff } from "./triggers-off.mjs";

// A quiz's time left comes from the server (docs/assessments-design.md):
// setting the computer's clock doesn't move it, the page asks again when the
// computer wakes, and nothing is handed in for time until the server says so.
// "Molarity quiz", 2 questions, a class of its own for each test.

test.setTimeout(100_000);

type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; query: (sql: string, params?: unknown[]) => Promise<unknown> };
async function db<T>(work: (s: Db) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-83-quiz-clock");
  try {
    return (await work(s)) as T;
  } finally {
    await s.close();
  }
}
/** Their time ends in `seconds` (the app only moves a deadline later, so its check is off for this). */
const endsIn = (c: NumberClass, seconds: number) =>
  db((s) =>
    withTriggersOff(s, ["assessment_attempts"], () =>
      s.query("update public.assessment_attempts set started_at = now() - interval '1 hour', deadline_at = now() + make_interval(secs => $2) where assignment_id = $1", [c.periodQuizId, seconds]),
    ),
  );
const statusOf = async (c: NumberClass) => (await db((s) => s.owner("select status from public.assessment_attempts where assignment_id = $1", [c.periodQuizId])))[0].status;

const main = (page: Page) => page.getByRole("main");
const timer = (page: Page) => main(page).getByTestId("test-timer");
const saved = (page: Page) => main(page).getByTestId("save-status");
const choice = (page: Page, text: string) =>
  main(page).getByTestId("test-question").filter({ hasText: "Which unit is molarity measured in?" }).locator("label", { hasText: text }).getByRole("radio");
async function secondsLeft(page: Page) {
  const parts = (await timer(page).innerText()).trim().split(":").map(Number);
  return parts.reduce((n, p) => n * 60 + p, 0);
}
/** A clock says `ms` more than before: "computer" is the one people can set, "steady" the one the page counts with. */
const moves = (page: Page, clock: "computer" | "steady", ms: number) =>
  page.evaluate(
    ([which, d]) => {
      const of = which === "computer" ? Date : performance;
      const now = of.now.bind(of);
      of.now = () => now() + Number(d);
    },
    [clock, ms],
  );
const MINUTE = 60_000;

/** On the paper, with `minutes` left. */
async function start(page: Page, label: string, minutes: number) {
  const c = await seedNumberClass(`clock97-${label}-${page.context().browser()!.browserType().name()}`, { quiz: true });
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.studentEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`/tests/${c.periodQuizId}`);
  await main(page).getByTestId("start-test").click();
  await choice(page, "L/mol").check();
  await expect(saved(page)).toHaveText("Saved · 1 of 2 answered");
  await endsIn(c, minutes * 60);
  await page.reload();
  await main(page).getByTestId("enter-fullscreen").click();
  await expect(choice(page, "L/mol")).toBeChecked();
  return c;
}

for (const [way, ms] of [["forward", 120 * MINUTE], ["back", -120 * MINUTE]] as const) {
  test(`1. the computer's clock set 2 hours ${way}: the same time left, and the quiz goes on`, async ({ page }) => {
    const c = await start(page, way, 25);
    const before = await secondsLeft(page);
    expect(before).toBeGreaterThan(23 * 60);
    await moves(page, "computer", ms);
    // Past a sign of life too (every 20 seconds).
    for (const wait of [1_500, 21_000]) {
      await page.waitForTimeout(wait);
      const now = await secondsLeft(page);
      expect(now).toBeLessThan(before);
      expect(now).toBeGreaterThan(before - 60);
    }
    await choice(page, "mol/L").check();
    await expect(saved(page)).toHaveText("Saved · 1 of 2 answered");
    await expect(main(page).getByTestId("test-done")).toHaveCount(0);
    expect(await statusOf(c)).toBe("in_progress");
  });
}

test("2. the computer sleeps for 40 minutes: the right time left as soon as it wakes and is online", async ({ page }) => {
  await start(page, "sleep", 10);
  let online = false;
  await page.route("**/api/test-sitting", (route) => (online ? route.continue() : route.abort()));
  // The clock the page counts with stood still, so it's 40 minutes behind.
  await moves(page, "steady", -40 * MINUTE);
  await expect.poll(() => secondsLeft(page)).toBeGreaterThan(48 * 60);
  // Woken without a connection: it goes on asking.
  await page.waitForTimeout(3_000);
  online = true;
  await expect.poll(() => secondsLeft(page), { timeout: 6_000 }).toBeLessThanOrEqual(10 * 60);
  expect(await secondsLeft(page)).toBeGreaterThan(8 * 60);
  await expect(choice(page, "L/mol")).toBeEnabled();
});

test("3. asleep past the end: handed in for time once it wakes, with the saved answer", async ({ page }) => {
  const c = await start(page, "over", 0.25);
  await moves(page, "steady", -40 * MINUTE);
  await expect(main(page).getByTestId("test-done")).toContainText("Time's up: your answers were submitted", { timeout: 40_000 });
  expect(await statusOf(c)).toMatch(/^submitted/);
});

test("4. the page thinks time is up and the server doesn't: nothing is handed in, and they go on", async ({ page }) => {
  const c = await start(page, "early", 20);
  let reached = false;
  const asked: string[] = [];
  await page.route("**/api/test-sitting", (route) => {
    asked.push(String(route.request().postDataJSON().do));
    return reached ? route.continue() : route.abort();
  });
  await moves(page, "steady", 30 * MINUTE);
  await expect(timer(page)).toHaveText("0:00");
  await expect(choice(page, "mol/L")).toBeDisabled();
  await page.waitForTimeout(5_000);
  await expect(main(page).getByTestId("test-done")).toHaveCount(0);
  reached = true;
  await expect.poll(() => secondsLeft(page), { timeout: 10_000 }).toBeGreaterThan(18 * 60);
  await choice(page, "mol/L").check();
  await expect(saved(page)).toHaveText("Saved · 1 of 2 answered");
  expect(asked).not.toContain("submit");
  expect(await statusOf(c)).toBe("in_progress");
});

/** Every reply comes this much later than the server gave it. */
const slowReplies = (page: Page, ms: number) =>
  page.route("**/api/test-sitting", async (route) => {
    const reply = await route.fetch();
    const body = await reply.body();
    await new Promise((r) => setTimeout(r, ms));
    // The page may have stopped waiting for it.
    await route.fulfill({ response: reply, body }).catch(() => {});
  });

for (const seconds of [9, 25]) {
  test(`5. time runs out with replies that take ${seconds} seconds: handed in, and on to the result`, async ({ page }) => {
    test.setTimeout(200_000);
    const c = await start(page, `slow${seconds}`, 0.4);
    await slowReplies(page, seconds * 1000);
    await choice(page, "mol/L").check();
    await expect(timer(page)).toHaveText("0:00", { timeout: 30_000 });
    const done = main(page).getByTestId("test-done");
    await expect(done).toContainText("Time's up: your answers were submitted", { timeout: 120_000 });
    await expect(done.getByTestId("test-score")).toHaveText("1 / 3 points · 33.3%");
    // The last answer was saved in time, and nothing says otherwise, however late its reply was.
    await expect(page.getByTestId("late-checking")).toHaveCount(0, { timeout: 40_000 });
    await expect(page.getByTestId("late-answers")).toHaveCount(0);
    expect(await statusOf(c)).toMatch(/^submitted/);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}

test("6. their own Submit with a reply that takes 25 seconds: told it's slow, then on to the result", async ({ page }) => {
  await start(page, "own", 20);
  await slowReplies(page, 25_000);
  await main(page).getByRole("button", { name: "Submit", exact: true }).click();
  await main(page).getByRole("button", { name: "Submit now" }).click();
  await expect(main(page).getByText("Couldn't reach STEMwise.")).toBeVisible({ timeout: 24_000 });
  await expect(main(page).getByTestId("test-done")).toContainText("Your answers were submitted", { timeout: 40_000 });
  await expect(main(page).getByTestId("test-score")).toHaveText("0 / 3 points · 0%");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

/** Something the teacher does to the student's attempt. */
const teacherDoes = (c: NumberClass, what: "pause_student" | "let_students_back_in" | "add_student_time") =>
  db(async (s) => {
    const [{ t }] = await s.owner("select id as t from auth.users where email = $1", [c.teacherEmail]);
    const [{ a }] = await s.owner("select id as a from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]);
    const as = (s as unknown as { as: (user: unknown, sql: string, params: unknown[]) => Promise<unknown> }).as.bind(s);
    if (what === "pause_student") await as(t, "select public.pause_student($1)", [a]);
    else if (what === "add_student_time") await as(t, "select public.add_student_time($1, 5)", [a]);
    else await as(t, "select public.let_students_back_in($1::uuid[])", [[a]]);
  });
/** Time checks reach the server, and their replies wait until `release`. */
async function heldChecks(page: Page) {
  const held: (() => Promise<void>)[] = [];
  await page.route("**/api/test-sitting", async (route) => {
    if (route.request().postDataJSON().do !== "beat") return route.continue();
    const reply = await route.fetch();
    const body = await reply.body();
    held.push(() => route.fulfill({ response: reply, body }).catch(() => {}));
  });
  return {
    count: () => held.length,
    release: async (how: number) => {
      for (const go of held.splice(0, how)) await go();
      await page.waitForTimeout(1_000);
    },
  };
}

test("7. the teacher pauses: a time check from before it, answered late, doesn't show the questions again", async ({ page }) => {
  const c = await start(page, "pause", 20);
  const checks = await heldChecks(page);
  await expect.poll(checks.count, { timeout: 30_000 }).toBe(1);
  // Not so close that the two could have crossed in the server.
  await page.waitForTimeout(3_500);
  await teacherDoes(c, "pause_student");
  await expect(page.getByTestId("test-paused")).toBeVisible();
  await checks.release(1);
  await expect(page.getByTestId("test-paused")).toBeVisible();
  // The next one, from after it, says paused too.
  await expect.poll(checks.count, { timeout: 30_000 }).toBe(1);
  await checks.release(1);
  await expect(page.getByTestId("test-paused")).toBeVisible();
});

test("8. let back in: a time check from before it, answered late, doesn't lock them out again", async ({ page }) => {
  const c = await start(page, "letin", 20);
  const hide = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
      document.hasFocus = () => !h;
      window.dispatchEvent(new Event(h ? "blur" : "focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await hide(true);
  await hide(false);
  await expect(page.getByTestId("test-locked")).toBeVisible();
  const waiting = () => db(async (s) => (await s.owner("select back_at is not null as w from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]))[0].w);
  await expect.poll(waiting, { timeout: 15_000 }).toBe(true);
  const checks = await heldChecks(page);
  await expect.poll(checks.count, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(3_500);
  const before = checks.count();
  await teacherDoes(c, "let_students_back_in");
  await expect(page.getByTestId("test-let-in")).toBeVisible();
  await checks.release(before);
  await expect(page.getByTestId("test-let-in")).toBeVisible();
  await expect(page.getByTestId("test-locked")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.getByTestId("continue-test").click();
  await expect(choice(page, "L/mol")).toBeChecked();
});

test("9. time checks answered 18 seconds late: the time left stays right", async ({ page }) => {
  test.setTimeout(150_000);
  const c = await start(page, "late", 10);
  let answered = 0;
  await page.route("**/api/test-sitting", async (route) => {
    const reply = await route.fetch();
    const body = await reply.body();
    await new Promise((r) => setTimeout(r, 18_000));
    await route.fulfill({ response: reply, body }).then(() => (answered += 1), () => {});
  });
  await expect.poll(() => answered, { timeout: 60_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1_000);
  const really = await db(async (s) => Number((await s.owner("select extract(epoch from deadline_at - now())::float8 as t from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]))[0].t));
  expect(Math.abs((await secondsLeft(page)) - really)).toBeLessThan(3);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

for (const heard of ["by the live message", "only when it asks"]) {
  test(`10. time is added while the last answer is still being saved, heard ${heard}: nothing is handed in, and it saves`, async ({ page }) => {
    test.setTimeout(150_000);
    if (heard === "only when it asks") await page.routeWebSocket(/realtime/, () => {});
    const c = await start(page, heard === "only when it asks" ? "addasks" : "addlive", 0.4);
    let online = false;
    const asked: string[] = [];
    await page.route("**/api/test-sitting", (route) => {
      const what = String(route.request().postDataJSON().do);
      asked.push(what);
      return what === "choice" && !online ? route.abort() : route.continue();
    });
    await choice(page, "mol/L").check();
    await expect(timer(page)).toHaveText("0:00", { timeout: 40_000 });
    // The server has said so too, and it waits for the answer before handing in.
    await expect(main(page).getByRole("button", { name: "Submitting…" }).first()).toBeVisible();
    await page.waitForTimeout(4_000);
    await teacherDoes(c, "add_student_time");
    await expect.poll(() => secondsLeft(page), { timeout: 25_000 }).toBeGreaterThan(4 * 60);
    await expect(choice(page, "g/mL")).toBeEnabled();
    // Past the 20 seconds it would have waited.
    await page.waitForTimeout(22_000);
    expect(asked).not.toContain("submit");
    expect(await statusOf(c)).toBe("in_progress");
    online = true;
    await expect(saved(page)).toHaveText("Saved · 1 of 2 answered", { timeout: 15_000 });
    await page.reload();
    await main(page).getByTestId("enter-fullscreen").click();
    await expect(choice(page, "mol/L")).toBeChecked();
  });
}

for (const [got, says] of [["saved, but its reply was lost", false], ["never saved: an earlier answer was", true]] as const) {
  test(`11. the last answer was ${got}: the last page ${says ? "warns" : "doesn't warn"}`, async ({ page }) => {
    test.setTimeout(150_000);
    await start(page, says ? "unsaved" : "lostreply", 0.3);
    let choices = 0;
    let answer: ((r: unknown) => void) | null = null;
    const asked = new Promise((resolve) => (answer = resolve));
    await page.route("**/api/test-sitting", async (route) => {
      const what = String(route.request().postDataJSON().do);
      if (what === "kept") answer?.(null);
      if (what !== "choice") return route.continue();
      choices += 1;
      if (!says && choices === 1) await route.fetch();
      return route.abort();
    });
    // An answer was saved before (L/mol): only this one counts.
    await choice(page, "mol/L").check();
    const done = main(page).getByTestId("test-done");
    await expect(done).toContainText("Time's up: your answers were submitted", { timeout: 90_000 });
    await expect(done.getByTestId("test-score")).toHaveText(says ? "0 / 3 points · 0%" : "1 / 3 points · 33.3%");
    await asked;
    await expect(page.getByTestId("late-checking")).toHaveCount(0);
    if (says) await expect(page.getByTestId("late-answers")).toContainText(/Your last answer to question \d may not have saved/);
    else await expect(page.getByTestId("late-answers")).toHaveCount(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}
