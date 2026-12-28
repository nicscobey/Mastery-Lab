import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// Every lab shows its picture on every graphics level. The hologram labs
// once opened on a black screen on Medium and High: everything ran, at 60
// frames a second, but nothing was drawn. Only the picture itself tells.

const BRIGHT_ROOM = ["titration", "density", "stoichiometry"];
const HOLOGRAM_TABLE = ["atomic-structure", "molecular-polarity", "mole-conversions", "balancing-equations", "ionic-equations", "activity-series", "gas-laws", "redox"];
const LEVELS = ["low", "medium", "high"] as const;

test.use({
  storageState: authFile("teacher"),
  // The 3D labs need the GPU (as e2e/30).
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

/** Colors: the plainest lab (titration on Low) shows 344. With the black screen it was 35, from Salty's small portrait. */
const PICTURE = 150;

/** How many different colors the lab's picture has, seen small. */
const picture = (page: Page) =>
  page.evaluate(() => {
    const lab = document.querySelector<HTMLCanvasElement>('[data-testid="lab-3d"] canvas');
    if (!lab) return 0;
    const small = document.createElement("canvas");
    small.width = 80;
    small.height = 50;
    const ctx = small.getContext("2d")!;
    ctx.drawImage(lab, 0, 0, 80, 50);
    const px = ctx.getImageData(0, 0, 80, 50).data;
    const colors = new Set<number>();
    for (let i = 0; i < px.length; i += 4) colors.add(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3));
    return colors.size;
  });

async function open(page: Page, slug: string, mode: "guided" | "free", level: string) {
  await page.addInitScript((q) => {
    window.localStorage.setItem("lab.graphics", q);
    window.localStorage.setItem("lab.radio", "off");
  }, level);
  await page.goto(`/labs/${slug}/lab?mode=${mode}&preview=1`);
  const enter = page.getByTestId(mode === "guided" ? "enter-lab" : "enter-free-play");
  await expect(enter).toBeVisible({ timeout: 90_000 });
  await enter.click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("lab-start").click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
}

for (const slug of [...BRIGHT_ROOM, ...HOLOGRAM_TABLE])
  for (const level of LEVELS)
    test(`${slug} shows its picture on ${level}`, async ({ page }, info) => {
      test.setTimeout(240_000);
      await open(page, slug, "guided", level);
      await expect.poll(() => picture(page), { timeout: 20_000 }).toBeGreaterThan(PICTURE);
      await info.attach("picture", { body: await page.screenshot(), contentType: "image/png" });
    });

for (const level of LEVELS)
  test(`free play at the hologram table shows its picture on ${level}`, async ({ page }) => {
    test.setTimeout(240_000);
    await open(page, "redox", "free", level);
    await expect.poll(() => picture(page), { timeout: 20_000 }).toBeGreaterThan(PICTURE);
  });
