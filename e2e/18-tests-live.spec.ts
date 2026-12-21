import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, resultsRow } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 8b: the live view (docs/redesign-phase-8-plan.md). Runs after
// 15-17: "Moles check-in" is assigned to Periods 2 and 3 and open now. Lena
// (Period 3) hasn't sat it; she sits it here in her own browser while the
// teacher watches. Desktop notifications are stubbed: the test records them
// instead of showing them, and can pretend the teacher is in another app.
const { chem } = seed;
const [, p3] = chem.periods;
const cls = `/classes/${chem.id}`;
const QUIZ = "Moles check-in";

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

/** Stubs Notification (with the given permission), focus and visibility, and optionally removes Pop out's API. */
async function stubBrowser(page: Page, permission: NotificationPermission, popout: boolean) {
  await page.addInitScript(
    ({ permission, popout }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__notes = [];
      w.__closed = [];
      w.__asked = 0;
      w.__focused = 0;
      w.__away = false;
      class FakeNotification {
        static permission = permission;
        static requestPermission() {
          (w.__asked as number)++;
          return Promise.resolve(permission);
        }
        onclick: (() => void) | null = null;
        tag?: string;
        constructor(title: string, options?: { body?: string; tag?: string; renotify?: boolean }) {
          (w.__notes as unknown[]).push({ title, body: options?.body, tag: options?.tag, renotify: options?.renotify });
          this.tag = options?.tag;
          w.__lastNote = this;
        }
        close() {
          (w.__closed as unknown[]).push(this.tag);
        }
      }
      w.Notification = FakeNotification;
      Object.defineProperty(document, "hidden", { configurable: true, get: () => w.__away === true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (w.__away ? "hidden" : "visible") });
      document.hasFocus = () => w.__away !== true;
      const focus = window.focus.bind(window);
      window.focus = () => {
        (w.__focused as number)++;
        focus();
      };
      if (!popout) delete w.documentPictureInPicture;
    },
    { permission, popout },
  );
}

const setAway = (page: Page, away: boolean) =>
  page.evaluate((away) => {
    (window as unknown as Record<string, unknown>).__away = away;
    document.dispatchEvent(new Event("visibilitychange"));
    if (!away) window.dispatchEvent(new Event("focus"));
  }, away);
type Note = { title: string; body?: string; tag?: string; renotify?: boolean };
const notes = (page: Page) => page.evaluate(() => (window as unknown as { __notes: Note[] }).__notes);
const fullscreenId = (page: Page) => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null);

let periodTestId = "";
let livePath = "";

