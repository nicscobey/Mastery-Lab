import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { SALTY_SCRIPT } from "@/lib/labs/titration/salty-script";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { authFile, seed } from "./seed-data";

// Labs, lessons and quizzes on the live site (docs/review/live-site-fixes-10.md):
// a lab or a lesson that can't save says so, a student signed out signs in on
// the same page, a new attempt asks before it ends the one in progress, and
// the smaller things found with them. Chromium: labs need the full browser.

test.use({
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  // And Back shows a kept page, as it does in a student's own browser (Playwright turns that off).
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"], ignoreDefaultArgs: ["--disable-back-forward-cache"] },
});
// Without a GPU (the cloud), each opening of the 3D lab takes over a minute.
test.setTimeout(540_000);

type LabClass = NumberClass & { lab: string; lesson: string };

async function db<T>(work: (s: { owner: (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>; as: (id: string, sql: string, params: unknown[]) => Promise<Record<string, unknown>[]> }) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-85-lab-saves");
  try {
    return await work(s);
  } finally {
    await s.close();
  }
}

/** A class of its own, with the titration lab and the mole ratios lesson assigned; its student signed in. */
async function start(page: Page, label: string): Promise<LabClass> {
  const c = await seedNumberClass(`labs85-${label}`, { quiz: true, graded: true });
  const ids = await db(async (s) => {
    const [{ id: teacher }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const assign = async (what: string) => {
      const [{ id: activity }] = await s.as(String(teacher), "select public.add_lab_activity($1, null, $2) as id", [c.courseId, what]);
      const [{ id }] = await s.as(String(teacher), "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '3 days', true) as id", [activity, c.periodId]);
      return String(id);
    };
    return { lab: await assign("titration"), lesson: await assign("lesson-mole-ratios") };
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.studentEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  return { ...c, ...ids };
}

const attempts = (assignment: string) =>
  db(async (s) => (await s.owner("select status from public.lab_attempts where assignment_id = $1 order by started_at", [assignment])).map((r) => r.status));
const labRun = (c: LabClass) => `/labs/titration/lab?mode=guided&assignment=${c.lab}`;
const saveUrl = "**/api/labs/attempts/*/save";
const status = (page: Page) => page.getByTestId("save-status");
const box = (page: Page) => page.getByTestId("sign-in-again");

async function ready(page: Page) {
  await page.getByTestId("enter-lab").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
}
async function enter(page: Page) {
  await ready(page);
  await page.getByTestId("lab-start").click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
}
/** Puts on the goggles, by keyboard. */
async function goggles(page: Page) {
  const label = page.getByTestId("pick-label");
  for (let i = 0; i < 40; i += 1) {
    if (!(await page.getByTestId("lab-3d").evaluate((el) => el === document.activeElement))) await page.getByTestId("lab-3d").focus();
    await page.keyboard.press("Tab");
    if ((await label.count()) && /^Put on the safety goggles/.test((await label.first().textContent()) ?? "")) {
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("goggles-on")).toBeVisible({ timeout: 15_000 });
      return;
    }
  }
  throw new Error("Tab never reached the goggles");
}
async function askToLeave(page: Page) {
  await page.getByTestId("menu").click();
  await page.getByTestId("leave-lab").click();
  return page.getByTestId("leave-confirm");
}
/** Their sign-in is gone, as the sign-in service has it, and the browser has just found out. */
async function endSignIn(page: Page, c: NumberClass) {
  await db((s) => s.owner("delete from auth.sessions where user_id = (select id from auth.users where email = $1)", [c.studentEmail]));
  await page.context().clearCookies();
}
async function signInAgain(page: Page) {
  await box(page).getByLabel("Password").fill(seed.password);
  await box(page).getByRole("button", { name: "Sign in" }).click();
  await expect(box(page)).toHaveCount(0);
}

test("1. a lab that can't save: Leave lab says so, and says it's saved once it is", async ({ page }) => {
  const c = await start(page, "leave");
  await page.goto(labRun(c));
  await enter(page);
  await expect(status(page)).toContainText("All changes saved");
  await page.route(saveUrl, (r) => r.abort());
  await goggles(page);
  // Pressed before the lab has tried to save: it tries then, and tells the truth.
  const leave = await askToLeave(page);
  await expect(leave).toContainText("Your latest work isn't saved yet.");
  await expect(leave).not.toContainText("Your progress is saved");
  await expect(leave.getByTestId("leave-yes")).toHaveText("Leave anyway");
  await page.unroute(saveUrl);
  await expect(leave).toContainText("Your progress is saved.", { timeout: 20_000 });
  await expect(leave.getByTestId("leave-yes")).toHaveText("Leave lab");
});

test("2. signed out during a lab: told so, signs in on the same page, and the work saves", async ({ page }) => {
  const c = await start(page, "out");
  await page.goto(labRun(c));
  await enter(page);
  await expect(status(page)).toContainText("All changes saved");
  await endSignIn(page, c);
  await goggles(page);
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await expect(box(page)).toContainText(`Signing in as ${c.studentEmail}`);

  // Not now: the lab goes on, and says why nothing saves.
  await box(page).getByRole("button", { name: "Not now" }).click();
  await expect(page.getByTestId("save-note")).toContainText("You've been signed out");
  const leave = await askToLeave(page);
  await expect(leave).toContainText("You've been signed out, so your latest work isn't saved.");
  await page.getByTestId("leave-confirm-close").click();
  // Past the next try, ten seconds on: no second box.
  await page.waitForTimeout(11_000);
  await expect(box(page)).toHaveCount(0);

  await page.getByTestId("save-note").getByRole("button", { name: "Sign in" }).click();
  await signInAgain(page);
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  await page.goto(labRun(c));
  await enter(page);
  await expect(page.getByTestId("goggles-on")).toBeVisible();
});

test("3. a new attempt asks before it ends the one in progress, on both pages, and a reload doesn't start over", async ({ page }) => {
  const c = await start(page, "new");
  await page.goto(labRun(c));
  await enter(page);
  await goggles(page);
  await page.waitForTimeout(500);
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });

  // On the card the lab opens with.
  await page.goto(labRun(c));
  await ready(page);
  const ask = page.getByTestId("start-new-confirm");
  await page.getByTestId("lab-start-new").click();
  await expect(ask).toContainText("This ends the attempt you have in progress.");
  await ask.getByRole("button", { name: "Keep my attempt" }).click();
  await expect(ask).toHaveCount(0);
  expect(await attempts(c.lab)).toEqual(["in_progress"]);

  // On the lab's page.
  await page.goto(`/labs/titration?assignment=${c.lab}`);
  await page.getByTestId("lab-start-new").click();
  await expect(ask).toContainText("This ends the attempt you have in progress.");
  await ask.getByRole("button", { name: "Keep my attempt" }).click();
  await expect(ask).toHaveCount(0);
  await page.getByTestId("lab-start-new").click();
  await ask.getByTestId("start-new-yes").click();
  await page.waitForURL(/new=1/);
  await enter(page);
  await expect.poll(() => attempts(c.lab)).toEqual(["abandoned", "in_progress"]);
  await expect(page).not.toHaveURL(/new=1/);
  await goggles(page);
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  await page.reload();
  await enter(page);
  expect(await attempts(c.lab)).toEqual(["abandoned", "in_progress"]);
});

test("4. a lesson that can't save asks before leaving, and signed out, it asks to sign in", async ({ page }) => {
  const c = await start(page, "lesson");
  await page.goto(`/labs/lesson-mole-ratios?assignment=${c.lesson}`);
  // Starting is saved at once; here that save can't get through.
  await page.route(saveUrl, (r) => r.abort());
  await page.getByTestId("lesson-start").click();
  const player = page.getByTestId("lesson-player");
  const leave = player.getByRole("button", { name: "Leave the lesson" });
  await expect(player.locator("#saved")).toHaveText("Not saved yet. Trying again.");
  await leave.click();
  const unsaved = page.getByTestId("lesson-unsaved");
  await expect(unsaved).toContainText("Your latest work isn’t saved yet.");
  await unsaved.getByRole("button", { name: "Stay" }).click();
  await expect(unsaved).toHaveCount(0);

  // The next try finds them signed out.
  await endSignIn(page, c);
  await page.unroute(saveUrl);
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await expect(player.locator("#saved")).toHaveText("Not saved: you’ve been signed out.");
  await signInAgain(page);
  await expect(player.locator("#saved")).toHaveText("");
  await leave.click();
  await expect(page).toHaveURL(new RegExp(`/labs/lesson-mole-ratios\\?assignment=${c.lesson}`));
});

test("4b. signed out at a lesson's six questions: an answer asks them to sign in, and then goes through", async ({ page }) => {
  const c = await start(page, "six");
  await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${c.lesson}&new=1`);
  const stage = page.getByTestId("lesson-player").locator("#stage");
  await expect(stage).toContainText("Question 1 of 6");
  await page.waitForLoadState("networkidle");
  await endSignIn(page, c);
  for (const input of await stage.locator("input").all()) await input.fill("97");
  await stage.locator("button.main").first().click();
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/labs\/lesson-mole-ratios\/lab/);
  await signInAgain(page);
  await expect(stage).toContainText("Question 1 of 6");
  await stage.locator("button.main").first().click();
  await expect(stage.locator(".next")).toBeVisible();
});

/**
 * The app as Vercel serves it: a page may be kept by the browser (here the
 * test server says "no-store"), so Back can show the copy from before.
 */
async function likeVercel(baseURL: string) {
  const to = new URL(baseURL);
  const server = createServer((req, res) => {
    const out = request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      const page = r.headers["content-type"]?.startsWith("text/html");
      res.writeHead(r.statusCode ?? 502, { ...r.headers, ...(page ? { "cache-control": "public, max-age=0, must-revalidate" } : {}) });
      r.pipe(res);
    });
    out.on("error", () => res.destroy());
    req.pipe(out);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

test("5. leaving a lesson partway: its page says where they are, not “Start the lesson”", async ({ page, baseURL }) => {
  const c = await start(page, "partway");
  const site = await likeVercel(baseURL!);
  try {
    await page.goto(`${site.url}/labs/lesson-mole-ratios?assignment=${c.lesson}`);
    const panel = page.getByTestId("lesson-start-panel");
    await page.getByTestId("lesson-start").click();
    const leave = page.getByTestId("lesson-player").getByRole("button", { name: "Leave the lesson" });
    await expect(leave).toBeVisible();
    await expect.poll(() => attempts(c.lesson)).toEqual(["in_progress"]);
    await leave.click();
    await expect(panel).toContainText("Your work is saved.");
    await expect(page.getByTestId("lesson-resume")).toBeVisible();
  } finally {
    site.close();
  }
});

test("6. answering a quiz question doesn't move what's below it", async ({ page }) => {
  const c = await start(page, "quiz");
  await page.goto(`/tests/${c.periodQuizId}`);
  await page.getByRole("main").getByTestId("start-test").click();
  const questions = page.getByRole("main").getByTestId("test-question");
  await expect(questions).toHaveCount(4);
  // From the first question's top: checking an answer may scroll the page.
  const tops = () => questions.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top - els[0].getBoundingClientRect().top)));
  const before = await tops();
  await expect(page.getByRole("button", { name: "Clear answer" })).toHaveCount(0);
  await questions.filter({ hasText: "Which unit" }).locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  await questions.filter({ hasText: "0.500 mol of NaCl" }).getByRole("textbox").first().fill("0.25");
  await expect(page.getByRole("button", { name: "Clear answer" })).toHaveCount(2);
  expect(await tops()).toEqual(before);
});

test("9. a lesson with work that hasn't saved: closing or reloading it, the browser asks first", async ({ page }) => {
  const c = await start(page, "close");
  await page.route(saveUrl, (r) => r.abort());
  await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${c.lesson}`);
  const player = page.getByTestId("lesson-player");
  await expect(player.locator("#saved")).toHaveText("Not saved yet. Trying again.");
  // The browser asks only on a page they've used.
  await player.locator("#words").click();
  await player.locator("#gx").click();
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await page.reload({ timeout: 3_000 }).catch(() => {});
  expect(asked).toEqual(["beforeunload"]);
  await expect(player.locator("#saved")).toHaveText("Not saved yet. Trying again.");
  // Leave anyway has asked already: not a second time.
  await player.getByRole("button", { name: "Leave the lesson" }).click();
  await page.getByTestId("lesson-unsaved").getByRole("button", { name: "Leave anyway" }).click();
  await expect(player).toHaveCount(0);
  expect(asked).toEqual(["beforeunload"]);
});

