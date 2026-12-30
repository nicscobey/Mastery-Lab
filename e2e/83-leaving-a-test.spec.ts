import { expect, test, type Browser, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";
import { pdf } from "./test-files";
import { withTriggersOff } from "./triggers-off.mjs";

// Leaving a quiz locks the student out until a teacher lets them back in
// (docs/assessments-design.md, decision 3). Each test has a class of its own:
// "Molarity quiz", 2 questions, taken by Nia Student. Chromium: quizzes run
// full screen.

test.setTimeout(75_000);

const QUIZ = "Molarity quiz";
const SECRET = "Which unit is molarity measured in?";

async function owner<T>(work: (s: { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-85-leaving");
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
      s.query("update public.assessment_attempts set started_at = now() - interval '1 hour', deadline_at = now() + make_interval(secs => $2) where assignment_id = $1", [c.periodQuizId, seconds]),
    ),
  );
const kinds = (c: NumberClass) =>
  owner(async (s) =>
    (await s.owner("select kind, detail ->> 'reason' as reason from public.assessment_events where assignment_id = $1 and kind in ('left', 'returned', 'locked', 'let_in', 'resumed', 'reloaded') order by id", [c.periodQuizId])).map((r) =>
      r.reason ? `${r.kind} ${r.reason}` : String(r.kind),
    ),
  );

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Headless Chromium never hides a tab or loses the focus by itself: this says it does, as a browser would. */
async function acts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __hidden: boolean; __blurred: boolean };
    w.__hidden = false;
    w.__blurred = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => w.__hidden });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (w.__hidden ? "hidden" : "visible") });
    document.hasFocus = () => !w.__hidden && !w.__blurred;
  });
}
const otherTab = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __hidden: boolean };
    window.dispatchEvent(new Event("blur"));
    w.__hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });
const thisTab = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __hidden: boolean };
    w.__hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
const popUp = (page: Page, open: boolean) =>
  page.evaluate((o) => {
    (window as unknown as { __blurred: boolean }).__blurred = o;
    window.dispatchEvent(new Event(o ? "blur" : "focus"));
  }, open);

/** The computer's clock, set back ten minutes while the page is open. */
const clockBack = (page: Page) =>
  page.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() - 600_000;
  });

const main = (page: Page) => page.getByRole("main");
const paper = (page: Page) => page.getByTestId("test-question");
const locked = (page: Page) => page.getByTestId("test-locked");
const letIn = (page: Page) => page.getByTestId("test-let-in");
const slip = (page: Page) => page.getByTestId("test-slip");
const choice = (page: Page, text: string) => paper(page).filter({ hasText: SECRET }).locator("label", { hasText: text }).getByRole("radio");
const number = (page: Page) => paper(page).filter({ hasText: "0.500 mol of NaCl" }).getByRole("textbox").first();
const fullscreenId = (page: Page) => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null);

async function begin(page: Page, label: string) {
  const c = await seedNumberClass(`leave85-${label}`, { quiz: true });
  await acts(page);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  return c;
}
async function start(page: Page, label: string) {
  const c = await begin(page, label);
  await main(page).getByTestId("start-test").click();
  await expect(paper(page).first()).toBeVisible();
  return c;
}
async function teacher(browser: Browser, c: NumberClass, path: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, c.teacherEmail);
  await page.goto(path);
  await closeTour(page);
  return page;
}
const liveView = (browser: Browser, c: NumberClass) => teacher(browser, c, `/classes/${c.courseId}/tests/${c.quizId}/live`);
/** Nothing of the paper is left on the page, not even out of sight. */
async function noQuestions(page: Page) {
  await expect(paper(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.body.innerHTML)).not.toContain("molarity measured");
}
/** Pictures for comparing with the drawings, when asked for. */
async function look(page: Page, name: string) {
  if (process.env.LEAVING_SHOTS) await page.screenshot({ path: `${process.env.LEAVING_SHOTS}/${name}.png` });
}

