import { expect, test } from "@playwright/test";
import { authFile } from "./seed-data";

// Lessons in Safari's engine: both open, draw, and take an answer, on a
// computer and at a phone's width. The rest is in 99-lessons.spec.ts.
test.use({ storageState: authFile("teacher") });

for (const [name, size] of [
  ["a computer", { width: 1280, height: 800 }],
  ["a phone", { width: 390, height: 700 }],
] as const) {
  test(`both lessons play on ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const id of ["lesson-mole-ratios", "lesson-balancing-equations"]) {
      await page.goto(`/labs/${id}/lab?mode=guided&preview=1`);
      const stage = page.getByTestId("lesson-player").locator("#stage");
      await expect(stage.locator("h2").first()).toBeVisible();
      expect(await stage.evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThanOrEqual(0);
    }
    await page.getByTestId("lesson-player").locator("#stage .next").click();
    await expect(page.getByTestId("lesson-player").locator("#stage h2")).toContainText("every atom gets used");
    expect(errors).toEqual([]);
  });
}
