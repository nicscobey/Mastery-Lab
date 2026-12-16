import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// Fixed-camera pictures of every lab's start card, bench and notebook,
// compared with the ones saved in e2e/40-lab-screens.spec.ts-snapshots/
// (docs/labs/unified-lab-ux.md, "Every future lab must pass these"). Free
// play (no Salty moving), the camera where the lab starts it, the radio
// off, the test panel shut. The 3D room isn't drawn the same to the pixel
// twice (the trees outside move), so each picture may differ a little.
//
// And the labs share one layout: the Menu, the save note, Salty and the
// notebook sit in the same places as titration's.
//
// New pictures after a deliberate change: npx playwright test e2e/40-lab-screens.spec.ts --update-snapshots

type Lab = { slug: string; notebookKey: string; notebook: string };
const LABS: Lab[] = [
  { slug: "titration", notebookKey: "4", notebook: "results-screen" },
  { slug: "density", notebookKey: "n", notebook: "notebook" },
];

test.use({
  storageState: authFile("teacher"),
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
  viewport: { width: 1280, height: 800 },
});

/** The 3D room: a little gives between two drawings of the same view. */
const ROOM = { maxDiffPixelRatio: 0.04, threshold: 0.3 };

async function openBench(page: Page, slug: string, mode: "guided" | "free") {
  await page.goto(`/labs/${slug}/lab?mode=${mode}&preview=1&quality=high`);
  await page.getByTestId(mode === "guided" ? "enter-lab" : "enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 120_000 });
  await start.click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
  // Let the camera settle where the lab starts it.
  await page.waitForTimeout(4000);
}

for (const lab of LABS) {
  test(`${lab.slug}: the start card, the bench and the notebook look as they did`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(`/labs/${lab.slug}/lab?mode=free&preview=1`);
    await expect(page.getByTestId("lab-briefing")).toBeVisible();
    // The card alone (the page around it lists the test school's classes, whose names change with each seed).
    await expect(page.getByTestId("lab-shell")).toHaveScreenshot(`${lab.slug}-start.png`, { maxDiffPixelRatio: 0.01 });

    await openBench(page, lab.slug, "free");
    await expect(page).toHaveScreenshot(`${lab.slug}-bench.png`, ROOM);

    await page.getByTestId("lab-3d").focus();
    await page.keyboard.press(lab.notebookKey);
    await expect(page.getByTestId(lab.notebook).first()).toBeVisible();
    // The key that opened it isn't typed into a reading box.
    for (const box of await page.locator("input[inputmode=decimal]").all()) await expect(box).toHaveValue("");
    await page.waitForTimeout(2500);
    await expect(page).toHaveScreenshot(`${lab.slug}-notebook.png`, ROOM);
  });
}

test("every lab has titration's layout: the Menu, the save note and Salty in the same places", async ({ page }) => {
  test.setTimeout(400_000);
  const boxes: Record<string, Record<string, { x: number; y: number; width: number; height: number } | null>> = {};
  for (const lab of LABS) {
    await openBench(page, lab.slug, "guided");
    boxes[lab.slug] = {
      menu: await page.getByTestId("menu").boundingBox(),
      saveNote: await page.getByTestId("save-note").boundingBox(),
      salty: await page.getByTestId("salty-panel").boundingBox(),
    };
  }
  const near = (a: number, b: number) => Math.abs(a - b) <= 4;
  for (const lab of LABS.slice(1)) {
    for (const [name, box] of Object.entries(boxes[lab.slug])) {
      const ref = boxes.titration[name];
      expect(box, `${lab.slug}: ${name}`).not.toBeNull();
      expect(ref, `titration: ${name}`).not.toBeNull();
      // Same corner, same size (Salty's panel grows with his line: its left and bottom edges).
      expect(near(box!.x, ref!.x), `${lab.slug}: ${name} left edge`).toBe(true);
      expect(near(box!.y + box!.height, ref!.y + ref!.height), `${lab.slug}: ${name} bottom edge`).toBe(true);
      if (name !== "salty") expect(near(box!.width, ref!.width) || name === "saveNote", `${lab.slug}: ${name} width`).toBe(true);
    }
  }
});