test("1. another tab: the questions go, the clock runs on, and only the teacher's live view brings them back", async ({ page, browser }) => {
  const c = await begin(page, "tab");
  const rules = main(page).getByTestId("test-rules");
  await expect(rules.getByTestId("lock-rule")).toHaveText(
    "Stay on the quiz until you submit. If you switch tabs, open something else or close the page, the questions are hidden until your teacher lets you back in.",
  );
  await expect(rules).toContainText("Close other apps and silence notifications first.");
  await expect(rules).not.toContainText("reported to your teacher");
  await look(page, "start");
  await main(page).getByTestId("start-test").click();
  await choice(page, "mol/L").check();
  await expect(main(page).getByTestId("save-status")).toContainText("Saved · 1 of");
  // Typed in the last moment: it was before they left, so it counts.
  await number(page).fill("0.250");

  const tp = await liveView(browser, c);
  await expect(tp.getByTestId("live-connection")).toHaveText("Live");
  await otherTab(page);
  await noQuestions(page);
  await expect(locked(page).getByRole("heading")).toHaveText("You left the quiz");
  await expect(locked(page)).toContainText("Please speak with your teacher. They need to let you back in before you can continue.");
  await expect(page.getByTestId("locked-answers")).toHaveText("2 of 2");
  const row = tp.getByTestId("live-row").filter({ hasText: "Nia Student" });
  await expect(row).toContainText(/Away: switched tab/);
  // Still away: nobody to let in yet.
  await expect(tp.getByTestId("waiting-to-get-in")).toHaveCount(0);

  await thisTab(page);
  const box = tp.getByTestId("waiting-to-get-in");
  await expect(box.getByRole("heading")).toHaveText("1 waiting to get back in");
  await expect(box.getByTestId("waiting-student")).toContainText(/Switched tab for 0:\d\d\. Waiting 0:\d\d\. \d+:\d\d left\./);
  await expect(row).toContainText("Waiting for you");
  await expect(tp.getByTestId("live-toast")).toHaveCount(1);
  await noQuestions(page);
  const before = await page.getByTestId("locked-time").textContent();
  await expect.poll(() => page.getByTestId("locked-time").textContent()).not.toBe(before);
  await look(page, "locked");
  await look(tp, "live");
  // A phone's width (a window in full screen can't be made smaller).
  await page.evaluate(() => document.exitFullscreen());
  await page.setViewportSize({ width: 375, height: 700 });
  if (process.env.LEAVING_SHOTS) await page.waitForTimeout(400);
  await look(page, "locked-phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tp.setViewportSize({ width: 375, height: 800 });
  await look(tp, "live-phone");
  await expect(box.getByRole("button", { name: "Let Nia Student back in" })).toBeInViewport({ ratio: 1 });
  expect(await tp.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tp.setViewportSize({ width: 1280, height: 720 });
  await page.setViewportSize({ width: 1280, height: 720 });

  await box.getByRole("button", { name: "Let Nia Student back in" }).click();
  await expect(box).toHaveCount(0);
  await expect(letIn(page).getByRole("heading")).toHaveText("Your teacher let you back in");
  await noQuestions(page);
  await look(page, "let-in");
  await expect(page.getByTestId("continue-test")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(choice(page, "mol/L")).toBeChecked();
  await expect(number(page)).toHaveValue("0.250");
  await expect.poll(() => fullscreenId(page)).toBe("test-area");
  await expect(tp.getByTestId("live-log")).toContainText("Nia Student was let back in by you");
  await look(tp, "live-after");

  // One departure is what they let in for: the next locks again.
  await otherTab(page);
  await noQuestions(page);
  await thisTab(page);
  await expect(box).toBeVisible();
  await expect(row.getByTestId("live-departures")).toHaveText("2");
  await tp.context().close();
});

test("2. a pop-up: 5 seconds to come back, once; the second time locks at once", async ({ page, browser }) => {
  const c = await start(page, "slip");
  await choice(page, "mol/L").check();
  await popUp(page, true);
  await expect(slip(page).getByRole("heading")).toHaveText("Come back to the quiz");
  await expect(page.getByTestId("slip-count")).toHaveText(/^[345]$/);
  await clockBack(page);
  await page.waitForTimeout(300);
  await expect(page.getByTestId("slip-count")).toHaveText(/^[2345]$/);
  await look(page, "slip");
  await popUp(page, false);
  await expect(slip(page)).toHaveCount(0);
  await expect(choice(page, "mol/L")).toBeChecked();
  await expect.poll(() => kinds(c)).toEqual(["left window_blur", "returned"]);
  // It stays let in once the server would have closed it.
  await page.waitForTimeout(6_000);
  await expect(paper(page).first()).toBeVisible();

  await popUp(page, true);
  await expect(locked(page)).toBeVisible();
  await expect(slip(page)).toHaveCount(0);
  await noQuestions(page);
  await popUp(page, false);

  // Home says so too, and lets them in from there.
  const tp = await teacher(browser, c, "/");
  const box = tp.getByTestId("home-waiting");
  await expect(box.getByRole("heading")).toHaveText(`${QUIZ}: 1 waiting to get back in`);
  await expect(box.getByRole("link", { name: `Open the live view for ${QUIZ}` })).toBeVisible();
  await look(tp, "home");
  await box.getByRole("button", { name: "Let Nia Student back in" }).click();
  await expect(box).toHaveCount(0);
  await expect(letIn(page)).toBeVisible();
  // Gone again before going on: locked again.
  await otherTab(page);
  await expect(locked(page)).toBeVisible();
  await tp.context().close();
});

test("3. full screen closed: the button brings it back in time; when the count runs out, they wait for the teacher", async ({ page }) => {
  const c = await start(page, "esc");
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByTestId("slip-return")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(slip(page)).toHaveCount(0);
  await expect.poll(() => fullscreenId(page)).toBe("test-area");
  await expect(paper(page).first()).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(locked(page)).toBeVisible();
  await expect.poll(() => kinds(c)).toEqual(["left fullscreen_exit", "returned", "left fullscreen_exit", "returned"]);
});

test("4. the count runs out: locked, one departure", async ({ page, browser }) => {
  const c = await start(page, "count");
  await page.evaluate(() => document.exitFullscreen());
  await expect(slip(page)).toBeVisible();
  await expect(locked(page)).toBeVisible({ timeout: 8_000 });
  await noQuestions(page);
  const tp = await liveView(browser, c);
  await expect(tp.getByTestId("waiting-student")).toContainText("Left full screen for 0:0");
  await expect(tp.getByTestId("live-row").getByTestId("live-departures")).toHaveText("1");
  await tp.context().close();
});

test("5. closed and opened again, or on another device: no questions come with the page; a reload isn't leaving", async ({ page, browser }) => {
  const c = await start(page, "again");
  await choice(page, "mol/L").check();
  await expect(main(page).getByTestId("save-status")).toContainText("Saved · 1 of");
  await page.reload();
  await main(page).getByTestId("enter-fullscreen").click();
  await expect(choice(page, "mol/L")).toBeChecked();
  await expect.poll(() => kinds(c)).toContain("reloaded");

  // Another computer, while the first is still open: neither has the questions.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, c.studentEmail);
  const sent: string[] = [];
  other.on("response", (r) => void r.text().then((t) => sent.push(t), () => {}));
  await other.goto(`/tests/${c.periodQuizId}`);
  await expect(locked(other)).toBeVisible();
  await expect(other.getByTestId("locked-answers")).toHaveText("1 of 2");
  await noQuestions(other);
  await other.waitForTimeout(500);
  expect(sent.length).toBeGreaterThan(3);
  expect(sent.some((t) => t.includes("molarity measured"))).toBe(false);
  await expect(locked(page)).toBeVisible();
  await noQuestions(page);
  // Reloading the blocked page is no way in.
  await other.reload();
  await expect(locked(other)).toBeVisible();
  await other.context().close();
});

test("6. time runs out on the blocked page: the saved answers are handed in", async ({ page }) => {
  const c = await start(page, "time");
  await choice(page, "mol/L").check();
  await expect(main(page).getByTestId("save-status")).toContainText("Saved · 1 of");
  await endsIn(c, 14);
  await page.reload();
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  await otherTab(page);
  await thisTab(page);
  await expect(locked(page)).toBeVisible();
  await expect(main(page).getByTestId("test-done")).toContainText("Time's up: your answers were submitted", { timeout: 40_000 });
  await expect(main(page).getByTestId("test-done")).toContainText("1");
  const [{ status }] = await owner((s) => s.owner("select status from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]));
  expect(status).toBe("submitted_by_timer");
});

/** The Mac app, pretended: what the page asks is kept in __asked; __refuse is what it says instead of locking. */
async function macApp(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__asked = [];
    w.__refuse = null;
    w.webkit = {
      messageHandlers: {
        stemwiseLock: {
          postMessage: async (ask: { type: string }) => {
            (w.__asked as string[]).push(JSON.stringify(ask));
            if (ask.type === "status") return { version: 1, locked: 0, secure: 0, departures: [{ id: "old", reason: "other_app", at: "2020-01-01T00:00:00Z" }] };
            if (ask.type === "lock" && w.__refuse) return { ok: 0, code: "apps_open", message: w.__refuse };
            return { ok: 1 };
          },
        },
      },
    };
  });
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { __asked: string[] }).__asked);
const refuse = (page: Page, why: string | null) => page.evaluate((x) => void ((window as unknown as { __refuse: string | null }).__refuse = x), why);
const appSays = (page: Page, detail: object) => page.evaluate((d) => void window.dispatchEvent(new CustomEvent("stemwise-lock", { detail: d })), detail);

test("7. in the Mac app: locked before the clock and again after Let back in; its reason is the one departure; unlocked at the end", async ({ page, browser }) => {
  await macApp(page);
  const c = await begin(page, "mac");
  await refuse(page, "Close Safari first.");
  await main(page).getByTestId("start-test").click();
  await expect(main(page).getByRole("alert")).toHaveText("Close Safari first.");
  await refuse(page, null);
  await main(page).getByTestId("start-test").click();
  await expect(paper(page).first()).toBeVisible();
  expect(await fullscreenId(page)).toBeNull();
  // One from another day isn't this quiz's.
  await expect.poll(() => asked(page)).toContain('{"type":"reported","ids":["old"]}');

  // The page's own blur comes first; the app's word replaces it.
  await popUp(page, true);
  await expect(slip(page)).toBeVisible();
  await appSays(page, { type: "left", id: "d1", reason: "other_app", at: new Date().toISOString() });
  await expect(locked(page)).toBeVisible();
  await noQuestions(page);
  await popUp(page, false);
  await appSays(page, { type: "returned", seconds: 2 });
  await expect.poll(() => asked(page)).toContain('{"type":"reported","ids":["d1"]}');

  const tp = await liveView(browser, c);
  await expect(tp.getByTestId("live-row").getByTestId("live-departures")).toHaveText("1");
  await look(tp, "live-mac");
  await tp.getByTestId("live-row").getByRole("button", { name: "Let Nia Student back in" }).click();
  await refuse(page, "Close Safari first.");
  await page.getByTestId("continue-test").click();
  await expect(letIn(page).getByRole("alert")).toHaveText("Close Safari first.");
  await noQuestions(page);
  await refuse(page, null);
  await page.getByTestId("continue-test").click();
  await expect(paper(page).first()).toBeVisible();

  // It didn't use up the one return.
  await popUp(page, true);
  await expect(slip(page)).toBeVisible();
  await popUp(page, false);
  await expect(paper(page).first()).toBeVisible();

  // Since the last lock, no unlock.
  const said = await asked(page);
  expect(said.slice(said.lastIndexOf('{"type":"lock"}'))).not.toContain('{"type":"unlock"}');
  await main(page).getByTestId("submit-test").click();
  await page.getByRole("button", { name: "Submit now" }).click();
  await expect(main(page).getByTestId("test-done")).toBeVisible();
  await expect.poll(async () => (await asked(page)).at(-1)).toContain('{"type":"unlock"}');
  await tp.context().close();
});

test("8. in the Mac app, time runs out while they wait: the Mac is unlocked", async ({ page }) => {
  await macApp(page);
  const c = await start(page, "mactime");
  await endsIn(c, 14);
  await page.reload();
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  await appSays(page, { type: "left", id: "d2", reason: "lock_ended" });
  await expect(locked(page)).toBeVisible();
  await expect(main(page).getByTestId("test-done")).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => asked(page)).toContain('{"type":"unlock"}');
});

test("9. a teacher's pause isn't leaving; the teacher's preview shows the blocked page and goes on", async ({ page, browser }) => {
  const c = await start(page, "pause");
  const tp = await liveView(browser, c);
  const row = tp.getByTestId("live-row").filter({ hasText: "Nia Student" });
  await row.getByTestId("live-pause").click();
  await expect(page.getByTestId("test-paused")).toBeVisible();
  await popUp(page, true);
  await popUp(page, false);
  await row.getByTestId("live-resume").click();
  await expect(page.getByTestId("test-paused")).toHaveCount(0);
  await expect(paper(page).first()).toBeVisible();
  expect(await kinds(c)).toEqual([]);

  await acts(tp);
  await tp.goto(`/classes/${c.courseId}/tests/${c.quizId}/preview`);
  await expect(main(tp).getByTestId("lock-rule")).toBeVisible();
  await main(tp).getByTestId("start-test").click();
  await choice(tp, "g/mL").check();
  await otherTab(tp);
  await thisTab(tp);
  await expect(locked(tp)).toContainText("This is only a preview.");
  await look(tp, "preview-locked");
  await locked(tp).getByRole("button", { name: "Go on with the preview" }).click();
  await tp.getByTestId("continue-test").click();
  await expect(choice(tp, "g/mL")).toBeChecked();
  await tp.context().close();
});

test("10. two waiting: both let in with one press, from the live view popped out", async ({ page, browser }) => {
  const c = await start(page, "both");
  await otherTab(page);
  await thisTab(page);
  // A classmate, by the database: started, switched tab, came back.
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { enrollStudent } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open("e2e-85-both");
  try {
    const [{ code }] = await s.owner("select code from public.class_join_codes where class_id = $1", [c.periodId]);
    const classmate = await enrollStudent(s, code);
    await s.owner("update public.profiles set display_name = 'Leo Park' where id = $1", [classmate]);
    const [{ a }] = await s.as(classmate, "select public.start_assessment_attempt($1) ->> 'attempt_id' as a", [c.periodQuizId]);
    await s.as(classmate, "select public.record_assessment_event($1, 'left', now(), '{\"reason\": \"tab_hidden\"}')", [a]);
    await s.as(classmate, "select public.record_assessment_event($1, 'returned', now(), '{}')", [a]);
  } finally {
    await s.close();
  }

  const context = await browser.newContext();
  const tp = await context.newPage();
  // A window of its own stands in for the picture-in-picture one, which a test can't reach.
  await tp.addInitScript(() => {
    Object.defineProperty(window, "documentPictureInPicture", { configurable: true, value: { requestWindow: async () => window.open("about:blank", "popout", "width=360,height=460") } });
  });
  await signIn(tp, c.teacherEmail);
  await tp.goto(`/classes/${c.courseId}/tests/${c.quizId}/live`);
  await closeTour(tp);
  const opened = context.waitForEvent("page");
  await tp.getByTestId("live-popout").click();
  const small = await opened;
  const box = small.getByTestId("waiting-to-get-in");
  await expect(box.getByRole("heading")).toHaveText("2 waiting to get back in");
  await look(small, "popout");
  await look(tp, "live-two");
  await box.getByRole("button", { name: "Let both back in" }).click();
  await expect(box).toHaveCount(0);
  await expect(tp.getByTestId("waiting-to-get-in")).toHaveCount(0);
  await expect(letIn(page)).toBeVisible();
  await expect(tp.getByTestId("live-log")).toContainText("Leo Park was let back in by you");
  await context.close();
});

/** What a student could press to get out of the page. */
const waysOut = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('a[href]:not([href^="#"]), .app-nav button')).filter((a) => a.checkVisibility() && !a.closest("[inert]")).map((a) => a.textContent));
const letNiaIn = async (tp: Page) => tp.getByTestId("waiting-student").getByRole("button", { name: "Let Nia Student back in" }).click();

