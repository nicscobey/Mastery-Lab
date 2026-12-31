import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { makeLogin } from "./grader-seed";
import { seedFamily } from "./family-seed";
import { closeTour, renewalDue, settled } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";
import { serveClip } from "./video-clip";

// A page checks who is signed in before it saves (lib/whose-page.ts).
// Handouts: 97-made-notes, 6d to 6f. Local database only.

const PHOTO = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "sharp-1.jpg");
type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; as: (uid: string, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]> };

async function db<T>(run: (s: Db) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-shared-${Math.random().toString(36).slice(2, 8)}`);
  try {
    return await run(s as unknown as Db);
  } finally {
    await s.close();
  }
}

type Work = { kim: { id: string; email: string }; leo: { id: string; email: string }; video: string; drive: string; handIn: string };
let w: Work;

test.beforeAll(async () => {
  const f = await seedFamily("shared");
  w = await db(async (s) => {
    const one = async (uid: string, sql: string, params: unknown[]) => String((await s.as(uid, `select ${sql} as v`, params))[0].v);
    const [{ id: period, course_id: course, teacher_id: t, code }] = (await s.owner(
      "select c.id, c.course_id, c.teacher_id, j.code from public.classes c join public.class_join_codes j on j.class_id = c.id join public.class_enrollments e on e.class_id = c.id where e.student_id = $1",
      [f.student.id],
    )) as Record<string, string>[];
    const leo = await makeLogin(s as never, `leo.shared-${Math.random().toString(36).slice(2, 8)}@stemwise.test`);
    await s.as(leo.id, "select public.join_class($1)", [code]);
    const give = (sql: string, id: string) => one(t, `public.${sql}($1, $2, now() - interval '1 hour', now() + interval '1 day')`, [id, period]);
    const clip = await one(t, "public.new_video($1, null, null, 'file', 'https://media.example.org/clips/shared.webm', null, 'Forces', null, 14, null, null)", [course]);
    await one(t, "public.add_video_question($1, 'choice', 2, $2::jsonb)", [clip, JSON.stringify({ prompt: "Is a push a force?", choices: ["Yes", "No"], correct_index: 1, graded: false })]);
    const drive = await one(t, "public.new_video($1, null, null, 'drive', 'https://drive.google.com/file/d/abcdefghijklmnop/view', 'abcdefghijklmnop', 'On Drive', null, null, null, null)", [course]);
    const report = await one(t, "public.new_hand_in($1, null, null, 'Lab report')", [course]);
    return { kim: f.student, leo, video: await give("assign_video", clip), drive: await give("assign_video", drive), handIn: await give("assign_hand_in", report) };
  });
});

const count = (table: string, who: { id: string }, assignment: string, more = "") =>
  db(async (s) => Number((await s.owner(`select count(*)::int as n from public.${table} where student_id = $1 and assignment_id = $2 ${more}`, [who.id, assignment]))[0].n));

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
async function besides(context: BrowserContext, who: { email: string }): Promise<Page> {
  const tab = await context.newPage();
  await signIn(tab, who);
  return tab;
}
const notMine = (page: Page) => page.getByTestId("someone-else");
const tryAgain = (page: Page) => notMine(page).getByRole("button", { name: "Try again" });
const askedQuestion = (page: Page) => expect(page.getByTestId("video-question")).toBeVisible({ timeout: 45_000 });

test("a video's place: the page checks who is signed in before it saves", async ({ page, context }) => {
  await serveClip(page);
  await signIn(page, w.kim);
  await page.goto(`/videos/${w.video}`);
  await expect(page.getByTestId("start-watching")).toBeEnabled();
  const other = await besides(context, w.leo);
  await page.bringToFront();
  await page.getByTestId("start-watching").click();
  // It plays to the question, and saves the place there.
  await askedQuestion(page);
  await expect(notMine(page)).toContainText("nothing you do on this page is being saved");
  await expect(page.getByTestId("video-save-state")).toHaveText("Not saving");
  expect(await count("video_progress", w.leo, w.video)).toBe(0);
  // What was watched meanwhile isn't lost.
  await signIn(other, w.kim);
  await tryAgain(page).click();
  await expect(notMine(page)).toHaveCount(0);
  // The message goes as the save starts, so wait for the save.
  await expect.poll(() => count("video_progress", w.kim, w.video, "and furthest_seconds >= 1")).toBe(1);
  expect(await count("video_progress", w.leo, w.video)).toBe(0);
});

test("a video's answer sent again: the page checks who is signed in first", async ({ page, context }) => {
  await serveClip(page);
  await signIn(page, w.kim);
  await page.goto(`/videos/${w.video}`);
  await page.getByTestId("start-watching").click();
  await askedQuestion(page);
  // The connection drops as the answer goes.
  const lost = (url: URL) => url.pathname === `/videos/${w.video}`;
  await page.route(lost, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await page.getByTestId("video-choice").first().click();
  await page.getByTestId("video-check").click();
  await expect(page.getByTestId("video-check")).toContainText("retrying");
  const other = await besides(context, w.leo);
  await page.unroute(lost);
  await expect(notMine(page)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("video-answer-error")).toContainText("Someone else is signed in now.");
  expect(await count("video_answers", w.leo, w.video)).toBe(0);
  await signIn(other, w.kim);
  await tryAgain(page).click();
  await expect(notMine(page)).toHaveCount(0);
  await page.getByTestId("video-check").click();
  await expect(page.getByTestId("video-result")).toBeVisible();
  expect(await count("video_answers", w.kim, w.video)).toBe(1);
  expect(await count("video_answers", w.leo, w.video)).toBe(0);
});

test("“I've watched it” checks who is signed in", async ({ page, context }) => {
  // Nothing of Google's.
  await page.route(/google\.com/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>A video</p>" }));
  await signIn(page, w.kim);
  await page.goto(`/videos/${w.drive}`);
  const watched = page.getByTestId("mark-watched");
  await expect(watched).toBeEnabled();
  const other = await besides(context, w.leo);
  await watched.click();
  await expect(notMine(page)).toBeVisible();
  expect(await count("video_progress", w.leo, w.drive)).toBe(0);
  await signIn(other, w.kim);
  await tryAgain(page).click();
  await expect(page.getByTestId("video-watched")).toBeVisible();
  await expect(notMine(page)).toHaveCount(0);
  expect(await count("video_progress", w.kim, w.drive, "and completed_at is not null")).toBe(1);
});

test("Hand in checks who is signed in", async ({ page, context }) => {
  test.setTimeout(120_000);
  const addPage = async (tab: Page) => {
    await tab.goto(`/hand-ins/${w.handIn}`);
    await settled(tab);
    await tab.getByTestId("file-input").setInputFiles(PHOTO);
    await expect(tab.getByTestId("draft-status")).toContainText("Saved as a draft", { timeout: 45_000 });
  };
  await signIn(page, w.kim);
  await addPage(page);
  const other = await besides(context, w.leo);
  await addPage(other);
  await page.getByTestId("hand-in-submit").click();
  await expect(notMine(page)).toContainText("this wasn’t handed in");
  expect(await count("hand_in_versions", w.leo, w.handIn)).toBe(0);
  expect(await count("hand_in_pages", w.leo, w.handIn, "and version_id is null")).toBe(1);
  await signIn(other, w.kim);
  await page.getByTestId("hand-in-submit").click();
  await expect(notMine(page)).toHaveCount(0);
  await expect.poll(() => count("hand_in_versions", w.kim, w.handIn), { timeout: 30_000 }).toBe(1);
  expect(await count("hand_in_versions", w.leo, w.handIn)).toBe(0);
  // "Hand in again", refused, says what to do.
  const again = page.getByTestId("hand-in-again");
  await expect(again).toBeVisible({ timeout: 30_000 });
  await signIn(other, w.leo);
  await page.bringToFront();
  await again.click();
  await expect(notMine(page)).toContainText("Someone else is signed in now, so nothing was started.");
  await expect(notMine(page)).toContainText("then press Hand in again.");
  await expect(notMine(page).getByRole("button", { name: "Open my own page" })).toBeVisible();
});

test("phone photos: the page checks who is signed in before it asks for them", async ({ page, context }) => {
  test.setTimeout(120_000);
  // A page open with the phone's code on it.
  const handIn = `/hand-ins/${w.handIn}`;
  await signIn(page, w.kim);
  await page.goto(handIn);
  await settled(page);
  const again = page.getByTestId("hand-in-again");
  const phone = page.getByTestId("use-phone");
  await expect(again.or(phone)).toBeVisible();
  if (await again.isVisible()) await again.click();
  await phone.click();
  await expect(page.getByTestId("phone-short-code")).toBeVisible();
  const other = await besides(context, w.leo);
  // A photo sent from a phone.
  const photo = readFileSync(PHOTO);
  const live = () => db(async (s) => (await s.as(w.leo.id, "select public.hand_in_phone_state($1) as v", [w.handIn]))[0].v as { live: boolean; waiting: number });
  await db(async (s) => {
    const [{ v }] = await s.as(w.leo.id, "select public.start_hand_in_phone($1) as v", [w.handIn]);
    await s.owner("select public.add_hand_in_phone_page($1, $2::jsonb, $3, $4)", [(v as { token: string }).token, JSON.stringify({ width: 1500, height: 2000, sharpness: 200, brightness: 170 }), photo, photo]);
  });
  await page.bringToFront();
  await expect(notMine(page)).toContainText("your phone’s photos don’t come here");
  // The page looks every 2.5 seconds.
  await page.waitForTimeout(6_000);
  expect(await count("hand_in_phone_pages", w.leo, w.handIn, "and claimed_at is null")).toBe(1);
  // Closing the panel checks too.
  await page.getByTestId("phone-panel-close").click();
  await page.waitForTimeout(1_500);
  expect((await live()).live).toBe(true);
  await other.goto(handIn);
  await expect(other.getByTestId("draft-page").filter({ hasText: "from phone" })).toHaveCount(1, { timeout: 45_000 });
  await expect.poll(() => count("hand_in_phone_pages", w.leo, w.handIn)).toBe(0);
});

/** Two more students in the class. */
const newcomers = () =>
db(async (s) => {
    const [{ code }] = await s.owner("select j.code from public.class_join_codes j join public.video_assignments a on a.class_id = j.class_id where a.id = $1", [w.drive]);
    const join = async () => {
      const who = await makeLogin(s as never, `again-${Math.random().toString(36).slice(2, 8)}@stemwise.test`);
      await s.as(who.id, "select public.join_class($1)", [code]);
      return who;
    };
    return [await join(), await join()];
  });

test("“I've watched it” and Hand in, once refused, are checked in the same way until you're back", async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.route(/google\.com/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>A video</p>" }));
  const [mia, noah] = await newcomers();
  // Each has a page ready to hand in.
  const handIn = `/hand-ins/${w.handIn}`;
  for (const who of [noah, mia]) {
    await signIn(page, who);
    await page.goto(handIn);
    await settled(page);
    await page.getByTestId("file-input").setInputFiles(PHOTO);
    await expect(page.getByTestId("draft-status")).toContainText("Saved as a draft", { timeout: 45_000 });
  }
  const works = [
    { path: `/videos/${w.drive}`, press: page.getByTestId("mark-watched"), table: "video_progress", given: w.drive },
    { path: handIn, press: page.getByTestId("hand-in-submit"), table: "hand_in_versions", given: w.handIn },
  ];
  for (const { path, press, table, given } of works) {
    await signIn(page, mia);
    await page.goto(path);
    await settled(page);
    const other = await besides(context, noah);
    await page.bringToFront();
    await renewalDue(context);
    for (let i = 0; i < 3; i++) {
      await press.click();
      await page.waitForTimeout(1_500);
      await expect(notMine(page)).toBeVisible();
      await expect(press).toBeEnabled();
    }
    expect(await count(table, noah, given)).toBe(0);
    await signIn(other, mia);
    await page.bringToFront();
    await press.click();
    await expect.poll(() => count(table, mia, given), { timeout: 30_000 }).toBe(1);
    await expect(notMine(page)).toHaveCount(0);
    expect(await count(table, noah, given)).toBe(0);
    await other.close();
  }
});

test("the phone's code on a hand-in: the page checks who is signed in once it's closed", async ({ page, context }) => {
  test.setTimeout(180_000);
  const [mia, noah] = await newcomers();
  const handIn = `/hand-ins/${w.handIn}`;
  // One page ready to hand in, and the other student's two.
  for (const [who, pages] of [[noah, 2], [mia, 1]] as const) {
    await signIn(page, who);
    await page.goto(handIn);
    await settled(page);
    await page.getByTestId("file-input").setInputFiles(Array.from({ length: pages }, () => PHOTO));
    await expect(page.getByTestId("draft-page")).toHaveCount(pages, { timeout: 45_000 });
    await expect(page.getByTestId("draft-status")).toContainText("Saved as a draft", { timeout: 45_000 });
  }
  await page.getByTestId("use-phone").click();
  await expect(page.getByTestId("phone-short-code")).toBeVisible();
  const other = await besides(context, noah);
  await page.bringToFront();
  await renewalDue(context);
  await page.getByTestId("phone-panel-close").click();
  await page.waitForTimeout(2_500);
  await expect(page.getByTestId("draft-page")).toHaveCount(1);
  await page.getByTestId("hand-in-submit").click();
  await expect(notMine(page)).toContainText("this wasn’t handed in");
  expect(await count("hand_in_versions", noah, w.handIn)).toBe(0);
  await signIn(other, mia);
  await page.bringToFront();
  await page.getByTestId("hand-in-submit").click();
  await expect.poll(() => count("hand_in_versions", mia, w.handIn), { timeout: 30_000 }).toBe(1);
  expect(await count("hand_in_versions", noah, w.handIn)).toBe(0);
});
