import { expect, test, type Page } from "@playwright/test";
import { closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// Dragging on the Units page (docs/review/units-drag-labs.md), in its own
// units per browser. One item lifts, by its name too; the gold line is where it
// lands; between two rows is a place, not the end of the unit; the new order
// shows before the server answers, and is the same after a reload.
const { chem } = seed;
const units = `/classes/${chem.id}/units`;
test.use({ storageState: authFile("teacher") });
test.describe.configure({ mode: "serial" });

const rows = (page: Page, title: string) => unit(page, title).getByTestId("unit-row");
const names = (page: Page, title: string) =>
  rows(page, title).evaluateAll((els) => els.map((e) => e.querySelector('[data-testid="link-item"]')?.firstChild?.textContent?.trim()));
const link = (page: Page, title: string, name: string) => rows(page, title).filter({ hasText: name });

/** A move shows at once and saves after: reloading before that could stop the save. */
const saved = async (page: Page) => {
  await expect(page.getByText("Saving…", { exact: true })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
};

async function newUnit(page: Page, title: string) {
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill(title);
  await page.getByRole("button", { name: "Add unit" }).click();
  await open(page, title);
}

/** Opens a unit if it's closed (after a reload only the current unit is open). */
async function open(page: Page, title: string) {
  const toggle = unit(page, title).getByRole("button", { name: title, exact: true });
  await expect(toggle).toBeVisible();
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass();
}

async function addLink(page: Page, title: string, name: string) {
  const here = unit(page, title);
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-link-here").click();
  const form = here.getByTestId("add-link");
  await form.getByLabel("Web address").fill("https://example.com/");
  await form.getByLabel("Title").fill(name);
  await form.getByRole("button", { name: "Add link" }).click();
  await expect(link(page, title, name)).toBeVisible();
}

/**
 * Picks up `from` and holds it over a point, as a hand does (a few small moves).
 * Browsers report a drag only every so often, and keep reporting it while a real
 * hand holds still. The test's mouse goes silent, so it nudges once it's there.
 */
async function hold(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y + 6, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  for (const dx of [1, 0]) {
    await page.waitForTimeout(400);
    await page.mouse.move(to.x + dx, to.y);
  }
}
const middle = async (l: ReturnType<Page["locator"]>) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test("items: one lifts, the gold line is where it lands, and it shows at once", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const A = `Drag ${browserName}`;
  const B = `Drag to ${browserName}`;
  await page.goto(units);
  await closeTour(page);
  await newUnit(page, A);
  for (const n of ["One", "Two", "Three", "Four"]) await addLink(page, A, n);
  await newUnit(page, B);
  await expect.poll(() => names(page, A)).toEqual(["One", "Two", "Three", "Four"]);

  // Whatever is picked up, the picture under the pointer is a card with its name.
  await page.evaluate(() => {
    const w = window as unknown as { __cards: string[] };
    w.__cards = [];
    const real = DataTransfer.prototype.setDragImage;
    DataTransfer.prototype.setDragImage = function (el, x, y) {
      w.__cards.push(`${el.className}:${el.textContent}`);
      real.call(this, el, x, y);
    };
  });

  // Down, held by its name (a link): it takes Three's place, and the line is under Three.
  const three = link(page, A, "Three");
  await hold(page, await middle(link(page, A, "One").getByTestId("link-item")), await middle(three));
  await expect(three).toHaveClass(/shadow-\[0_5px_/);
  // The row below doesn't cover the line.
  await expect(three).toHaveCSS("z-index", "1");
  if (process.env.LOOK_SHOTS) await page.screenshot({ path: "e2e/screenshots/look/drag.png" });
  await expect(link(page, A, "One")).toHaveClass(/opacity-50/);
  // The answer from the server is held back: the new order shows without it.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/units*", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.mouse.up();
  await expect.poll(() => names(page, A)).toEqual(["Two", "Three", "One", "Four"]);
  answer();
  await saved(page);
  await page.unroute("**/units*");
  expect(await names(page, A)).toEqual(["Two", "Three", "One", "Four"]);
  expect(await page.evaluate(() => (window as unknown as { __cards: string[] }).__cards)).toEqual(["drag-card:One"]);
  await expect(page.locator(".drag-card")).toHaveCount(0);

  // Up, dropped in the gap above Three: between Two and Three, not the end of the unit.
  const top = (await three.boundingBox())!;
  await hold(page, await middle(link(page, A, "Four").getByText("⋮⋮")), { x: top.x + 200, y: top.y - 2 });
  await page.mouse.up();
  await expect.poll(() => names(page, A)).toEqual(["Two", "Four", "Three", "One"]);

  // On another unit's name: the end of that unit.
  await link(page, A, "Two").getByText("⋮⋮").dragTo(unit(page, B).getByRole("heading", { name: B }));
  await expect.poll(() => names(page, B)).toEqual(["Two"]);
  await saved(page);
  const left = await names(page, A);
  expect(left).toEqual(["Four", "Three", "One"]);
  await page.reload();
  for (const title of [A, B]) await open(page, title);
  await expect.poll(() => names(page, A)).toEqual(left);
  await expect.poll(() => names(page, B)).toEqual(["Two"]);
});

test("units: dragged down past the next one, and back up", async ({ page, browserName }) => {
  const A = `Drag ${browserName}`;
  const B = `Drag to ${browserName}`;
  await page.goto(units);
  await closeTour(page);
  const mine = async () => {
    const all = await page.getByRole("region").getByRole("heading", { level: 2 }).allTextContents();
    return all.filter((t) => t === A || t === B);
  };
  await expect.poll(mine).toEqual([A, B]);
  const heading = (t: string) => unit(page, t).getByRole("heading", { name: t, exact: true });
  // Both on screen first: a page that scrolls after the press never starts the drag.
  const drag = async () => {
    await heading(B).evaluate((e) => e.scrollIntoView({ block: "center" }));
    for (const t of [A, B]) await expect(heading(t)).toBeInViewport({ ratio: 1 });
    await hold(page, await middle(heading(A)), await middle(heading(B)));
    await page.mouse.up();
  };
  await drag();
  await expect.poll(mine).toEqual([B, A]);
  await saved(page);
  await page.reload();
  await expect.poll(mine).toEqual([B, A]);
  await drag();
  await expect.poll(mine).toEqual([A, B]);
});
