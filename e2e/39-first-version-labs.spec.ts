import { expect, test, type Page } from "@playwright/test";
import { FIRST_VERSIONS } from "../lib/labs/first-versions";
import { authFile } from "./seed-data";

// Every first version (lib/labs/first-versions.ts) opens inside STEMwise as a
// teacher's preview: the start card, the 3D bench, Salty, the note that
// nothing is saved, the notebook, and Leave lab, with no errors. The full
// list every lab must pass (e2e/39-every-lab.spec.ts) needs saving, which
// these don't have yet.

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

for (const lab of FIRST_VERSIONS) {
  test(`${lab.id}: opens as a preview, guided and free play, with no errors`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await enter(page, lab.id, "guided");
    await expect(page.getByTestId("salty-line")).not.toBeEmpty();
    await page.getByTestId("lab-3d").focus();
    await page.keyboard.press("n");
    await expect(page.getByTestId("notebook")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/master/i);
    await page.keyboard.press("n");
    await expect(page.getByTestId("notebook")).toHaveCount(0);

    await page.getByTestId("menu").click();
    await page.getByTestId("leave-lab").click();
    await page.getByTestId("leave-yes").click();
    await expect(page.getByTestId("lab-briefing")).toBeVisible();
    await page.getByTestId("back-to-lab-page").click();
    await expect(page).toHaveURL(new RegExp(`/labs/${lab.id}$`));

    await enter(page, lab.id, "free");
    expect(errors).toEqual([]);
  });
}