test("11. in the Mac app, nothing on the page leads out, from Start until it's over", async ({ page, browser }) => {
  await macApp(page);
  const c = await begin(page, "macout");
  expect((await waysOut(page)).length).toBeGreaterThan(0);
  // Locking takes a while: the menu and links are away already.
  await page.evaluate(() => {
    const h = (window as unknown as { webkit: { messageHandlers: { stemwiseLock: { postMessage: (a: { type: string }) => Promise<unknown> } } } }).webkit.messageHandlers.stemwiseLock;
    const real = h.postMessage;
    h.postMessage = async (a) => {
      if (a.type === "lock") await new Promise((r) => setTimeout(r, 1500));
      return real(a);
    };
  });
  await main(page).getByTestId("start-test").click();
  await expect(main(page).getByTestId("start-test")).toHaveText("Starting…");
  expect(await waysOut(page)).toEqual([]);
  await expect(paper(page).first()).toBeVisible();
  expect(await waysOut(page)).toEqual([]);
  await look(page, "mac-paper");
  await page.reload();
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  expect(await waysOut(page)).toEqual([]);
  await main(page).getByTestId("enter-fullscreen").click();
  await expect(paper(page).first()).toBeVisible();
  await otherTab(page);
  await thisTab(page);
  await expect(locked(page)).toBeVisible();
  expect(await waysOut(page)).toEqual([]);
  const tp = await liveView(browser, c);
  await letNiaIn(tp);
  await expect(letIn(page)).toBeVisible();
  expect(await waysOut(page)).toEqual([]);
  await tp.context().close();
});

