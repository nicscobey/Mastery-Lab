import { expect, test, type Page } from "@playwright/test";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";
import { withTriggersOff } from "./triggers-off.mjs";

// A sign-in that ends in the middle of a quiz (docs/review/live-site-fixes-9.md):
// the student is told, signs in on the same page, and no answer is lost; and
// "Submit now" stays reachable with a reference sheet open. Chromium: quizzes
// run full screen.

test.setTimeout(120_000);

async function owner(sql: string, params: unknown[]) {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-85-signed-out");
  try {
    return (await s.owner(sql, params)) as Record<string, unknown>[];
  } finally {
    await s.close();
  }
}

/** Their time ends in `seconds` (the app only moves a deadline later, so its check is off for this). */
async function endsIn(c: NumberClass, seconds: number) {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-85-ends-in");
  try {
    await withTriggersOff(s, ["assessment_attempts"], () =>
      s.query("update public.assessment_attempts set started_at = now() - interval '1 hour', deadline_at = now() + make_interval(secs => $2) where assignment_id = $1", [c.periodQuizId, seconds]),
    );
  } finally {
    await s.close();
  }
}

async function start(page: Page, label: string, prepare: (c: NumberClass) => Promise<unknown> = async () => {}) {
  const c = await seedNumberClass(`out85-${label}`, { quiz: true, graded: true });
  await prepare(c);
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.studentEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`/tests/${c.periodQuizId}`);
  await page.getByRole("main").getByTestId("start-test").click();
  await expect(question(page, "Which unit")).toBeVisible();
  return c;
}
const question = (page: Page, text: string) => page.getByRole("main").getByTestId("test-question").filter({ hasText: text });
const choice = (page: Page, text: string) => question(page, "Which unit").locator("label", { hasText: text }).getByRole("radio");
const status = (page: Page) => page.getByRole("main").getByTestId("save-status");
const box = (page: Page) => page.getByTestId("sign-in-again");

/** Their sign-in is gone, as the sign-in service has it, and the browser has just found out. */
async function endSignIn(page: Page, c: NumberClass) {
  await owner("delete from auth.sessions where user_id = (select id from auth.users where email = $1)", [c.studentEmail]);
  await page.context().clearCookies();
}
async function signInAgain(page: Page, password: string) {
  await box(page).getByLabel("Password").fill(password);
  await box(page).getByRole("button", { name: "Sign in" }).click();
}

test("1. signed out during a quiz: told so, signs in on the same page, and the waiting answers save", async ({ page }) => {
  const c = await start(page, "save");
  await choice(page, "L/mol").check();
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered");
  await endSignIn(page, c);
  await choice(page, "mol/L").check();
  await expect(box(page)).toBeVisible();
  await expect(box(page)).toContainText(`Signing in as ${c.studentEmail}`);
  await expect(box(page).getByLabel("Password")).toBeFocused();

  // Not now: the page says why nothing saves, and goes on taking answers.
  await box(page).getByRole("button", { name: "Not now" }).click();
  await expect(box(page)).toHaveCount(0);
  const notice = page.getByTestId("signed-out-notice");
  await expect(notice).toContainText("You’ve been signed out");
  await question(page, "Draw the particles").getByLabel("I did this one").check();
  // Past the 20-second check-in with the server: still the quiz, not the Sign in page.
  await page.waitForTimeout(23_000);
  await expect(page).toHaveURL(new RegExp(`/tests/${c.periodQuizId}`));
  await expect(page.getByTestId("save-failing")).toHaveCount(0);

  await notice.getByRole("button", { name: "Sign in" }).click();
  await signInAgain(page, "not-the-password");
  await expect(box(page).getByRole("alert")).toContainText("That password isn’t right.");
  await signInAgain(page, seed.password);
  await expect(box(page)).toHaveCount(0);
  await expect(status(page)).toHaveText("Saved · 2 of 4 answered", { timeout: 10_000 });
  await expect(notice).toHaveCount(0);
  await expect(choice(page, "mol/L")).toBeChecked();

  await page.reload();
  await page.getByRole("main").getByTestId("enter-fullscreen").click();
  await expect(status(page)).toHaveText("Saved · 2 of 4 answered");
  await expect(choice(page, "mol/L")).toBeChecked();
});

test("2. Submit when signed out opens the same box, and submits after it", async ({ page }) => {
  const c = await start(page, "submit");
  await choice(page, "L/mol").check();
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered");
  await endSignIn(page, c);
  const submit = async () => {
    await page.getByRole("main").getByRole("button", { name: "Submit", exact: true }).click();
    await page.getByRole("main").getByRole("button", { name: "Submit now" }).click();
  };
  await submit();
  await signInAgain(page, seed.password);
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByTestId("test-done")).toHaveCount(0);
  await submit();
  await expect(page.getByTestId("test-done")).toBeVisible();
});

test("3. the time runs out while signed out: the box is there, and signing in hands it in", async ({ page }) => {
  const c = await start(page, "time");
  await choice(page, "L/mol").check();
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered");
  await endsIn(c, 12);
  await page.reload();
  await expect(page.getByRole("main").getByTestId("enter-fullscreen")).toBeVisible();
  await endSignIn(page, c);
  await expect(box(page)).toBeVisible({ timeout: 30_000 });
  await signInAgain(page, seed.password);
  await expect(page.getByTestId("test-done")).toBeVisible({ timeout: 30_000 });
});

test("4. a sheet docked at the right doesn't cover Submit now", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await start(page, "sheet", (c) => owner("update public.assessment_assignments set reference_sheet_ids = '{periodic-table}' where id = $1", [c.periodQuizId]));
  const main = page.getByRole("main");
  await main.getByTestId("reference-button").click();
  await expect(main.getByTestId("reference-panel")).toBeVisible();
  for (const docked of [true, false]) {
    await expect(main.getByTestId("tools-dock")).toHaveCount(docked ? 1 : 0);
    await main.getByRole("button", { name: "Submit", exact: true }).click();
    const now = main.getByRole("button", { name: "Submit now" });
    // What's on top at the button's right end is the button.
    expect(await now.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [0.1, 0.5, 0.95].map((f) => el.contains(document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2)));
    })).toEqual([true, true, true]);
    await main.getByRole("button", { name: "Keep working" }).click();
    if (docked) await main.getByTestId("tools-mode").click();
  }
});
