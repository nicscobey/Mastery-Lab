import { expect, test, type Page } from "@playwright/test";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// A slow page can be typed in before its code has loaded. What's typed, chosen
// or ticked then counts once the page is ready, and stays (app/ui/early-typing.tsx).

let c: NumberClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`early85-${browserName}`);
});

/** Opens the page with its code held back until `ready` is called. */
async function slowly(page: Page, path: string) {
  let ready = () => {};
  const held = new Promise<void>((resolve) => (ready = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  return ready;
}

test("words, menus and ticks from before the page was ready count, and stay", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);

  let ready = await slowly(page, `/classes/${c.courseId}/materials`);
  const find = page.getByTestId("find").getByRole("combobox").filter({ visible: true });
  await find.fill("molarity");
  const status = page.locator("select").filter({ visible: true, has: page.locator('option[value="unfinished"]') }).first();
  await status.selectOption("unfinished");
  await expect(page.getByTestId("find-panel")).toHaveCount(0);
  ready();
  await expect(page.getByTestId("find-panel")).toContainText("Molarity practice");
  await expect(page).toHaveURL(/show=unfinished/);
  // Drawn again: it's still there.
  await page.keyboard.press("Escape");
  await expect(find).toHaveValue("molarity");
  await expect(status).toHaveValue("unfinished");

  await page.unrouteAll({ behavior: "ignoreErrors" });
  ready = await slowly(page, `/classes/${c.courseId}/grades`);
  const tick = page.getByRole("checkbox").filter({ visible: true }).first();
  const before = await tick.isChecked();
  await tick.setChecked(!before);
  ready();
  await expect(page.getByTestId("find").getByRole("combobox").filter({ visible: true })).toBeEditable();
  await page.waitForTimeout(1500);
  await expect(tick).toBeChecked({ checked: !before });
});