test("12. in the Mac app, a page with no quiz open unlocks the Mac: the start page, Home, Sign in; an open one doesn't", async ({ page }) => {
  await macApp(page);
  const c = await begin(page, "macfree");
  const unlock = '{"type":"unlock"}';
  await expect.poll(() => asked(page)).toContain(unlock);
  // Refused: it isn't left locked.
  await refuse(page, "Close Safari first.");
  await page.evaluate(() => void ((window as unknown as { __asked: string[] }).__asked.length = 0));
  await main(page).getByTestId("start-test").click();
  await expect.poll(() => asked(page)).toEqual(['{"type":"lock"}', unlock]);
  await page.goto("/");
  await expect.poll(() => asked(page)).toContain(unlock);
  await page.goto(`/tests/${c.periodQuizId}`);
  await main(page).getByTestId("start-test").click();
  await expect(paper(page).first()).toBeVisible();
  await page.reload();
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await asked(page)).not.toContain(unlock);
  // Their sign-in has ended: the quiz's address gives the Sign in page.
  await page.context().clearCookies();
  await page.goto(`/tests/${c.periodQuizId}`);
  await expect(page).toHaveURL(/\/login/);
  await expect.poll(() => asked(page)).toContain(unlock);
});

test("13. in the Mac app, gone again while they wait: away until the app says they're back; one departure, one alert", async ({ page, browser }) => {
  await macApp(page);
  const c = await start(page, "macwait");
  const tp = await liveView(browser, c);
  await expect(tp.getByTestId("live-connection")).toHaveText("Live");
  const waiting = tp.getByTestId("waiting-to-get-in");
  await appSays(page, { type: "left", id: "w1", reason: "user_switched", at: new Date().toISOString() });
  await expect(locked(page)).toBeVisible();
  // The page thinks it has the focus; the app hasn't said they're back.
  await popUp(page, false);
  await page.waitForTimeout(1_500);
  await expect(waiting).toHaveCount(0);
  await appSays(page, { type: "returned", seconds: 2 });
  await expect(waiting).toBeVisible();

  // The page's blur, then the app's word.
  await popUp(page, true);
  await appSays(page, { type: "left", id: "w2", reason: "other_app", at: new Date().toISOString() });
  await expect(waiting).toHaveCount(0);
  await popUp(page, false);
  await appSays(page, { type: "returned", seconds: 1 });
  await expect(waiting).toBeVisible();
  // The app's word alone, and it never says they're back: their own click does.
  await appSays(page, { type: "left", id: "w3", reason: "mac_slept", at: new Date().toISOString() });
  await expect(waiting).toHaveCount(0);
  await locked(page).click();
  await expect(waiting).toBeVisible();
  await expect(tp.getByTestId("live-row").getByTestId("live-departures")).toHaveText("1");
  expect((await kinds(c)).filter((k) => /^(left|locked)/.test(k))).toEqual(["left user_switched"]);
  await expect.poll(() => asked(page)).toContain('{"type":"reported","ids":["w3"]}');

  // The server lost track of them being here: the page says so again.
  await owner((s) => s.query("update public.assessment_attempts set back_at = null where assignment_id = $1", [c.periodQuizId]));
  await expect(waiting).toHaveCount(0);
  await expect(waiting).toBeVisible({ timeout: 25_000 });
  await tp.context().close();
});

