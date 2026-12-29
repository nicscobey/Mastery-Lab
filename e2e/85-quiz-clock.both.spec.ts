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
  const s = await Session.open("e2e-85-quiz-clock");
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
  const c = await seedNumberClass(`clock85-${label}-${page.context().browser()!.browserType().name()}`, { quiz: true });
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
    // The last answer was saved in time, and nothing says otherwise.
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
