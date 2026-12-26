import { expect, test, type Page } from "@playwright/test";
import { FIRST_VERSIONS } from "../lib/labs/first-versions";
import { authFile } from "./seed-data";

// Every first version (lib/labs/first-versions.ts) opens inside STEMwise as a
// teacher's preview, and passes the checks of e2e/39-every-lab.spec.ts that
// don't need saving or goggles: the start card, Salty, look-around, the radio,
// the notebook, the controls, Leave lab, free play and phone width, with no
// errors. Saving, wrong moves and finishing join that file when a lab does.

test.use({
  storageState: authFile("teacher"),
  // The 3D labs need the GPU (as e2e/30).
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

async function enter(page: Page, id: string, mode: "guided" | "free") {
  await page.goto(`/labs/${id}/lab?mode=${mode}&preview=1`);
  await expect(page.getByTestId("lab-briefing")).toBeVisible();
  await page.getByTestId(mode === "guided" ? "enter-lab" : "enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
  await expect(page.getByTestId("lab-3d").locator("canvas").first()).toBeVisible();
  await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");
}

/** The lab's canvas, as pixels (to see that the view moved). */
const pixels = (page: Page) => page.evaluate(() => (document.querySelector('[data-testid="lab-3d"] canvas') as HTMLCanvasElement).toDataURL("image/png"));

for (const lab of FIRST_VERSIONS) {
  test.describe(`first version: ${lab.id}`, () => {
    test("start card, Salty, look-around, notebook, Menu and Leave lab", async ({ page }) => {
      test.setTimeout(240_000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await enter(page, lab.id, "guided");
      await expect(page.getByTestId("salty-panel")).toBeVisible();
      await expect(page.getByTestId("salty-line")).not.toBeEmpty();

      const bench = page.getByTestId("lab-3d");
      await bench.focus();
      const before = await pixels(page);
      for (let i = 0; i < 6; i += 1) await page.keyboard.press("ArrowLeft");
      await expect.poll(() => pixels(page), { timeout: 10_000 }).not.toBe(before);
      await page.keyboard.press("0");

      await page.keyboard.press("n");
      await expect(page.getByTestId("notebook")).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/master/i);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("notebook")).toHaveCount(0);

      await page.getByTestId("menu").click();
      const radio = page.getByTestId("radio");
      const stations = await radio.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter((v) => v !== "off"));
      expect(stations.length).toBeGreaterThan(0);
      await radio.selectOption(stations[0]);
      await expect(radio).toHaveValue(stations[0]);
      await radio.selectOption("off");
      await page.getByTestId("menu-controls").click();
      await expect(page.getByTestId("controls-help")).toBeVisible();
      await page.getByTestId("controls-help-close").click();

      // Leave lab asks first, then goes back to the lab's page.
      await page.getByTestId("menu").click();
      await page.getByTestId("leave-lab").click();
      await expect(page.getByTestId("leave-confirm")).toBeVisible();
      await page.getByTestId("leave-yes").click();
      await expect(page).toHaveURL(new RegExp(`/labs/${lab.id}$`));
      expect(errors).toEqual([]);
    });

    test("free play, at phone width: Salty's room, the Menu and the bench fit", async ({ page }) => {
      test.setTimeout(240_000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width: 390, height: 844 });
      await enter(page, lab.id, "free");
      const menu = await page.getByTestId("menu").boundingBox();
      expect(menu).not.toBeNull();
      expect(menu!.x).toBeGreaterThanOrEqual(0);
      expect(menu!.x + menu!.width).toBeLessThanOrEqual(390 + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

      await enter(page, lab.id, "guided");
      const salty = await page.getByTestId("salty-panel").boundingBox();
      const top = await page.getByTestId("menu").boundingBox();
      expect(salty!.x).toBeGreaterThanOrEqual(0);
      expect(salty!.x + salty!.width).toBeLessThanOrEqual(390 + 1);
      expect(top!.y + top!.height).toBeLessThan(salty!.y);
      expect(errors).toEqual([]);
    });
  });
}
