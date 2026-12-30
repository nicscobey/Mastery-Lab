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

/**
 * Opens the page with its code there, but not started until `ready` is called.
 * Holding the files back instead shows nothing in Safari's engine: it doesn't
 * draw a page with little text on it while any of its code is on its way.
 */
async function slowly(page: Page, path: string) {
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    const response = await route.fetch();
    const code = (await response.text()).replaceAll("document.currentScript", "script");
    await route.fulfill({ response, body: `(self.lateCode ??= []).push([document.currentScript, function (script) {${code}\n}]);` });
  });
  await page.goto(path, { waitUntil: "commit" });
  return () =>
    page.evaluate(() => {
      type Late = [HTMLScriptElement | null, (script: HTMLScriptElement | null) => void];
      const run = ([script, code]: Late) => code.call(self, script);
      const all = self as unknown as { lateCode: { push: (late: Late) => void } };
      const waiting = (all.lateCode ?? []) as unknown as Late[];
      all.lateCode = { push: run };
      waiting.forEach(run);
    });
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
  await ready();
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
  await ready();
  await expect(page.getByTestId("find").getByRole("combobox").filter({ visible: true })).toBeEditable();
  await page.waitForTimeout(1500);
  await expect(tick).toBeChecked({ checked: !before });
});

test("Find: words typed while its own list is on the way, and as it arrives, all stay", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);

  // A slow connection: what Find shows first comes when `arrive` is called.
  let arrive = () => {};
  const held = new Promise<void>((go) => (arrive = go));
  await page.route(/\/api\/find\?(?!.*q=)/, async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.goto(`/classes/${c.courseId}/materials`);
  const find = page.getByTestId("find").getByRole("combobox").filter({ visible: true });
  const panel = page.getByTestId("find-panel").filter({ visible: true });
  await find.click();
  await expect(panel).toContainText("Looking…");
  // As a person does: letter by letter, and the list lands somewhere among them.
  await find.pressSequentially("mola");
  arrive();
  await find.pressSequentially("rity practice", { delay: 30 });
  await expect(panel).toContainText("Molarity practice");
  await expect(find).toHaveValue("molarity practice");
  await expect(find).toBeFocused();
});