test("Open live view from the test; alerts are only offered, never asked on load; Pop out hidden without support", async ({ page }) => {
  await stubBrowser(page, "default", false);
  await page.goto(`${cls}/units`);
  await closeTour(page);
  await page.getByRole("link", { name: QUIZ, exact: true }).click();
  const row = page.getByTestId("test-period-row").filter({ hasText: p3.label });
  periodTestId = (await row.getAttribute("data-period-test-id")) ?? "";
  expect(periodTestId).not.toBe("");
  // After assigning: the offer, with Not now.
  const offer = page.getByTestId("test-alerts-assigned");
  await expect(offer).toContainText("Get an alert when a student leaves an assessment");
  // A click always ends in something visible: here the browser answers at once without asking.
  await offer.getByRole("button", { name: "Turn on test alerts" }).click();
  await expect(offer.getByTestId("alerts-problem")).toContainText("Your browser answered without asking you");
  await expect(offer.getByTestId("alerts-steps")).toHaveAttribute("data-browser", "chrome");
  await expect(offer.getByTestId("alerts-private")).toContainText("Incognito windows can’t show alerts.");
  expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(1);
  await page.evaluate(() => ((window as unknown as { __asked: number }).__asked = 0));

  await resultsRow(page, p3.label).getByTestId("open-live-view").click();
  await expect(page.getByRole("heading", { level: 1, name: `Live: ${QUIZ}` })).toBeVisible();
  livePath = new URL(page.url()).pathname + new URL(page.url()).search;
  await expect(page.getByTestId("live-connection")).toHaveText("Live");
  await expect(page.getByTestId("live-needs-look")).toHaveText("Nobody needs a look");
  await expect(page.getByTestId("test-alerts-live")).toContainText("Turn on test alerts");
  await expect(page.getByTestId("live-popout")).toHaveCount(0);
  const lena = page.getByTestId("live-row").filter({ hasText: seed.students.lena.name });
  await expect(lena).toContainText("Not started");
  // The controls (8c) are only on a student working.
  await expect(lena.getByTestId("live-controls")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(0);
});

test("a student leaves: row, toast, log and count within seconds; her own desktop alert while away, replaced by her next; red title; click focuses and highlights her row; her return shows even if its live message is lost", async ({ page, browser }) => {
  await stubBrowser(page, "granted", true);
  // The teacher's live connection, passed through; "returned" messages can be dropped on purpose.
  let dropReturned = false;
  let dropped = 0;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      const text = typeof m === "string" ? m : m.toString("utf8");
      if (dropReturned && /"kind":\s*"returned"/.test(text)) {
        dropped++;
        return;
      }
      ws.send(m);
    });
  });
  await page.goto(livePath);
  await expect(page.getByTestId("live-connection")).toHaveText("Live");
  await expect(page.getByTestId("test-alerts-live")).toHaveCount(0);
  await expect(page.getByTestId("live-popout")).toBeVisible();
  const row = page.getByTestId("live-row").filter({ hasText: seed.students.lena.name });

  const student = await browser.newContext({ storageState: authFile("lena") });
  const sp = await student.newPage();
  try {
    await sp.goto(`/tests/${periodTestId}`);
    const main = sp.getByRole("main");
    await expect(main.getByTestId("test-size")).toContainText("questions · 45 minutes");
    await main.getByTestId("start-test").click();
    await main.getByTestId("enter-fullscreen").click();
    await expect.poll(() => fullscreenId(sp)).toBe("test-area");
    await expect(row).toContainText("Working", { timeout: 10_000 });
    await expect(page.getByTestId("live-log")).toContainText("started the quiz");

    // The teacher is in another app; Lena leaves full screen.
    await setAway(page, true);
    await sp.evaluate(() => document.exitFullscreen());
    await expect(main.getByTestId("test-away")).toContainText("You left the quiz");

    await expect(row).toContainText("Away: left full screen", { timeout: 5_000 });
    await expect(row.getByTestId("live-departures")).toHaveText("1");
    await expect(page.getByTestId("live-toast")).toContainText(`${seed.students.lena.name} left the quiz: left full screen`);
    await expect(page.getByTestId("live-needs-look")).toContainText("1 needs a look");
    await expect(page.getByTestId("live-log")).toContainText("left: left full screen");
    await expect.poll(() => notes(page)).toHaveLength(1);
    const [first] = await notes(page);
    expect(first).toMatchObject({ title: `${seed.students.lena.name} left the quiz: left full screen`, body: QUIZ, renotify: true });
    // Tagged by her attempt: other students' alerts stack, her own next one replaces this.
    expect(first.tag).toMatch(/^stemwise-attempt:[0-9a-f-]{36}$/);
    await expect(page).toHaveTitle(`(1) Live: ${QUIZ}`);
    expect(await page.evaluate(() => document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href.startsWith("data:image/png"))).toBe(true);

    // Clicking the alert brings the live view forward and highlights her row; looking clears the count.
    await page.evaluate(() => (window as unknown as { __lastNote: { onclick: () => void } }).__lastNote.onclick());
    expect(await page.evaluate(() => (window as unknown as { __focused: number }).__focused)).toBe(1);
    await expect(row).toHaveAttribute("data-highlighted", "true");
    await expect(page.getByTestId("live-row").and(page.locator("[data-highlighted]"))).toHaveCount(1);
    await setAway(page, false);
    await expect(page).toHaveTitle(`Live: ${QUIZ}`);

    // She comes back: no longer needs a look, still counted once; no new alert while the teacher is looking.
    await main.getByRole("button", { name: "Return to full screen" }).click();
    // Full screen opens a moment after the click: leave it only once it's open.
    await expect.poll(() => fullscreenId(sp)).toBe("test-area");
    await expect(row).toContainText("Working", { timeout: 5_000 });
    await expect(page.getByTestId("live-needs-look")).toHaveText("Nobody needs a look");
    await expect(row.getByTestId("live-departures")).toHaveText("1");
    await expect(page.getByTestId("live-log")).toContainText("came back");

    await sp.evaluate(() => document.exitFullscreen());
    await expect(page.getByTestId("live-toast").last()).toContainText("left the quiz", { timeout: 5_000 });
    await expect(row.getByTestId("live-departures")).toHaveText("2");
    expect(await notes(page)).toHaveLength(1);
    await expect(page).toHaveTitle(`Live: ${QUIZ}`);

    // Away again, she leaves again: a new notification with the same tag (replacing hers), popping up again.
    await main.getByRole("button", { name: "Return to full screen" }).click();
    // Full screen opens a moment after the click: leave it only once it's open.
    await expect.poll(() => fullscreenId(sp)).toBe("test-area");
    await expect(row).toContainText("Working", { timeout: 5_000 });
    await setAway(page, true);
    await sp.evaluate(() => document.exitFullscreen());
    await expect.poll(() => notes(page)).toHaveLength(2);
    const second = (await notes(page))[1];
    expect(second).toMatchObject({ tag: first.tag, renotify: true });
    expect(second.title).toContain(`${seed.students.lena.name} left the quiz`);
    await setAway(page, false);
    await expect(row).toContainText("Away: left full screen");

    // Her return's live message is lost on the way: the live view still shows her back within seconds.
    dropReturned = true;
    await main.getByRole("button", { name: "Return to full screen" }).click();
    await expect.poll(() => fullscreenId(sp)).toBe("test-area");
    await expect(row).toContainText("Working", { timeout: 5_000 });
    await expect(page.getByTestId("live-needs-look")).toHaveText("Nobody needs a look");
    expect(dropped).toBeGreaterThan(0);
    dropReturned = false;

    await main.getByRole("button", { name: "Submit", exact: true }).click();
    await main.getByRole("button", { name: "Submit now" }).click();
    await expect(main.getByTestId("test-done")).toBeVisible();
    await expect(row).toContainText("Submitted", { timeout: 10_000 });
  } finally {
    await student.close();
  }
});

