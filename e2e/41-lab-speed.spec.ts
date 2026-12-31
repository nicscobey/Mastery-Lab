import { expect, test } from "@playwright/test";
import { FIRST_VERSIONS } from "../lib/labs/first-versions";
import { authFile } from "./seed-data";

// A speed check for every lab (docs/labs/unified-lab-ux.md: load time and
// frame rate, aiming for 30+ frames a second): from Enter the lab to Start
// ready, the longest freeze in the first 8 seconds after Start, and the
// frame rate and the pieces drawn in each frame after that. Each number is written on the test (Playwright's
// report, "annotations"), for the review doc. The limits are loose, to catch
// a lab that got much slower, not to grade this computer: a busy machine
// makes them fail (then rerun when it's quiet).

const LABS = ["titration", "density", "unlabeled-jar", ...FIRST_VERSIONS.map((l) => l.id)];
/** Enter → Start ready (the test server builds pages as they're first opened, so it's slower than the real site). */
const LOAD_LIMIT_MS = 60_000;
const FREEZE_LIMIT_MS = 1500;
const FPS_FLOOR = 30;
/**
 * Pieces handed to the graphics card for one frame (each thing in view is
 * drawn again for shadows). Titration, the most, was 716 on Low before the room's pieces
 * were joined, and 380 after (docs/review/lab-efficiency.md). Unlike the
 * times, this doesn't depend on how busy the computer is.
 */
const PIECES_LIMIT = 500;

test.use({
  storageState: authFile("teacher"),
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
  viewport: { width: 1280, height: 800 },
});

for (const slug of LABS) {
  test(`${slug}: loads, starts without a long freeze, and draws 30+ frames a second`, async ({ page }, info) => {
    test.setTimeout(300_000);
    await page.addInitScript(() => {
      // Low, the same on every computer, so the pieces can be compared.
      window.localStorage.setItem("lab.graphics", "low");
      const w = window as unknown as { __pieces: number };
      w.__pieces = 0;
      const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
        const draw = gl[name];
        gl[name] = function (this: unknown, ...a: unknown[]) {
          w.__pieces += 1;
          return draw.apply(this, a);
        };
      }
    });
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
    const { fps, pieces } = await page.evaluate(
      () =>
        new Promise<{ fps: number; pieces: number }>((done) => {
          const w = window as unknown as { __pieces: number };
          const from = w.__pieces;
          let frames = 0;
          const t0 = performance.now();
          const tick = (t: number) => {
            frames += 1;
            if (t - t0 < 3000) requestAnimationFrame(tick);
            else done({ fps: (frames * 1000) / (t - t0), pieces: Math.round((w.__pieces - from) / frames) });
          };
          requestAnimationFrame(tick);
        }),
    );

    info.annotations.push({ type: "speed", description: `${slug}: load ${(loadMs / 1000).toFixed(1)} s, longest freeze ${Math.round(freezeMs)} ms, ${fps.toFixed(0)} fps, ${pieces} pieces a frame` });
    console.log(`speed: ${slug}: load ${(loadMs / 1000).toFixed(1)} s, longest freeze after Start ${Math.round(freezeMs)} ms, ${fps.toFixed(0)} fps, ${pieces} pieces a frame`);
    expect(loadMs, "Enter → Start ready").toBeLessThan(LOAD_LIMIT_MS);
    expect(freezeMs, "longest freeze after Start").toBeLessThan(FREEZE_LIMIT_MS);
    expect(fps, "frames a second").toBeGreaterThanOrEqual(FPS_FLOOR);
    expect(pieces, "pieces drawn in a frame").toBeLessThan(PIECES_LIMIT);
  });
}

// On Medium these two draw three quarters of the dots each way, and build the
// full-size picture from the last frames (docs/review/fewer-dots.md). The
// picture has to stay the one that drawing every dot gives.
for (const slug of ["titration", "density"]) {
  test(`${slug} on Medium: fewer dots drawn, the same picture`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.addInitScript(() => {
      window.localStorage.setItem("lab.graphics", "medium");
      window.localStorage.setItem("lab.radio", "off");
      const w = window as unknown as { __widths: Set<number> };
      w.__widths = new Set();
      const viewport = WebGL2RenderingContext.prototype.viewport;
      WebGL2RenderingContext.prototype.viewport = function (x, y, width, height) {
        w.__widths.add(width);
        return viewport.call(this, x, y, width, height);
      };
    });
    const draw = async (dots: string) => {
      await page.goto(`/labs/${slug}/lab?mode=guided&preview=1&dev=1${dots}`);
      await page.getByTestId("enter-lab").click();
      await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 180_000 });
      await page.getByTestId("lab-start").click();
      // The same view both times, to one side of Salty, who's never still.
      await page.evaluate(() => {
        (window as unknown as { __labCam: unknown }).__labCam = { pos: [0.55, 0.5, 1.1], target: [0.45, 0.25, 0] };
      });
      await page.waitForTimeout(6000);
      const canvas = page.getByTestId("lab-3d").locator("canvas").first();
      const shot = (await canvas.evaluate((c: HTMLCanvasElement) => new Promise<number[]>((done) => {
        requestAnimationFrame(() => {
          const small = Object.assign(document.createElement("canvas"), { width: 96, height: 60 });
          const x = small.getContext("2d")!;
          x.drawImage(c, 0, 0, 96, 60);
          done([...x.getImageData(0, 0, 96, 60).data].filter((_, i) => i % 4 !== 3));
        });
      })));
      const share = await canvas.evaluate((c: HTMLCanvasElement) => (window as unknown as { __widths: Set<number> }).__widths.has(Math.round(c.width * 0.75)));
      return { shot, share };
    };
    const every = await draw("&dots=all");
    const fewer = await draw("");
    expect(every.share, "every dot drawn with ?dots=all").toBe(false);
    expect(fewer.share, "three quarters of the dots each way").toBe(true);
    const bright = fewer.shot.reduce((a, b) => a + b, 0) / fewer.shot.length;
    expect(bright).toBeGreaterThan(60);
    const apart = fewer.shot.reduce((sum, v, i) => sum + Math.abs(v - every.shot[i]), 0) / fewer.shot.length;
    test.info().annotations.push({ type: "apart", description: `${apart.toFixed(2)} of 255` });
    expect(apart).toBeLessThan(5);
  });
}
