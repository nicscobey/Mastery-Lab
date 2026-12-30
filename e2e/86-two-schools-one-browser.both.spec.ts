import { expect, test, type Page } from "@playwright/test";
import { makeLogin } from "./grader-seed";
import { closeTour, settled } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass } from "./number-seed";
import { seed } from "./seed-data";

// A page checks who is signed in before it starts or saves (lib/whose-page.ts):
// it compares the person, never their school. Kim is at two schools and works
// at both; Leo is only at the second. Local database only.

type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; as: (uid: string, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]> };
async function db<T>(run: (s: Db) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-two-${Math.random().toString(36).slice(2, 8)}`);
  try {
    return await run(s as unknown as Db);
  } finally {
    await s.close();
  }
}

type Who = { id: string; email: string };
let w: { kim: Who; leo: Who; here: { quiz: string }; there: { quiz: string; practice: string } };

test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  const here = await seedNumberClass(`two-a-${browserName}`, { quiz: true });
  const there = await seedNumberClass(`two-b-${browserName}`, { quiz: true, secondSchool: true });
  w = await db(async (s) => {
    const idOf = async (email: string) => String((await s.owner("select id from auth.users where email = $1", [email]))[0].id);
    const kim = { id: await idOf(here.studentEmail), email: here.studentEmail };
    const [{ code }] = await s.owner("select code from public.class_join_codes where class_id = $1", [there.periodId]);
    const leo = (await makeLogin(s as never, `leo.two-${Math.random().toString(36).slice(2, 8)}@stemwise.test`)) as Who;
    await s.owner("delete from public.school_members where user_id = $1", [leo.id]);
    for (const who of [kim, leo]) await s.as(who.id, "select public.join_class($1)", [code]);
    const schools = async (who: Who) => Number((await s.owner("select count(*)::int as n from public.school_members where user_id = $1", [who.id]))[0].n);
    expect([await schools(kim), await schools(leo)]).toEqual([2, 1]);
    return { kim, leo, here: { quiz: here.periodQuizId! }, there: { quiz: there.periodQuizId!, practice: there.assignmentId } };
  });
});

const count = (table: string, who: Who, assignment: string) =>
  db(async (s) => Number((await s.owner(`select count(*)::int as n from public.${table} where student_id = $1 and assignment_id = $2`, [who.id, assignment]))[0].n));

async function signIn(page: Page, who: Who) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const notMine = (page: Page) => page.getByTestId("someone-else");
test.setTimeout(120_000);

test("a student at two schools starts work at both, with a page of each open", async ({ page, context }) => {
  await signIn(page, w.kim);
  await page.goto(`/tests/${w.here.quiz}`);
  await settled(page);
  const other = await context.newPage();
  await other.goto(`/assignments/${w.there.practice}`);
  await settled(other);
  // The first school's page still starts, with the second's open beside it.
  await page.bringToFront();
  await page.getByTestId("start-test").click();
  await expect(page.getByTestId("test-question").first()).toBeVisible();
  await other.bringToFront();
  await other.getByRole("button", { name: "Start practice" }).click();
  await expect(other).toHaveURL(/\/attempts\//);
  for (const tab of [page, other]) await expect(notMine(tab)).toHaveCount(0);
  expect(await count("assessment_attempts", w.kim, w.here.quiz)).toBe(1);
  expect(await count("practice_attempts", w.kim, w.there.practice)).toBe(1);
});

test("a student of one school can't start on a page of someone at two", async ({ page, context }) => {
  await signIn(page, w.kim);
  await page.goto(`/tests/${w.there.quiz}`);
  await settled(page);
  const other = await context.newPage();
  await signIn(other, w.leo);
  await page.bringToFront();
  await page.getByTestId("start-test").click();
  await expect(notMine(page)).toContainText("Someone else is signed in now, so this quiz didn’t start.");
  expect(await count("assessment_attempts", w.leo, w.there.quiz)).toBe(0);
  expect(await count("assessment_attempts", w.kim, w.there.quiz)).toBe(0);
  await signIn(other, w.kim);
  await page.bringToFront();
  await page.getByTestId("start-test").click();
  await expect(page.getByTestId("test-question").first()).toBeVisible();
  expect(await count("assessment_attempts", w.kim, w.there.quiz)).toBe(1);
});
