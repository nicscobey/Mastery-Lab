import { expect, test, type Page } from "@playwright/test";
import type { AttemptRecord } from "@/lib/labs/titration/attempt";
import { SALTY_SCRIPT } from "@/lib/labs/titration/salty-script";
import { authFile, seed } from "./seed-data";

// The unified lab controls (docs/labs/unified-lab-ux.md), in titration: the
// reading box beside the burette, live-only bottom controls, automatic
// swirling, "All changes saved", and the layout at phone width.

test.use({
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

type LabState = { reading: number; view: string; swirling: boolean; opening: number; attempt: AttemptRecord };
const labState = (page: Page) => page.evaluate(() => (window as unknown as { __labState: LabState }).__labState);
const stepIndex = (id: string) => {
  const i = SALTY_SCRIPT.steps.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`No step ${id}`);
  return i;
};

async function openGuided(page: Page) {
  await page.goto("/labs/titration/lab?preview=1&dev=1");
  await page.getByTestId("enter-lab").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  // The test panel covers the lab; it's for jumping only.
  await page.getByTestId("toggle-panel").click();
}
const jump = async (page: Page, id: string) => {
  await page.getByTestId("toggle-panel").click();
  await page.getByTestId("jump-select").selectOption(String(stepIndex(id)));
  await page.getByTestId("jump-go").click();
  await page.getByTestId("toggle-panel").click();
};

test.describe("teacher preview", () => {
  test.use({ storageState: authFile("teacher") });

  test("a reading is recorded in the box beside the burette, then back to the bench", async ({ page }) => {
    test.setTimeout(240_000);
    await openGuided(page);
    await jump(page, "look-1");
    // Clicking the burette: its close-up, and the box for the rough trial's initial reading.
    await page.evaluate(() => (window as unknown as { __labPicks: { activate(id: string): void } }).__labPicks.activate("burette"));
    const box = page.getByTestId("reading-box");
    await expect(box).toBeVisible();
    await expect(box).toContainText("Rough trial: initial reading");
    await expect(page.getByTestId("salty-bubble")).toContainText(/meniscus/);
    // Beside the burette: right of the middle of the screen, and all of it on screen.
    await expect.poll(async () => (await box.boundingBox())!.x).toBeGreaterThan(640);
    const b = (await box.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(1280);
    expect(b.y).toBeGreaterThanOrEqual(0);
    // A bad entry says what to type.
    const input = page.getByTestId("reading-box-input");
    await expect(input).toBeFocused();
    await input.fill("twelve");
    await input.press("Enter");
    await expect(box).toContainText("Type a reading from 0.00 to 50.00 mL");
    // The reading itself: recorded, and the camera goes back to the bench.
    const reading = (await labState(page)).reading.toFixed(2);
    await input.fill(reading);
    await input.press("Enter");
    await expect(box).toBeHidden();
    await expect.poll(async () => (await labState(page)).view).toBe("overview");
    const rough = (await labState(page)).attempt.trials.find((t) => t.trial === 1);
    expect(rough?.initialReadingML?.toFixed(2)).toBe(reading);
    // Salty moves on: the reading's done.
    await expect(page.getByTestId("salty-bubble")).toContainText(/That's right/);
  });

  test("only the controls that work now; swirling starts and stops by itself", async ({ page }) => {
    test.setTimeout(240_000);
    await openGuided(page);
    // The welcome: nothing to do at the bottom yet.
    await expect(page.getByTestId("live-controls")).toHaveCount(0);
    await expect(page.getByTestId("swirl")).toHaveCount(0);
    // Draining the rough trial's burette: the stopcock, and no New trial yet.
    await jump(page, "drain-1");
    await expect(page.getByTestId("stopcock")).toBeVisible();
    await expect(page.getByTestId("close-stopcock")).toHaveCount(0);
    await expect(page.getByTestId("new-trial")).toHaveCount(0);
    // An accurate trial's fresh start: New trial.
    await jump(page, "fresh-2");
    await expect(page.getByTestId("new-trial")).toBeVisible();
    // Titrating: open the stopcock and the flask swirls; close it and it stops a moment later.
    await jump(page, "titrate-2");
    await page.evaluate(() => (window as unknown as { __labAct: { open(v: number): void } }).__labAct.open(0.3));
    await expect(page.getByTestId("close-stopcock")).toBeVisible();
    await expect.poll(async () => (await labState(page)).swirling).toBe(true);
    await page.getByTestId("close-stopcock").click();
    expect((await labState(page)).opening).toBe(0);
    await expect.poll(async () => (await labState(page)).swirling, { timeout: 5000 }).toBe(false);
  });

  test("at phone width, everything fits and nothing overlaps", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await openGuided(page);
    await jump(page, "drain-1");
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fits).toBe(true);
    const boxes = {
      menu: (await page.getByTestId("menu").boundingBox())!,
      tracker: (await page.getByTestId("objective-tracker").boundingBox())!,
      salty: (await page.getByTestId("salty-bubble").boundingBox())!,
      controls: (await page.getByTestId("live-controls").boundingBox())!,
    };
    for (const [name, r] of Object.entries(boxes)) {
      expect(r.x, `${name} left`).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width, `${name} right`).toBeLessThanOrEqual(390);
      expect(r.y + r.height, `${name} bottom`).toBeLessThanOrEqual(844);
    }
    const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart(boxes.menu, boxes.tracker), "menu and tracker").toBe(true);
    expect(apart(boxes.controls, boxes.salty), "controls and Salty").toBe(true);
    // The controls stack above Salty's bubble.
    expect(boxes.controls.y + boxes.controls.height).toBeLessThanOrEqual(boxes.salty.y);
  });
});

// Lena, not the usual student: spec 12 checks the usual student's lab attempts, and the specs run side by side.
test.describe("student", () => {
  test.use({ storageState: authFile("lena") });

  test("saving shows: All changes saved; Hand in isn't offered before the work is done", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(`/labs/titration/lab?mode=guided&assignment=${seed.chem.labs.gasLabP3}`);
    await page.getByTestId("enter-lab").click();
    const start = page.getByTestId("lab-start");
    await expect(start).toBeEnabled({ timeout: 90_000 });
    await start.click();
    await expect(page.getByTestId("save-status")).toHaveText(/All changes saved/);
    await expect(page.getByTestId("save-note")).toHaveCount(0);
    await expect(page.getByTestId("hand-in-open")).toHaveCount(0);
    // Leave lab is in the Menu, and says the work is saved.
    await page.getByTestId("menu").click();
    await page.getByTestId("leave-lab").click();
    await expect(page.getByTestId("leave-confirm")).toContainText("Your progress is saved.");
  });
});