test("10. a lesson's last explanation, signed out: it asks them to sign in, and then it's sent", async ({ page }) => {
  const c = await start(page, "explain");
  await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${c.lesson}&new=1`);
  const stage = page.getByTestId("lesson-player").locator("#stage");
  for (let q = 1; q <= 6; q += 1) {
    await expect(stage).toContainText(`Question ${q} of 6`);
    for (const input of await stage.locator("input").all()) await input.fill("97");
    await stage.locator("button.main").first().click();
    await expect(async () => {
      if (await stage.locator(".next").count()) await stage.locator(".next").click({ timeout: 2_000 });
      if (q < 6) await expect(stage).toContainText(`Question ${q + 1} of 6`, { timeout: 2_000 });
      else await expect(stage.locator("textarea")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  }
  await stage.locator("textarea").fill("Kai divided by the number that goes with the one he wanted.");
  await endSignIn(page, c);
  await stage.getByRole("button", { name: "Compare my answer" }).click();
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await signInAgain(page);
  await expect(stage.getByText("One good answer")).toBeVisible({ timeout: 20_000 });
  await expect(stage.locator(".unsent")).toHaveCount(0);
});

test("11. a lab opened after the sign-in has ended loads, and asks them to sign in", async ({ page }) => {
  const c = await start(page, "late");
  await page.goto(labRun(c));
  await expect(page.getByTestId("enter-lab")).toBeVisible();
  await endSignIn(page, c);
  // The very first entry: nothing opened on the server yet.
  await page.getByTestId("enter-lab").click();
  await expect(box(page)).toBeVisible({ timeout: 60_000 });
  await signInAgain(page);
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("lab-start").click();
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  expect(await attempts(c.lab)).toEqual(["in_progress"]);

  // Out with Esc, signed out, and in again.
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByTestId("enter-lab")).toBeVisible();
  await endSignIn(page, c);
  await page.getByTestId("enter-lab").click();
  await expect(box(page)).toBeVisible({ timeout: 60_000 });
  await signInAgain(page);
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("lab-start").click();
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  expect(await attempts(c.lab)).toEqual(["in_progress"]);
});

test.describe("titration's keys", () => {
  test.use({ storageState: authFile("teacher") });
  const jump = async (page: Page, id: string) => {
    await page.getByTestId("toggle-panel").click();
    await page.getByTestId("jump-select").selectOption(String(SALTY_SCRIPT.steps.findIndex((s) => s.id === id)));
    await page.getByTestId("jump-go").click();
    await page.getByTestId("toggle-panel").click();
  };

  test("7. Enter after New trial is Salty's, and \\ closes the stopcock from its slider", async ({ page }) => {
    await page.goto("/labs/titration/lab?preview=1&dev=1");
    await enter(page);
    await page.getByTestId("toggle-panel").click();
    await jump(page, "fresh-2");
    await page.getByTestId("new-trial").click();
    await expect(page.getByTestId("lab-toast")).toContainText("Fresh 25.00 mL sample");
    await expect(page.getByTestId("lab-3d")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("restart-confirm")).toHaveCount(0);

    await jump(page, "titrate-2");
    const slider = page.getByTestId("stopcock");
    await slider.focus();
    // The slider's own keys still move it.
    await slider.press("ArrowRight");
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("2");
    await slider.press("\\");
    await expect(slider).toHaveValue("0");
  });
});

test.describe("a lesson in a short window", () => {
  test.use({ storageState: authFile("teacher"), viewport: { width: 1200, height: 705 } });

  test("8. the button that goes on is never half under the voice bar", async ({ page }) => {
    await page.goto("/labs/lesson-balancing-equations/lab?mode=guided&preview=1");
    const player = page.getByTestId("lesson-player");
    const stage = player.locator("#stage");
    // "Four steps", then the first practice: their questions are the tallest.
    const seen: string[] = [];
    for (const part of [4, 5]) {
      await player.locator(`.steps [data-go="${part}"]`).click();
      // Answers nearly everything wrong: a question ends after a few presses of Check.
      for (let n = 0; n < 26; n += 1) {
        await page.waitForTimeout(60);
        if (await stage.locator(".next").count()) {
          await page.waitForTimeout(400);
          seen.push(
            await stage.evaluate((s) => {
              const next = s.querySelector<HTMLElement>(".next")!;
              const under = Math.round(next.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom);
              const said = `${s.querySelector("h2")?.textContent}: ${next.textContent}${under > 0 ? `, ${under} px under the bar` : ""}`;
              next.click();
              return said;
            }),
          );
          continue;
        }
        for (const input of await stage.locator("input:visible:enabled").all()) await input.fill("97", { timeout: 300 }).catch(() => {});
        const main = stage.locator("button.main:visible:enabled");
        const any = stage.locator("button:visible:enabled").filter({ hasNotText: /^(Hint|I know this already.*)$/ });
        const count = await any.count();
        if (count) await ((await main.count()) && n % 3 !== 1 ? main.first() : any.nth(n % count)).click({ timeout: 300 }).catch(() => {});
      }
    }
    expect(seen.filter((x) => x.includes("under the bar"))).toEqual([]);
    expect(seen.length).toBeGreaterThan(3);
  });
});
