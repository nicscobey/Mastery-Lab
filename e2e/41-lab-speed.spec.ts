import { expect, test } from "@playwright/test";
import { FIRST_VERSIONS } from "../lib/labs/first-versions";
import { authFile } from "./seed-data";

// A speed check for every lab (docs/labs/unified-lab-ux.md: load time and
// frame rate, aiming for 30+ frames a second): from Enter the lab to Start
// ready, the longest freeze in the first 8 seconds after Start, and the
// frame rate after that. Each number is written on the test (Playwright's
// report, "annotations"), for the review doc. The limits are loose, to catch
// a lab that got much slower, not to grade this computer: a busy machine
// makes them fail (then rerun when it's quiet).

const LABS = ["titration", "density", ...FIRST_VERSIONS.map((l) => l.id)];
/** Enter → Start ready (the test server builds pages as they're first opened, so it's slower than the real site). */
const LOAD_LIMIT_MS = 60_000;
const FREEZE_LIMIT_MS = 1500;
const FPS_FLOOR = 30;

test.use({
  storageState: authFile("teacher"),
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
  viewport: { width: 1280, height: 800 },
});

for (const slug of LABS) {
  test(`${slug}: loads, starts without a long freeze, and draws 30+ frames a second`, async ({ page }, info) => {
    test.setTimeout(300_000);
    // Once first, so the test server has built the page (its first build isn't the lab's speed).
    await page.goto(`/labs/${slug}/lab?mode=guided&preview=1`);
    await page.getByTestId("enter-lab").click();
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 180_000 });

    await page.goto(`/labs/${slug}/lab?mode=guided&preview=1`);
    await page.evaluate(() => {
      const w = window as unknown as { __longest: number };
      w.__longest = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.__longest = Math.max(w.__longest, e.duration);
      }).observe({ type: "longtask" });
    });
    const entered = Date.now();
    await page.getByTestId("enter-lab").click();
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
    const loadMs = Date.now() - entered;

    await page.evaluate(() => ((window as unknown as { __longest: number }).__longest = 0));
    await page.getByTestId("lab-start").click();
    await page.waitForTimeout(8000);
    const freezeMs = await page.evaluate(() => (window as unknown as { __longest: number }).__longest);
    const fps = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          let frames = 0;
          const t0 = performance.now();
          const tick = (t: number) => {
            frames += 1;
            if (t - t0 < 3000) requestAnimationFrame(tick);
            else done((frames * 1000) / (t - t0));
          };
          requestAnimationFrame(tick);
        }),
    );

    info.annotations.push({ type: "speed", description: `${slug}: load ${(loadMs / 1000).toFixed(1)} s, longest freeze ${Math.round(freezeMs)} ms, ${fps.toFixed(0)} fps` });
    console.log(`speed: ${slug}: load ${(loadMs / 1000).toFixed(1)} s, longest freeze after Start ${Math.round(freezeMs)} ms, ${fps.toFixed(0)} fps`);
    expect(loadMs, "Enter → Start ready").toBeLessThan(LOAD_LIMIT_MS);
    expect(freezeMs, "longest freeze after Start").toBeLessThan(FREEZE_LIMIT_MS);
    expect(fps, "frames a second").toBeGreaterThanOrEqual(FPS_FLOOR);
  });
}