/** Sends live messages on a period test's private channel from the local database. */
function broadcast(topicPeriodTestId: string, messages: Record<string, unknown>[]) {
  execFileSync("node", [path.join(__dirname, "live-broadcast.mjs"), topicPeriodTestId, JSON.stringify(messages)], { stdio: "inherit" });
}

test("several students leave: each student's alert stacks; 4 different students in 10 seconds become one summary that opens the live view", async ({ page }) => {
  await stubBrowser(page, "granted", true);
  await page.goto(`${cls}${livePath.slice(livePath.indexOf("/tests/"))}`.replace(/\?.*$/, ""));
  await expect(page.getByTestId("live-connection")).toHaveText("Live");
  const rows = page.getByTestId("live-row");
  const avery = await rows.filter({ hasText: seed.students.avery.name }).getAttribute("data-student-id");
  const lena = await rows.filter({ hasText: seed.students.lena.name }).getAttribute("data-student-id");
  // Two Period 2 classmates (spec 08 removes Riley before the quiz is assigned).
  const classmates = rows.filter({ hasText: /classmate\d+-/ });
  const classmate = async (n: number) => {
    const row = classmates.nth(n);
    const name = (await row.textContent())?.match(new RegExp(`classmate\\d+-${seed.tag}`))?.[0] ?? "";
    return { id: await row.getAttribute("data-student-id"), name };
  };
  const third = await classmate(0);
  const fourth = await classmate(1);
  expect(avery && lena && third.id && fourth.id && third.name && fourth.name).toBeTruthy();
  await setAway(page, true);

  const base = 900_000_000 + Math.floor(Math.random() * 1_000_000);
  const left = (n: number, studentId: string) => ({
    kind: "left",
    event_id: base + n,
    attempt_id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    student_id: studentId,
    reason: "tab_hidden",
    may_be_excused: false,
    at: new Date().toISOString(),
  });
  // Two students: their alerts stack (different tags); Lena's second replaces her first.
  broadcast(periodTestId, [left(1, avery!), left(2, lena!), left(3, lena!)]);
  await expect.poll(async () => (await notes(page)).length).toBe(3);
  const [a, l1, l2] = await notes(page);
  expect(a.title).toBe(`${seed.students.avery.name} left the quiz: switched tab`);
  expect(l1.title).toBe(`${seed.students.lena.name} left the quiz: switched tab`);
  expect(a.tag).not.toBe(l1.tag);
  expect(l2).toMatchObject({ tag: l1.tag, renotify: true });

  // A third student: 4 events, 3 students: still one alert each.
  broadcast(periodTestId, [left(4, third.id!)]);
  await expect.poll(async () => (await notes(page)).length).toBe(4);
  expect((await notes(page))[3].title).toBe(`${third.name} left the quiz: switched tab`);

  // The 4th different student within 10 seconds: one summary instead, and the students' own alerts close.
  broadcast(periodTestId, [left(5, fourth.id!)]);
  await expect.poll(async () => (await notes(page)).length).toBe(5);
  const summary = (await notes(page))[4];
  const first = (name: string) => name.split(" ")[0];
  expect(summary).toMatchObject({
    title: `4 students left ${QUIZ}: ${first(seed.students.avery.name)}, ${first(seed.students.lena.name)}, ${first(third.name)}, +1`,
    tag: "stemwise-live-summary",
    renotify: true,
  });
  const closed = await page.evaluate(() => (window as unknown as { __closed: string[] }).__closed);
  expect(closed).toEqual(expect.arrayContaining([a.tag, l1.tag]));

  // Clicking the summary focuses the live view (no single row to highlight).
  await page.evaluate(() => (window as unknown as { __lastNote: { onclick: () => void } }).__lastNote.onclick());
  expect(await page.evaluate(() => (window as unknown as { __focused: number }).__focused)).toBe(1);
  await expect(page.locator("[data-highlighted]")).toHaveCount(0);
});

test("Profile: Test alerts with Send a test alert and Did you see it?", async ({ page }) => {
  await stubBrowser(page, "granted", true);
  await page.goto("/profile");
  const box = page.getByTestId("test-alerts-settings");
  await expect(box).toContainText("Test alerts are on in this browser.");
  await box.getByRole("button", { name: "Send a test alert" }).click();
  await expect(box.getByTestId("alerts-did-you-see")).toBeVisible();
  expect(await notes(page)).toHaveLength(1);
  await box.getByRole("button", { name: "No" }).click();
  await expect(box.getByTestId("alerts-help")).toContainText("System Settings");
});

test("Home: Live now links to the live view", async ({ page }) => {
  await page.goto("/");
  await closeTour(page);
  const live = page.getByTestId("dashboard-live");
  await expect(live).toContainText(QUIZ);
  await live.getByRole("link", { name: "Open live view" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: `Live: ${QUIZ}` })).toBeVisible();
});
