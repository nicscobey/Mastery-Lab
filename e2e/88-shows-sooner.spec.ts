import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Safari draws a page that's still arriving once it has a picture of 32 by 32
// (or about 200 letters). A blank one in the root layout makes "Loading" show
// at once (docs/review/safari-shows-sooner.md). Here: it's sent before the rest
// of the page, at that size, and nobody sees, hears or clicks it.
test.use({ storageState: authFile("teacher") });

test("the blank picture comes first, is big enough, and nobody sees, hears or clicks it", async ({ page }) => {
  const path = `/classes/${seed.chem.id}/units`;
  const html = await (await page.request.get(path)).text();
  const at = html.indexOf('<img alt="" aria-hidden="true"');
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(html.indexOf('aria-label="Loading class"'));

  await page.goto(path);
  const blank = page.locator("body > img");
  await expect(blank).toHaveCount(1);
  const is = await blank.evaluate((el: HTMLImageElement) => {
    const box = el.getBoundingClientRect();
    const top = document.elementFromPoint(20, 20);
    return { size: [el.naturalWidth, el.naturalHeight, box.width, box.height], opacity: getComputedStyle(el).opacity, clicked: top === el };
  });
  expect(is).toEqual({ size: [40, 40, 40, 40], opacity: "0", clicked: false });
});
