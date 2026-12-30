import { expect, test, type Locator, type Page } from "@playwright/test";
import { slowly } from "./helpers";
import { addUnitsAndLab, seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// A slow page can be typed in before its code has loaded. What's typed, chosen
// or ticked then counts once the page is ready, and stays (app/ui/early-typing.tsx).

let c: NumberClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`early85-${browserName}`);
});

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

/**
 * As a person would in the moment the page's code reaches a box: React has put
 * its marks on it, and doesn't listen to it yet. Found by its suffix on the
 * page's own mark, and React is kept busy a moment, so it stops to let this in.
 */
async function asItArrives(page: Page, box: Locator, value?: string) {
  await box.evaluate((el: HTMLInputElement | HTMLSelectElement, value) => {
    const said = self as unknown as { arrived?: string };
    said.arrived = "waiting";
    const soon = (f: () => void) => {
      const line = new MessageChannel();
      line.port1.onmessage = f;
      line.port2.postMessage(0);
    };
    const act = () => {
      if (value === undefined) el.click();
      else {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
        // A box says "change" only once it's left.
        for (const type of el.tagName === "SELECT" ? ["input", "change"] : ["input"]) el.dispatchEvent(new Event(type, { bubbles: true }));
      }
      said.arrived = "done";
    };
    const look = () => {
      const page = Object.keys(document).find((k) => k.startsWith("__reactContainer$"));
      if (!page) return soon(look);
      const mark = page.replace("Container", "Props");
      if (mark in el) return void (said.arrived = "too late");
      let props: unknown;
      Object.defineProperty(el, mark, {
        configurable: true,
        enumerable: true,
        get: () => props,
        set(v) {
          const first = props === undefined;
          props = v;
          if (!first) return;
          soon(act);
          const until = performance.now() + 30;
          while (performance.now() < until);
        },
      });
    };
    look();
  }, value);
}
test("ticks, words and a menu given just as the page's code arrives count too", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);

  const shown = (l: Locator) => l.filter({ visible: true }).first();
  const main = page.getByRole("main").filter({ visible: true });
  const across = async (path: string, box: Locator, value?: string) => {
    const ready = await slowly(page, `/classes/${c.courseId}/${path}`);
    await expect(box).toBeVisible();
    await asItArrives(page, box, value);
    await ready();
    await expect.poll(() => page.evaluate(() => (self as unknown as { arrived?: string }).arrived)).toBe("done");
    await page.unrouteAll({ behavior: "ignoreErrors" });
  };

  await test.step("a tick", async () => {
    // Only what counts for a grade, on Grades: each change is a new address.
    const tick = shown(main.getByRole("checkbox"));
    await page.goto(`/classes/${c.courseId}/grades`);
    const was = await tick.isChecked();
    const address = page.url();
    await across("grades", tick);
    await expect(page).not.toHaveURL(address);
    await expect(tick).toBeChecked({ checked: !was });
  });
  await test.step("words", async () => {
    const search = shown(page.getByPlaceholder("Search students"));
    await across("students", search, "nobody by this name");
    await expect(main.getByText("Nia Student").filter({ visible: true })).toHaveCount(0);
    await expect(search).toHaveValue("nobody by this name");
  });
  await test.step("a menu", async () => {
    const status = shown(page.locator("select").filter({ has: page.locator('option[value="unfinished"]') }));
    await across("materials", status, "unfinished");
    await expect(page).toHaveURL(/show=unfinished/);
    await expect(status).toHaveValue("unfinished");
  });
});

test("a menu that waits for the server, chosen before the page was ready: it saves once, not twice", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  const lab = await addUnitsAndLab(c, ["Early unit A", "Early unit B"]);
  const menu = page.getByTestId("unit-box").filter({ visible: true });
  let saves = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) saves += 1;
  });
  // It once went twice in some tries, not all.
  for (const [i, unit] of ["A", "B", "A", "B", "A", "B"].entries()) {
    const ready = await slowly(page, `/classes/${c.courseId}/labs/${lab}`);
    await expect(menu).toBeVisible();
    saves = 0;
    await menu.selectOption({ label: `Early unit ${unit}` });
    await ready();
    await expect(page.getByText("Moved", { exact: true })).toBeVisible();
    // A second one came within half a second.
    await page.waitForTimeout(700);
    expect(saves, `try ${i + 1}`).toBe(1);
    await expect(menu.locator("option:checked")).toHaveText(`Early unit ${unit}`);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});
