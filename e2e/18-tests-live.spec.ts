import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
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
        constructor(title: string, options?: { body?: string }) {
          (w.__notes as unknown[]).push({ title, body: options?.body });
          w.__lastNote = this;
        }
        close() {}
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
const notes = (page: Page) => page.evaluate(() => (window as unknown as { __notes: { title: string }[] }).__notes);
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
  await expect(offer).toContainText("Get an alert when a student leaves a test");
  // A click always ends in something visible: here the browser answers at once without asking.
  await offer.getByRole("button", { name: "Turn on test alerts" }).click();
  await expect(offer.getByTestId("alerts-problem")).toContainText("Your browser answered without asking you");
  await expect(offer.getByTestId("alerts-steps")).toHaveAttribute("data-browser", "chrome");
  await expect(offer.getByTestId("alerts-private")).toContainText("Incognito windows can’t show alerts.");
  expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(1);
  await page.evaluate(() => ((window as unknown as { __asked: number }).__asked = 0));

  await row.getByTestId("open-live-view").click();
  await expect(page.getByRole("heading", { level: 1, name: `Live: ${QUIZ}` })).toBeVisible();
  livePath = new URL(page.url()).pathname + new URL(page.url()).search;
  await expect(page.getByTestId("live-connection")).toHaveText("Live");
  await expect(page.getByTestId("live-needs-look")).toHaveText("Nobody needs a look");
  await expect(page.getByTestId("test-alerts-live")).toContainText("Turn on test alerts");
  await expect(page.getByTestId("live-popout")).toHaveCount(0);
  const lena = page.getByTestId("live-row").filter({ hasText: seed.students.lena.name });
  await expect(lena).toContainText("Not started");
  await expect(lena.getByRole("button", { name: "Add time" })).toBeDisabled();
  await expect(lena.getByRole("button", { name: "Pause" })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(0);
});

test("a student leaves: row, toast, log and count within seconds; one desktop alert while away; red title; click focuses", async ({ page, browser }) => {
  await stubBrowser(page, "granted", true);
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
    await expect.poll(() => notes(page)).toEqual([{ title: `${seed.students.lena.name} left the quiz: left full screen`, body: QUIZ }]);
    await expect(page).toHaveTitle(`(1) Live: ${QUIZ}`);
    expect(await page.evaluate(() => document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href.startsWith("data:image/png"))).toBe(true);

    // Clicking the alert brings the live view forward; looking clears the count.
    await page.evaluate(() => (window as unknown as { __lastNote: { onclick: () => void } }).__lastNote.onclick());
    expect(await page.evaluate(() => (window as unknown as { __focused: number }).__focused)).toBe(1);
    await setAway(page, false);
    await expect(page).toHaveTitle(`Live: ${QUIZ}`);

    // She comes back: no longer needs a look, still counted once; no new alert while the teacher is looking.
    await main.getByRole("button", { name: "Return to full screen" }).click();
    await expect(row).toContainText("Working", { timeout: 5_000 });
    await expect(page.getByTestId("live-needs-look")).toHaveText("Nobody needs a look");
    await expect(row.getByTestId("live-departures")).toHaveText("1");
    await expect(page.getByTestId("live-log")).toContainText("came back");

    await sp.evaluate(() => document.exitFullscreen());
    await expect(page.getByTestId("live-toast").last()).toContainText("left the quiz", { timeout: 5_000 });
    await expect(row.getByTestId("live-departures")).toHaveText("2");
    expect(await notes(page)).toHaveLength(1);
    await expect(page).toHaveTitle(`Live: ${QUIZ}`);

    await main.getByRole("button", { name: "Return to full screen" }).click();
    await main.getByRole("button", { name: "Submit", exact: true }).click();
    await main.getByRole("button", { name: "Submit now" }).click();
    await expect(main.getByTestId("test-done")).toBeVisible();
    await expect(row).toContainText("Submitted", { timeout: 10_000 });
  } finally {
    await student.close();
  }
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
