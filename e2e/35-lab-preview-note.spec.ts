import { expect, test } from "@playwright/test";
import { authFile } from "./seed-data";

// The "Preview: nothing is saved." note sits next to the lab's menu, so it
// never covers "Back to bench" (top center in a close-up). It used to sit on
// top of it, and the button couldn't be clicked.

test.use({
  storageState: authFile("teacher"),
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

test("in a preview close-up, Back to bench isn't covered by the preview note", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/labs/titration/lab?mode=free&preview=1&dev=1");
  await page.getByTestId("enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");

  // A close-up, as when the student clicks the computer.
  await page.evaluate(() => (window as unknown as { __labPicks: { activate(id: string): void } }).__labPicks.activate("computer"));
  const back = page.getByTestId("view-back");
  await expect(back).toBeVisible();

  // Nothing sits over the button's middle, and the note doesn't overlap it.
  const box = (await back.boundingBox())!;
  const onTop = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("[data-testid]")?.getAttribute("data-testid"), [box.x + box.width / 2, box.y + box.height / 2]);
  expect(onTop).toBe("view-back");
  const note = (await page.getByTestId("save-note").boundingBox())!;
  const overlaps = note.x < box.x + box.width && box.x < note.x + note.width && note.y < box.y + box.height && box.y < note.y + note.height;
  expect(overlaps).toBe(false);

  // And it works.
  await back.click();
  await expect(back).toBeHidden();
});
