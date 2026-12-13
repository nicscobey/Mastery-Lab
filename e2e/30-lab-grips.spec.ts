import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { authFile, screenshotDir } from "./seed-data";

// The titration lab's visual check of every tool in the hand (docs/labs/
// lab-framework.md §9): each grip at the key moments of its action, from the
// lab's camera views and angles that show the grip. The hand is held still
// with the lab's test hooks (__labAction holds an action at a moment;
// __labCam fixes the camera), so each picture is the same every run. The
// fit itself is measured in lib/labs/titration/test/hand-fit.test.ts and
// dropper-grip.test.ts; these pictures are for a person to look at:
// e2e/screenshots/lab-dropper/<moment>-<view>.png (adding indicator, every
// view) and e2e/screenshots/lab-grips/<tool>-<moment>-<view>.png.
const dir = path.join(screenshotDir, "lab-dropper");
mkdirSync(dir, { recursive: true });
const gripsDir = path.join(screenshotDir, "lab-grips");
mkdirSync(gripsDir, { recursive: true });

const MOMENTS: [string, number][] = [
  ["1-pick-up", 0.75],
  ["2-lifted", 1.0],
  ["3-coming-in", 1.6],
  ["4-over-flask", 1.9],
  ["5-squeeze", 2.07],
  ["6-put-down", 3.5],
];
// The lab's views (lab-canvas.tsx, viewFor), two angles on the grip, and
// close-ups at the bottles and at the flask.
// The computer view faces the screen, away from the bench: no hand there.
const VIEWS: [string, { pos: number[]; target: number[] }][] = [
  ["bench", { pos: [0.02, 0.66, 1.92], target: [0.02, 0.3, -0.08] }],
  ["indicators", { pos: [0.19, 0.15, 0.6], target: [0.17, 0.07, 0.2] }],
  ["titrate", { pos: [0.0, 0.27, 0.6], target: [-0.02, 0.15, 0] }],
  ["flask", { pos: [-0.04, 0.22, 0.5], target: [0, 0.107, 0] }],
  ["burette", { pos: [0, 0.3, 0.17], target: [0, 0.3, 0] }],
  ["grip-right", { pos: [0.42, 0.3, 0.16], target: [0.03, 0.24, 0.04] }],
  ["grip-front", { pos: [0.05, 0.33, 0.42], target: [0.02, 0.24, 0.03] }],
  ["close-at-bottles", { pos: [0.16, 0.17, 0.42], target: [0.13, 0.09, 0.2] }],
  ["close-at-flask", { pos: [0.08, 0.27, 0.3], target: [0.01, 0.22, 0.03] }],
];

test.use({
  storageState: authFile("teacher"),
  // The 3D lab needs the GPU: the default headless shell draws in software,
  // too slowly for the lab to finish loading.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

test("adding indicator: the dropper sits in the hand at every moment, from every view", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/labs/titration/lab?mode=free&preview=1");
  await page.getByTestId("enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  const canvas = page.getByTestId("lab-3d").locator("canvas").first();
  await expect(canvas).toBeVisible();

  for (const [moment, at] of MOMENTS) {
    await page.evaluate(([at]) => {
      (window as unknown as { __labAction?: unknown }).__labAction = { kind: "indicator", indicator: "phenolphthalein", at };
    }, [at] as const);
    for (const [view, cam] of VIEWS) {
      await page.evaluate((cam) => {
        (window as unknown as { __labCam?: unknown }).__labCam = cam;
      }, cam);
      // The camera eases to a new view.
      await page.waitForTimeout(1500);
      await canvas.screenshot({ path: path.join(dir, `${moment}-${view}.png`) });
    }
  }
});

/** The other tools carried in a bench action: their grip's key moments (seconds into the action). */
const CARRIED: { kind: string; tool: string; moments: [string, number][] }[] = [
  { kind: "goggles", tool: "goggles", moments: [["1-pick-up", 0.75], ["2-lifted", 1.0]] },
  { kind: "naoh", tool: "reagent-bottle", moments: [["1-pick-up", 0.8], ["2-carried", 1.55], ["3-pouring", 2.6], ["4-put-down", 4.3]] },
  { kind: "hcl", tool: "pipette", moments: [["1-in-the-acid", 1.0], ["2-carried", 2.6], ["3-delivering", 3.3]] },
];
const GRIP_VIEWS = VIEWS.filter(([v]) => ["bench", "titrate", "grip-right", "grip-front"].includes(v));

test("every tool in the hand: each grip at its key moments", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/labs/titration/lab?mode=free&preview=1");
  await page.getByTestId("enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  const canvas = page.getByTestId("lab-3d").locator("canvas").first();
  await expect(canvas).toBeVisible();
  for (const { kind, tool, moments } of CARRIED) {
    for (const [moment, at] of moments) {
      await page.evaluate(([kind, at]) => {
        (window as unknown as { __labAction?: unknown }).__labAction = { kind, at };
      }, [kind, at] as const);
      for (const [view, cam] of GRIP_VIEWS) {
        await page.evaluate((cam) => {
          (window as unknown as { __labCam?: unknown }).__labCam = cam;
        }, cam);
        await page.waitForTimeout(1500);
        await canvas.screenshot({ path: path.join(gripsDir, `${tool}-${moment}-${view}.png`) });
      }
    }
  }
});

test("the hands on the tools that stay put: the stopcock and swirling the flask", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/labs/titration/lab?mode=free&preview=1&dev=1");
  await page.getByTestId("enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  const canvas = page.getByTestId("lab-3d").locator("canvas").first();
  // Fill the burette and pipette the acid in, then open the stopcock and swirl.
  const act = (name: string, arg?: number) =>
    page.evaluate(([n, a]) => (window as unknown as { __labAct: Record<string, (x?: number) => void> }).__labAct[n](a), [name, arg] as const);
  await act("naoh");
  await page.waitForTimeout(5200);
  await act("hcl");
  await page.waitForTimeout(5200);
  await act("open", 0.06);
  await page.keyboard.press("s");
  await page.waitForTimeout(1500);
  for (const [view, cam] of GRIP_VIEWS) {
    await page.evaluate((cam) => {
      (window as unknown as { __labCam?: unknown }).__labCam = cam;
    }, cam);
    await page.waitForTimeout(1500);
    await canvas.screenshot({ path: path.join(gripsDir, `stopcock-and-swirl-${view}.png`) });
  }
  await act("open", 0);
});
