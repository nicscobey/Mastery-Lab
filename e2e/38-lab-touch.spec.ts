import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// Looking around with a finger. A browser takes a finger drag for a scroll
// partway, and cancels it, unless the canvas says the finger is the lab's
// (touch-action); and a drag that is cancelled anyway (a call comes in) must
// let go of the view. The canvas and the camera are shared, so one lab
// stands for all of them. Free play: no Salty moving in the picture.

test.use({
  storageState: authFile("teacher"),
  // The 3D labs need the GPU (as e2e/30).
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
  viewport: { width: 844, height: 390 },
  hasTouch: true,
  isMobile: true,
});

type Seen = Record<"pointerdown" | "pointermove" | "pointerup" | "pointercancel", number>;

async function openBench(page: Page) {
  await page.goto("/labs/density/lab?mode=free&preview=1");
  await page.getByTestId("enter-free-play").tap();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 120_000 });
  await start.tap();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const seen: Record<string, number> = { pointerdown: 0, pointermove: 0, pointerup: 0, pointercancel: 0 };
    (window as unknown as { __seen: object }).__seen = seen;
    for (const type of Object.keys(seen)) window.addEventListener(type, () => (seen[type] += 1), true);
  });
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: Seen }).__seen);

/** One finger, from the middle of the window band, in small steps. */
async function drag(page: Page, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const from = { x: 420, y: 150 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= 12; i += 1) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (dx * i) / 12, y: from.y + (dy * i) / 12 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test("a finger drag looks around to its end: the browser doesn't take it for a scroll", async ({ page }) => {
  test.setTimeout(240_000);
  await openBench(page);
  await drag(page, 0, 120);
  await drag(page, 150, 0);
  const s = await seen(page);
  expect(s.pointercancel).toBe(0);
  expect(s.pointerup).toBe(2);
  expect(s.pointermove).toBeGreaterThanOrEqual(12);
  // Everything a finger can touch in the 3D view leaves drags to the lab.
  expect(await page.getByTestId("lab-3d").locator("canvas").first().evaluate((c) => {
    for (let e: Element | null = c; e; e = e.parentElement) if (getComputedStyle(e).touchAction === "none") return true;
    return false;
  })).toBe(true);
});

test("a cancelled drag lets go: moving afterwards doesn't turn the view", async ({ page }) => {
  test.setTimeout(240_000);
  await openBench(page);
  // A strip of the wall behind the bench: still, unless the view turns.
  const strip = () =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="lab-3d"] canvas')!;
      const small = document.createElement("canvas");
      small.width = 64;
      small.height = 8;
      const ctx = small.getContext("2d")!;
      ctx.drawImage(canvas, 0, canvas.height * 0.1, canvas.width, canvas.height * 0.2, 0, 0, 64, 8);
      return Array.from(ctx.getImageData(0, 0, 64, 8).data);
    });
  const difference = (a: number[], b: number[]) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
  const send = (type: string, x: number) =>
    page.evaluate(
      ([t, cx]) => {
        const canvas = document.querySelector('[data-testid="lab-3d"] canvas')!;
        canvas.dispatchEvent(new PointerEvent(t as string, { bubbles: true, pointerId: 7, pointerType: "touch", clientX: cx as number, clientY: 150 }));
      },
      [type, x] as const,
    );
  await send("pointerdown", 420);
  await send("pointercancel", 420);
  const before = await strip();
  await send("pointermove", 620);
  await page.waitForTimeout(1500);
  const still = difference(before, await strip());
  // The same move with the finger down does turn it (so the check can fail).
  await send("pointerdown", 420);
  await send("pointermove", 620);
  await page.waitForTimeout(1500);
  const turned = difference(before, await strip());
  await send("pointerup", 620);
  expect(turned).toBeGreaterThan(2);
  expect(still).toBeLessThan(turned / 4);
});