test("14. in the Mac app: its window going full screen on Continue, a teacher's pause, and a slow clock", async ({ page, browser }) => {
  await macApp(page);
  const c = await start(page, "macmore");
  const tp = await liveView(browser, c);
  const row = tp.getByTestId("live-row").filter({ hasText: "Nia Student" });
  // Elsewhere during a pause, and back before it ends: not leaving, and not kept for later.
  await row.getByTestId("live-pause").click();
  await expect(page.getByTestId("test-paused")).toBeVisible();
  await appSays(page, { type: "left", id: "p1", reason: "other_app", at: new Date().toISOString() });
  await expect.poll(() => asked(page)).toContain('{"type":"reported","ids":["p1"]}');
  await appSays(page, { type: "returned", seconds: 1 });
  await row.getByTestId("live-resume").click();
  await expect(page.getByTestId("test-paused")).toHaveCount(0);
  await expect(paper(page).first()).toBeVisible();
  // Still elsewhere when it goes on: that counts from then.
  await row.getByTestId("live-pause").click();
  await expect(page.getByTestId("test-paused")).toBeVisible();
  await appSays(page, { type: "left", id: "p2", reason: "other_app", at: new Date().toISOString() });
  await row.getByTestId("live-resume").click();
  await expect(locked(page)).toBeVisible();
  await appSays(page, { type: "returned", seconds: 9 });
  await letNiaIn(tp);

  // The lock ends; Continue brings it back, and the window loses the focus for a moment.
  await page.getByTestId("continue-test").click();
  await expect(paper(page).first()).toBeVisible();
  await appSays(page, { type: "left", id: "p3", reason: "lock_ended", at: new Date().toISOString() });
  await expect(locked(page)).toBeVisible();
  await letNiaIn(tp);
  await expect(letIn(page)).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { __blurred: boolean; webkit: { messageHandlers: { stemwiseLock: { postMessage: (a: { type: string }) => Promise<unknown> } } } };
    const h = w.webkit.messageHandlers.stemwiseLock;
    const real = h.postMessage;
    h.postMessage = async (a) => {
      if (a.type === "lock") {
        w.__blurred = true;
        window.dispatchEvent(new Event("blur"));
        await new Promise((r) => setTimeout(r, 400));
        // Back just after the app has answered.
        setTimeout(() => {
          w.__blurred = false;
          window.dispatchEvent(new Event("focus"));
        }, 400);
      }
      return real(a);
    };
  });
  const before = (await kinds(c)).length;
  await page.getByTestId("continue-test").click();
  await expect(paper(page).first()).toBeVisible();
  await expect(slip(page)).toHaveCount(0);
  expect((await kinds(c)).length).toBe(before);
  // The one return is still theirs.
  await popUp(page, true);
  await expect(slip(page)).toBeVisible();
  await popUp(page, false);
  await expect(paper(page).first()).toBeVisible();
  await tp.context().close();
});

