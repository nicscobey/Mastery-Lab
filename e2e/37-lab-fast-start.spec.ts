import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// A faster lab start (docs/review/lab-fast-start.md). Salty is built in a
// Web Worker while the student reads the start card, once per visit: not
// again when the lab opens, and not when the graphics step down mid-lab (that
// froze the page for seconds). The room's lighting and textures download
// during the start card too. Guided titration in a teacher's Preview, with
// the test hooks (?dev=1: window.__labState).

test.use({
  storageState: authFile("teacher"),
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

type Builds = { count: number; worker: number; page: number };
/** Salty's 3D model is in the lab (he registers as something to click). */
const saltyInLab = (page: Page) =>
  page.evaluate(() => (window as unknown as { __labPicks: { objects: Map<string, unknown> } }).__labPicks.objects.has("salty"));
const builds = (page: Page) =>
  page.evaluate(() => (window as unknown as { __labState?: { saltyBuilds: Builds } }).__labState?.saltyBuilds ?? null);

test("Salty is built in a worker on the start card, once; the room downloads before the lab opens", async ({ page }) => {
  test.setTimeout(180_000);
  const workers: string[] = [];
  page.on("worker", (w) => workers.push(w.url()));
  const early: string[] = [];
  page.on("request", (r) => {
    if (/\/labs\/room\/(lighting|textures)\//.test(r.url())) early.push(r.url());
  });

  await page.goto("/labs/titration/lab?mode=guided&preview=1&dev=1");
  const enter = page.getByTestId("enter-lab");
  await expect(enter).toBeVisible({ timeout: 90_000 });
  // Still on the start card: Salty has been built in a worker (not on the
  // page), and the lighting and textures are on their way.
  await expect.poll(() => builds(page), { timeout: 30_000 }).toEqual({ count: 1, worker: 1, page: 0 });
  expect(workers.length).toBeGreaterThanOrEqual(1);
  await expect.poll(() => early.some((u) => u.includes("/lighting/room-gain.webp")), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => early.some((u) => u.includes("/textures/")), { timeout: 30_000 }).toBe(true);

  await enter.click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 120_000 });
  // Opening the lab didn't build him again.
  expect(await builds(page)).toEqual({ count: 1, worker: 1, page: 0 });
  await start.click();
  // He's there and talking.
  await expect.poll(() => saltyInLab(page), { timeout: 30_000 }).toBe(true);
  await expect(page.getByTestId("salty-bubble")).toBeVisible({ timeout: 30_000 });

  // Graphics down to Low (as the automatic step-down does): his shape is kept, not rebuilt.
  await page.getByTestId("menu").click();
  await page.getByTestId("graphics").selectOption("low");
  await page.waitForTimeout(1500);
  expect(await builds(page)).toEqual({ count: 1, worker: 1, page: 0 });
  expect(await saltyInLab(page)).toBe(true);
});

test("free play doesn't build Salty at all", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/labs/titration/lab?mode=free&preview=1&dev=1");
  await expect(page.getByTestId("enter-free-play")).toBeVisible({ timeout: 90_000 });
  await page.getByTestId("enter-free-play").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  expect(await builds(page)).toEqual({ count: 0, worker: 0, page: 0 });
});

const quality = (page: Page) => page.evaluate(() => (window as unknown as { __labState: { quality: string } }).__labState.quality);

/** What the speed test on the start card (shell/stage/speed-check.ts) finds: graphics that take this long for each try. */
const graphicsTake = (page: Page, ms: number) =>
  page.addInitScript((ms) => {
    Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 });
    Object.defineProperty(navigator, "deviceMemory", { get: () => 8 });
    if (window.localStorage.getItem("lab.graphics") === null) window.localStorage.setItem("lab.graphics", "auto");
    const gl = WebGL2RenderingContext.prototype;
    const asked = new WeakMap<WebGLSync, number>();
    const w = window as unknown as { __speedTests: number };
    w.__speedTests = 0;
    const fence = gl.fenceSync;
    gl.fenceSync = function (...a) {
      const sync = fence.apply(this, a);
      if (sync) asked.set(sync, performance.now());
      w.__speedTests += 1;
      return sync;
    };
    gl.getSyncParameter = function (sync) {
      return performance.now() - (asked.get(sync) ?? 0) >= ms ? this.SIGNALED : this.UNSIGNALED;
    };
  }, ms);

test("graphics that are clearly too slow: Auto opens the bright room on Low, and never sets it up on Medium first", async ({ page }) => {
  test.setTimeout(240_000);
  await graphicsTake(page, 40);
  await page.goto("/labs/titration/lab?mode=guided&preview=1&dev=1");
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 90_000 });
  await expect.poll(() => quality(page), { timeout: 20_000 }).toBe("low");
  // Only a guess, so it isn't kept for the next lab.
  expect(await page.evaluate(() => window.localStorage.getItem("lab.graphics.auto"))).toBeNull();
  await page.getByTestId("enter-lab").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 180_000 });
  expect(await quality(page)).toBe("low");
});

test("a level the student chose isn't tested, and stays", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => window.localStorage.setItem("lab.graphics", "medium"));
  await graphicsTake(page, 40);
  await page.goto("/labs/titration/lab?mode=guided&preview=1&dev=1");
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { __speedTests: number }).__speedTests)).toBe(0);
  expect(await quality(page)).toBe("medium");
});

test("Auto picks its graphics behind the loading card, builds Salty once, and remembers the level", async ({ page }) => {
  test.setTimeout(240_000);
  // The speed test on the start card finds nothing wrong: this is about finding out as the lab opens.
  await graphicsTake(page, 0);
  await page.addInitScript(() => {
    // A computer Auto thinks well of (graphicsTake gives it 8 cores), that then draws 15 frames a second.
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => next(() => void setTimeout(() => f(performance.now()), 50));
    window.localStorage.setItem("lab.graphics", "auto");
  });
  await page.goto("/labs/titration/lab?mode=guided&preview=1&dev=1");
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 90_000 });
  expect(await quality(page)).not.toBe("low");
  await page.getByTestId("enter-lab").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 180_000 });
  expect(await quality(page)).toBe("low");
  expect(await builds(page)).toEqual({ count: 1, worker: 1, page: 0 });
  await page.getByTestId("lab-start").click();
  await expect.poll(() => saltyInLab(page), { timeout: 30_000 }).toBe(true);
  // The next lab starts there.
  await page.reload();
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 90_000 });
  expect(await quality(page)).toBe("low");
});

test("a level the student chose stays, however slow; the sound is made ready before Start, unless the radio is off", async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => next(() => void setTimeout(() => f(performance.now()), 50));
    window.localStorage.setItem("lab.graphics", "medium");
    const w = window as unknown as { __soundAsked: number };
    w.__soundAsked = 0;
    const ask = MediaDevices.prototype.enumerateDevices;
    MediaDevices.prototype.enumerateDevices = function () {
      w.__soundAsked += 1;
      return ask.call(this);
    };
  });
  const asked = () => page.evaluate(() => (window as unknown as { __soundAsked: number }).__soundAsked);
  await page.goto("/labs/titration/lab?mode=guided&preview=1&dev=1");
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 90_000 });
  await expect.poll(asked).toBeGreaterThan(0);
  await page.getByTestId("enter-lab").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 180_000 });
  expect(await quality(page)).toBe("medium");
  await page.evaluate(() => window.localStorage.setItem("lab.radio", "off"));
  await page.goto("/labs/titration/lab?mode=guided&preview=1&dev=1");
  await expect(page.getByTestId("enter-lab")).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1000);
  expect(await asked()).toBe(0);
});
