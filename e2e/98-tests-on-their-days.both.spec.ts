import { expect, test, type Page } from "@playwright/test";
import { seedFamily, type Family } from "./family-seed";
import { closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";
import { withTriggersOff } from "./triggers-off.mjs";

// Teacher Home shows a quiz or test only on its days, or while a student is
// on it; the others are on "Still open from earlier days"
// (docs/home-news-design.md §2). Ms. Rivera's class, with Kim in it:
//   - "Today quiz": opened just now, no due time;
//   - "Old quiz": opened 3 days ago, no due time;
//   - "Locks later": due 2 days ago, its grade locks in 5 days;
//   - "Closed quiz": closed 3 days ago; Kim makes it up today.

test.describe.configure({ mode: "serial" });

type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, string>[]>; as: (uid: string, sql: string, params?: unknown[]) => Promise<Record<string, string>[]> };
async function db<T>(work: (s: Db) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-98-days-${Math.random().toString(36).slice(2, 7)}`);
  try {
    return await work(s as unknown as Db);
  } finally {
    await s.close();
  }
}

let f: Family;
let courseId: string;
let teacher: string;
const placed: Record<string, string> = {};

test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  f = await seedFamily(`n98d-${browserName}`, true);
  await db(async (s) => {
    [{ id: teacher }] = await s.owner("select id from auth.users where email = $1", [f.teacherEmail]);
    [{ id: courseId }] = await s.owner("select id from public.courses where teacher_id = $1", [teacher]);
    const [{ id: period }] = await s.owner("select id from public.classes where course_id = $1", [courseId]);
    for (const [title, opens, due, closes] of [
      ["Today quiz", "0", null, null],
      ["Old quiz", "3 days", null, null],
      ["Locks later", "3 days", "2 days", "-5 days"],
      ["Closed quiz", "4 days", "3 days", "3 days"],
    ] as const) {
      const [{ id }] = await s.as(teacher, "select public.create_test($1, null, $2, 'quiz') as id", [courseId, title]);
      await s.as(teacher, "select public.create_test_question($1, null, 'Which is right?', $2, 1, null, 1)", [id, ["Right", "Wrong"]]);
      await s.as(teacher, "select public.publish_test($1)", [id]);
      const [{ id: a }] = await s.as(teacher, "select public.assign_assessment($1, $2, now(), null, null, 'closed', null, null) as id", [id, period]);
      await withTriggersOff(s as never, ["assessment_assignments"], () =>
        s.owner(
          `update public.assessment_assignments set opens_at = now() - $2::interval, due_at = now() - $3::interval, closes_at = now() - $4::interval,
                  grade_locks_at = case when $4::interval < $3::interval then now() - $4::interval end where id = $1`,
          [a, opens, due, closes],
        ),
      );
      placed[title] = a;
    }
  });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const live = (page: Page) => page.getByTestId("dashboard-live").filter({ visible: true });
const liveNow = (page: Page) => page.getByTestId("live-now").filter({ visible: true });
const line = (page: Page) => page.getByTestId("still-open-line").filter({ visible: true });
const rows = (page: Page) => page.getByTestId("still-open").filter({ visible: true });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), page.url()).toBeLessThanOrEqual(0);
const start = (title: string, more = "") =>
  db((s) =>
    withTriggersOff(s as never, ["assessment_attempts"], () =>
      s.owner(
        `insert into public.assessment_attempts (assignment_id, class_id, teacher_id, student_id, started_at, deadline_at${more && ", locked_at, locked_from, locked_reason, back_at"})
         select id, class_id, teacher_id, $2, now(), now() + interval '30 minutes'${more} from public.assessment_assignments where id = $1`,
        [placed[title], f.student.id],
      ),
    ),
  );

test("Home has only today's quiz; a line leads to the ones still open, and Close now closes one", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await expect(liveNow(page)).toHaveCount(1);
  await expect(live(page)).toContainText("Today quiz");
  await expect(live(page)).toContainText("open until you close it");
  await expect(line(page)).toHaveText("2 quizzes and tests from earlier days are still open. See them");
  await fits(page);
  await line(page).getByRole("link", { name: "See them" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Still open from earlier days" })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText("opened");
  await expect(rows(page).filter({ hasText: "Old quiz" })).toContainText("open until you close it");
  await expect(rows(page).filter({ hasText: "Locks later" })).toContainText("closes");
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await page.setViewportSize({ width: 1280, height: 720 });

  const old = rows(page).filter({ hasText: "Old quiz" });
  await old.getByRole("link", { name: /^Open live view: Old quiz/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Live: Old quiz" })).toBeVisible();
  await page.goto("/still-open");

  await old.getByRole("button", { name: /^Close now: Old quiz/ }).click();
  await expect(page.getByTestId("confirm")).toContainText("Close “Old quiz” in Period 2 now?");
  await page.getByTestId("confirm-cancel").click();
  await expect(rows(page)).toHaveCount(2);
  await old.getByRole("button", { name: /^Close now: Old quiz/ }).click();
  await page.getByTestId("confirm").getByRole("button", { name: "Close now" }).click();
  await expect(page.getByTestId("toast")).toContainText("Closed Old quiz for Period 2");
  await expect(rows(page)).toHaveCount(1);
  await page.locator("aside").getByRole("link", { name: "Home" }).click();
  await expect(line(page)).toHaveText("1 quiz or test from earlier days is still open. See it");
});

test("a student on an old one brings it back, a make-up after it closed and one waiting to be let in too", async ({ page }) => {
  await start("Closed quiz");
  await start("Locks later", ", now(), now(), 'left', now()");
  await signIn(page, f.teacherEmail);
  await expect(liveNow(page)).toHaveCount(3);
  await expect(liveNow(page).filter({ hasText: "Closed quiz" })).toContainText("1 working");
  await expect(liveNow(page).filter({ hasText: "Locks later" })).toContainText("1 working");
  await expect(page.getByTestId("home-waiting")).toContainText("Locks later");
  await expect(line(page)).toHaveCount(0);
  await page.goto("/still-open");
  await expect(page.getByText("Nothing from earlier days is still open.")).toBeVisible();

  // Kim finishes both: they leave again.
  await db((s) =>
    withTriggersOff(s as never, ["assessment_attempts"], () =>
      s.owner("update public.assessment_attempts set status = 'submitted', submitted_at = now(), locked_at = null, locked_from = null, locked_reason = null, back_at = null where student_id = $1", [f.student.id]),
    ),
  );
  await page.goto("/");
  await expect(liveNow(page)).toHaveCount(1);
  // Kim, the only one in the class, has finished "Locks later" too: nothing is left open.
  await expect(line(page)).toHaveCount(0);
});

test("a make-up shows on its own day: before Kim begins, and while paused", async ({ page }) => {
  const [quiz, kim] = [placed["Closed quiz"], f.student.id];
  await db(async (s) => {
    await withTriggersOff(s as never, ["assessment_attempts"], () => s.owner("delete from public.assessment_attempts where student_id = $1", [kim]));
    await s.as(teacher, "select public.set_dates_for_students('test', $1, $2, now() - interval '1 minute', now() + interval '2 hours', null)", [quiz, [kim]]);
  });
  await signIn(page, f.teacherEmail);
  const row = liveNow(page).filter({ hasText: "Closed quiz" });
  await expect(row).toContainText("1 not started");
  await expect(row).toContainText(/closed .* · make-up closes/);
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await db(async (s) => {
    await s.as(kim, "select public.start_assessment_attempt($1, null, null)", [quiz]);
    await s.as(teacher, "select public.pause_student(id) from public.assessment_attempts where student_id = $1", [kim]);
  });
  await page.goto("/");
  await expect(row).toContainText("1 working");
});

test("a helper sees what's still open, without Close now; a student can't open the page", async ({ page }) => {
  // Another teacher at the school helps in Ms. Rivera's class.
  const other = await seedFamily(`n98h-${Math.random().toString(36).slice(2, 6)}`, false, "Mr. Osei");
  await db(async (s) => {
    const [{ id: helper }] = await s.owner("select id from auth.users where email = $1", [other.teacherEmail]);
    await s.as(teacher, "select public.add_class_teacher($1, $2, 'helper', null, null, true)", [courseId, helper]);
  });
  await signIn(page, other.teacherEmail);
  await page.goto("/still-open");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Locks later");
  await expect(rows(page).getByRole("link", { name: /^Open live view/ })).toBeVisible();
  await expect(rows(page).getByRole("button", { name: /^Close now/ })).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, f.student.email);
  await page.goto("/still-open");
  await expect(page).not.toHaveURL(/still-open/);
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).not.toHaveText("Still open from earlier days");
  await expect(page.getByRole("link", { name: /^Open live view/ })).toHaveCount(0);
});

test("Close now says who is taking it at that moment, and asks again if someone begins meanwhile", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto("/still-open");
  const locks = rows(page).filter({ hasText: "Locks later" });
  await expect(locks).toContainText("0 working");
  const close = locks.getByRole("button", { name: /^Close now/ });
  const box = page.getByTestId("confirm");
  await close.click();
  await expect(box).toContainText(/Close “Locks later” in Period 2 now\?\s*Nobody can start it after this\./);
  await expect(box).not.toContainText("taking it");
  await db((s) => s.as(f.student.id, "select public.start_assessment_attempt($1, null, null)", [placed["Locks later"]]));
  await box.getByRole("button", { name: "Close now" }).click();
  await expect(box).toContainText("1 student is taking it: their answers are submitted now");
  await page.getByTestId("confirm-cancel").click();
  const [{ status }] = await db((s) => s.owner("select status from public.assessment_attempts where student_id = $1", [f.student.id]));
  expect(status).toBe("in_progress");
  // The page still says 0; the question doesn't.
  await close.click();
  await expect(box).toContainText("1 student is taking it");
  await page.getByTestId("confirm-cancel").click();
  // It can't be read: nothing closes.
  await page.context().setOffline(true);
  await close.click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't check who's taking it" })).toBeVisible();
  await page.context().setOffline(false);
});
