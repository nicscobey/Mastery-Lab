import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Pages hold still while they wake up (docs/review/lost-clicks.md). A section
// that needs the viewer's browser (its time zone, its permissions) is drawn
// late and changes size; what's below it stays hidden until then
// (app/globals.css, data-drawing), so a click can't miss because the page
// moved under it. A new page with a late section belongs in these lists.

const chem = seed.chem as unknown as { id: string; labs: { gasLab: string }; practice: { molesPractice: string } };
const earth = seed.earth as unknown as { id: string; practice: { rocksQuiz: string } };
const PAGES = {
  teacher: [
    ["Home", "/"],
    ["Profile", "/profile"],
    ["Dashboard", `/classes/${chem.id}`],
    ["Dashboard with missing work", `/classes/${earth.id}`],
    ["Overview", `/classes/${chem.id}/overview`],
    ["a lab's page", `/classes/${chem.id}/labs/${chem.labs.gasLab}`],
    ["a practice's periods", `/classes/${chem.id}/practice/${chem.practice.molesPractice}?tab=periods`],
    ["Class settings", `/classes/${chem.id}/settings`],
    ["a practice's settings", `/classes/${chem.id}/practice/${chem.practice.molesPractice}?tab=settings`],
    ["a draft practice's periods", `/classes/${earth.id}/practice/${earth.practice.rocksQuiz}?tab=periods`],
  ],
  student: [
    ["Home", "/"],
    ["a class", `/classes/${chem.id}`],
    ["Unit work", `/classes/${chem.id}/work`],
  ],
} as const;

/** Notes everything on screen that moves up or down by 4 px or more, from the start of the page. */
const watchJumps = (page: Page) =>
  page.addInitScript(() => {
    const jumps: string[] = ((window as unknown as { __jumps: string[] }).__jumps = []);
    type Shift = PerformanceEntry & { sources: { node: Node | null; currentRect: DOMRect; previousRect: DOMRect }[] };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Shift[])
        for (const s of e.sources) {
          const dy = Math.round(s.currentRect.top - s.previousRect.top);
          if (Math.abs(dy) >= 4) {
            // What has no text is named by its tag and place, so a failure says what moved.
            const el = s.node instanceof Element ? s.node : s.node?.parentElement;
            const what = (s.node?.textContent ?? "").trim().slice(0, 40) || (el ? el.outerHTML.slice(0, 160) : "something already gone");
            const [was, now] = [s.previousRect, s.currentRect].map((r) => [r.left, r.top, r.width, r.height].map(Math.round).join(" "));
            jumps.push(`${dy}px: ${what} (${was} → ${now})`);
          }
        }
    }).observe({ type: "layout-shift", buffered: true });
  });

async function holdsStill(page: Page, context: BrowserContext, url: string) {
  // Once first, so the test server has built the page.
  await page.goto(url);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await watchJumps(page);
  await page.goto(url);
  await expect(page.locator("main [data-drawing]:visible")).toHaveCount(0, { timeout: 60_000 });
  await settled(page);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { __jumps: string[] }).__jumps)).toEqual([]);
}

for (const who of ["teacher", "student"] as const)
  test.describe(who, () => {
    test.use({ storageState: authFile(who), viewport: { width: 1280, height: 2400 } });
    for (const [name, url] of PAGES[who])
      test(`${name}: nothing moves while the page wakes up on a slow computer`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "only Chromium reports page jumps and can be slowed down");
        test.setTimeout(120_000);
        await holdsStill(page, context, url);
      });
  });

// Teacher Home's "Today" depends on the day: with no bell times, every class
// shows on a weekday and none at a weekend. Both, whatever day this runs. The
// day is a past one, so the sign-in hasn't run out.
const lastDay = (weekday: number) => {
  const d = new Date();
  d.setDate(d.getDate() - (((d.getDay() - weekday + 7) % 7) || 7));
  d.setHours(12, 0, 0, 0);
  return d;
};
test.describe("teacher Home on any day", () => {
  for (const [day, weekday, width] of [["Saturday", 6, 1280], ["Saturday", 6, 390], ["Wednesday", 3, 1280]] as const)
    test.describe(`${width} wide`, () => {
      test.use({ storageState: authFile("teacher"), viewport: { width, height: 3000 } });
      test(`${day}: nothing moves while the page wakes up on a slow computer`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "only Chromium reports page jumps and can be slowed down");
        test.setTimeout(120_000);
        await page.clock.setFixedTime(lastDay(weekday));
        await holdsStill(page, context, "/");
        const today = page.getByTestId("home-today");
        if (day === "Saturday") await expect(today).toContainText("No classes today.");
        else await expect(today.getByTestId("today-period").first()).toBeVisible();
      });
    });
});

// Dates come in late too, and lines wrap most on a phone: a blank of the date's width holds their place (app/ui/local-time.tsx).
test.describe("phone width", () => {
  for (const [who, name, url] of [
    ["teacher", "Dashboard", `/classes/${chem.id}`],
    ["teacher", "Dashboard with missing work", `/classes/${earth.id}`],
    ["student", "Home", "/"],
  ] as const)
    test.describe(who, () => {
      test.use({ storageState: authFile(who), viewport: { width: 390, height: 3000 } });
      test(`${name}: nothing moves while the page wakes up`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "only Chromium reports page jumps and can be slowed down");
        test.setTimeout(120_000);
        await holdsStill(page, context, url);
      });
    });
});

test.describe("a page that never wakes up", () => {
  test.use({ storageState: authFile("student") });
  test("what was held back shows after a few seconds anyway", async ({ page }) => {
    // The page's own scripts never arrive (a dropped connection).
    await page.route(/\/_next\/static\/.*\.js/, (route) => route.abort());
    await page.goto("/", { waitUntil: "commit" });
    // Not by role: that only finds what's already showing.
    const classes = page.locator('[data-tour="my-classes"] h2');
    await expect(classes).toBeAttached({ timeout: 30_000 });
    await expect(classes).toBeHidden();
    await expect(classes).toBeVisible({ timeout: 12_000 });
  });
});