test("15. the Mac's clock is slow: what the app saw during this quiz still counts", async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() - 600_000;
  });
  await macApp(page);
  await start(page, "macclock");
  await page.waitForTimeout(1_500);
  await page.addInitScript(() => {
    const w = window as unknown as { webkit: { messageHandlers: { stemwiseLock: { postMessage: (a: { type: string }) => Promise<unknown> } } } };
    const real = w.webkit.messageHandlers.stemwiseLock.postMessage;
    w.webkit.messageHandlers.stemwiseLock.postMessage = async (a) => {
      await real(a);
      return a.type === "status" ? { departures: [{ id: "slow", reason: "mac_slept", at: new Date(Date.now()).toISOString().replace(/\.\d+/, "") }] } : { ok: 1 };
    };
  });
  await page.reload();
  await expect(locked(page)).toBeVisible();
});

test("16. the blocked page counts only what's saved, says what isn't, and saves an answer given before they left", async ({ page, browser }) => {
  const c = await start(page, "stuck");
  await choice(page, "mol/L").check();
  await expect(main(page).getByTestId("save-status")).toContainText("Saved · 1 of");
  // Answers don't get through; the page still hears how things are.
  await page.route("**/api/test-sitting**", (r) => (r.request().postDataJSON().do === "beat" ? r.continue() : r.abort()));
  await number(page).fill("0.250");
  // The questions come in an order of this student's own.
  const n = (await paper(page).allInnerTexts()).findIndex((t) => t.includes("0.500 mol of NaCl")) + 1;
  await otherTab(page);
  await thisTab(page);
  await expect(page.getByTestId("locked-answers")).toHaveText("1 of 2", { timeout: 15_000 });
  await expect(page.getByTestId("locked-unsaved")).toHaveText(`Question ${n} isn’t saved. We can’t reach the server. We’ll keep trying. Keep this page open.`);
  await look(page, "locked-unsaved");
  // Past the 10 seconds an answer on its way has: this one was given before they left.
  await page.waitForTimeout(12_000);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await expect(page.getByTestId("locked-answers")).toHaveText("2 of 2", { timeout: 15_000 });
  await expect(page.getByTestId("locked-unsaved")).toHaveCount(0);
  const [{ saved }] = await owner((s) => s.owner("select count(*)::int as saved from public.assessment_answers an join public.assessment_attempts at on at.id = an.attempt_id where at.assignment_id = $1 and (choice_id is not null or typed_answer is not null)", [c.periodQuizId]));
  expect(saved).toBe(2);
  // The teacher sees which one came in late, beside it.
  const tp = await liveView(browser, c);
  const [{ id }] = await owner((s) => s.owner("select id from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]));
  await tp.goto(`/classes/${c.courseId}/tests/${c.quizId}/attempts/${id}`);
  await expect(tp.getByTestId("late-answer")).toBeVisible();
  await expect(tp.getByTestId("late-answer")).toHaveText("Came in late, after they left");
  await look(tp, "late-answer");
  await tp.context().close();
});

test("17. choosing a file covers the questions and is logged; another tab meanwhile locks at once", async ({ page }) => {
  const c = await seedNumberClass("leave85-file", { quiz: true, files: true });
  await acts(page);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${c.periodQuizId}`);
  await main(page).getByTestId("start-test").click();
  const press = async () => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), paper(page).filter({ hasText: "Hand in your graph" }).getByRole("button", { name: /Choose a file|Add another file/ }).click()]);
    await popUp(page, true);
    return chooser;
  };
  const choosing = page.getByTestId("test-choosing");
  let chooser = await press();
  await expect(choosing).toBeVisible();
  await look(page, "choosing");
  // The browser closes full screen for it; longer than the 5 seconds.
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForTimeout(6000);
  await expect(choosing).toBeVisible();
  await chooser.setFiles({ name: "graph.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf("My graph")) });
  await popUp(page, false);
  await expect(choosing).toHaveCount(0);
  await expect(page.getByTestId("test-away")).toContainText("It doesn't count as leaving.");
  await page.getByTestId("test-away").getByRole("button").click();
  await expect(page.getByTestId("test-away")).toHaveCount(0);
  // Cancelled: the browser says so, or the button does.
  await press();
  await popUp(page, false);
  await expect(choosing).toHaveCount(0);
  await press();
  await choosing.getByRole("button", { name: "Go back to the quiz" }).click();
  await expect(choosing).toHaveCount(0);
  await popUp(page, false);
  expect(await kinds(c)).toEqual([]);

  chooser = await press();
  await otherTab(page);
  await expect(locked(page)).toBeVisible();
  await noQuestions(page);
  await expect.poll(() => kinds(c)).toEqual(["left tab_hidden"]);
  const logged = await owner((s) => s.owner("select kind from public.assessment_events where assignment_id = $1 and kind like 'file_%' order by id", [c.periodQuizId]));
  expect(logged.map((r) => r.kind)).toEqual(["file_opened", "file_closed", "file_opened", "file_closed", "file_opened", "file_closed", "file_opened", "file_closed"]);
});

test("18. Esc with the calculator open closes full screen: back to it as often as needed, and the 5-second return is still there", async ({ page }) => {
  const c = await begin(page, "esc");
  await owner(async (s) => {
    await s.owner("update public.assessments set calculator = 'scientific' where id = $1", [c.quizId]);
    await s.owner("update public.assessment_assignments set calculator = 'scientific' where id = $1", [c.periodQuizId]);
  });
  await page.reload();
  await main(page).getByTestId("start-test").click();
  await page.getByTestId("calculator-button").click();
  const away = page.getByTestId("test-away");
  for (let n = 0; n < 2; n++) {
    // What Esc does in full screen (Playwright's own Esc doesn't).
    await page.evaluate(() => document.exitFullscreen());
    await expect(away).toContainText("Pressing Esc closed full screen. It doesn't count as leaving.");
    if (n === 0) await look(page, "esc");
    await away.getByRole("button").click();
    await expect(away).toHaveCount(0);
  }
  await expect.poll(() => owner(async (s) => (await s.owner("select kind from public.assessment_events where assignment_id = $1 and kind = 'panel_esc'", [c.periodQuizId])).length)).toBe(2);
  expect(await kinds(c)).toEqual([]);
  // Going elsewhere from there counts as it always does.
  await page.evaluate(() => document.exitFullscreen());
  await expect(away).toBeVisible();
  await popUp(page, true);
  await expect(slip(page)).toBeVisible();
  await popUp(page, false);
  await page.getByTestId("slip-return").click();
  await expect(slip(page)).toHaveCount(0);
  await expect(paper(page).first()).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(away).toBeVisible();
  await otherTab(page);
  await expect(locked(page)).toBeVisible();
  await expect.poll(() => kinds(c)).toEqual(["left window_blur", "returned", "left tab_hidden"]);
});

test("18b. Esc closes the box first and full screen 2 seconds later: not leaving; another tab or window right after Esc is", async ({ page }) => {
  const c = await begin(page, "esc-slow");
  await main(page).getByTestId("start-test").click();
  const box = page.locator("[data-own-panel]");
  /** The page hears Esc and closes the box (Playwright's Esc leaves full screen as it is). */
  const escInBox = async () => {
    await page.getByTestId("submit-test").click();
    await expect(box).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
  };
  const away = page.getByTestId("test-away");
  await escInBox();
  // As on a slow Mac, still closing full screen.
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.exitFullscreen());
  await expect(away).toContainText("It doesn't count as leaving.");
  expect(await kinds(c)).toEqual([]);
  await away.getByRole("button").click();
  await expect(away).toHaveCount(0);

  // Another window right after Esc: the 5-second count, as ever.
  await escInBox();
  await popUp(page, true);
  await expect(slip(page)).toBeVisible();
  await popUp(page, false);
  await expect(slip(page)).toHaveCount(0);

  // Another tab right after Esc: locked.
  await escInBox();
  await otherTab(page);
  await expect(locked(page)).toBeVisible();
  await expect.poll(() => kinds(c)).toEqual(["left window_blur", "returned", "left tab_hidden"]);
});

test("19. a reload whose code takes 7 seconds isn't leaving; the fourth quick return locks", async ({ page }) => {
  const c = await start(page, "slow");
  await page.route(/\.js(\?|$)/, async (r) => {
    await new Promise((x) => setTimeout(x, 7000));
    await r.continue().catch(() => {});
  });
  await page.reload({ waitUntil: "commit" });
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible({ timeout: 40_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  expect(await kinds(c)).toEqual(["left page_left", "reloaded"]);
  for (let n = 2; n <= 3; n++) {
    await page.reload();
    await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  }
  await page.reload();
  await expect(locked(page)).toBeVisible();
});

/** The next pages load in a tab behind another. */
const behind = (page: Page, on: boolean) => page.evaluate((o) => (o ? sessionStorage.setItem("behind", "1") : sessionStorage.removeItem("behind")), on);

test("20. a reload in a tab behind: nothing opens until they look, and then it's too late; at the full screen step, another tab or 30 seconds locks", async ({ page }) => {
  test.setTimeout(120_000);
  const c = await start(page, "behind");
  await page.addInitScript(() => {
    if (sessionStorage.getItem("behind")) (window as unknown as { __hidden: boolean }).__hidden = true;
  });
  await behind(page, true);
  await page.reload();
  await page.waitForTimeout(7000);
  await noQuestions(page);
  await expect(main(page).getByTestId("enter-fullscreen")).toHaveCount(0);
  await expect.poll(() => kinds(c)).toEqual(["left page_left"]);
  await behind(page, false);
  await thisTab(page);
  await expect(locked(page)).toBeVisible();

  const letNiaBack = () =>
    owner(async (s) => {
      const [{ t }] = await s.owner("select id as t from auth.users where email = $1", [c.teacherEmail]);
      const [{ a }] = await s.owner("select id as a from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]);
      await (s as unknown as { as: (u: unknown, sql: string, params: unknown[]) => Promise<unknown> }).as(t, "select public.let_students_back_in($1::uuid[])", [[a]]);
    });
  // The page blocks at once; a teacher can only let in someone the server has as locked out, and back.
  const waiting = () => owner(async (s) => (await s.owner("select locked_at is not null and back_at is not null as w from public.assessment_attempts where assignment_id = $1", [c.periodQuizId]))[0].w);
  const on = async () => {
    await expect.poll(waiting, { timeout: 15_000 }).toBe(true);
    await letNiaBack();
    await page.getByTestId("continue-test").click();
    await expect(paper(page).first()).toBeVisible();
  };
  await on();
  await page.reload();
  await expect(main(page).getByTestId("enter-fullscreen")).toBeVisible();
  await otherTab(page);
  await expect(locked(page)).toBeVisible();
  await thisTab(page);
  await on();
  await page.reload();
  await expect(page.getByTestId("fullscreen-limit")).toContainText("or your teacher will have to let you in.");
  await look(page, "fullscreen-limit");
  // The count doesn't follow the computer's clock.
  await clockBack(page);
  await page.waitForTimeout(1000);
  await expect(page.getByTestId("fullscreen-limit")).toHaveText(/^Press the button within ([12]\d|\d) seconds?,/);
  await expect(locked(page)).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await kinds(c)).slice(-2)).toEqual(["left not_full_screen", "returned"]);
});

test("21. the page's code stopped and loaded again, or another window in front while it loads: no longer than 5 seconds", async ({ page, browser }) => {
  await start(page, "stopped");
  await page.route(/\.js(\?|$)/, async (r) => {
    await new Promise((x) => setTimeout(x, 8000));
    await r.continue().catch(() => {});
  });
  await page.reload({ waitUntil: "commit" });
  await page.waitForTimeout(7000);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect(locked(page)).toBeVisible();

  const p = await (await browser.newContext()).newPage();
  const d = await start(p, "infront");
  await p.route(/\.js(\?|$)/, async (r) => {
    await new Promise((x) => setTimeout(x, 7000));
    await r.continue().catch(() => {});
  });
  await p.reload({ waitUntil: "commit" });
  await p.waitForTimeout(1500);
  await popUp(p, true);
  await p.waitForTimeout(500);
  await popUp(p, false);
  await expect(locked(p)).toBeVisible({ timeout: 40_000 });
  expect((await kinds(d))[0]).toBe("left page_left");
  await p.context().close();
});

test("22. offline, with the computer's clock set back: an answer changed after the lock doesn't replace the saved one", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const c = await start(page, "clock");
  await choice(page, "mol/L").check();
  await expect(main(page).getByTestId("save-status")).toContainText("Saved · 1 of");
  await page.context().setOffline(true);
  const other = await (await browser.newContext()).newPage();
  await signIn(other, c.studentEmail);
  await other.waitForTimeout(5500);
  await other.goto(`/tests/${c.periodQuizId}`);
  await expect(locked(other)).toBeVisible();
  await page.waitForTimeout(11_000);
  await clockBack(page);
  await choice(page, "g/mL").check();
  await number(page).fill("0.250");
  await page.waitForTimeout(1000);
  await page.context().setOffline(false);
  await expect(locked(page)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("locked-unsaved")).toHaveText("Questions 1 and 2 aren’t saved. We’ll send them again when your teacher lets you back in. Keep this page open.");
  await expect(page.getByTestId("locked-answers")).toHaveText("1 of 2");
  await other.context().close();
});
