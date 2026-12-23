import { expect, test, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// The gradebook's column widths (docs/review/gradebook-column-widths.md), in
// Safari's engine too: each browser works out a table's widths its own way.
const { earth } = seed;
const { ada } = earth.students;
const gradesUrl = `/classes/${earth.id}/grades`;

const row = (page: Page, name: string) =>
  page.getByTestId("grades-row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
const cells = (page: Page, name: string) => row(page, name).getByTestId("grades-cell");
/** The table is there and its edges work (it comes in after the page). */
async function ready(page: Page) {
  await expect(page.getByRole("button", { name: "Options for Rocks practice" })).toBeEnabled();
  await settled(page);
}
const chips = (page: Page) => page.getByRole("group", { name: "Show period" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("column widths: drag or arrow keys, kept on this computer, reset; a phone keeps its own", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(gradesUrl);
    await ready(page);
    const heads = page.getByRole("table").locator("thead th");
    const widths = () => heads.evaluateAll((ths) => ths.map((th) => Math.round(th.getBoundingClientRect().width)));
    const edge = (title: string) => page.getByRole("separator", { name: `Width of ${title}` });
    const drag = async (title: string, by: number) => {
      await edge(title).scrollIntoViewIfNeeded();
      const at = (await edge(title).boundingBox())!;
      const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + by / 2, y);
      await page.mouse.move(x + by, y);
      await page.mouse.up();
    };
    const near = (now: number[], want: number[]) => now.forEach((w, i) => expect(Math.abs(w - want[i]), `column ${i}: ${w}, not ${want[i]}`).toBeLessThan(3));
    const reset = page.getByRole("button", { name: "Reset column widths" });
    await expect(reset).toHaveCount(0);

    // Only the dragged one changes. (Other files add columns after these: this one runs in WebKit after them.)
    const titles = await heads.allTextContents();
    const at = (title: string) => titles.findIndex((t) => t.includes(title));
    const [rocks, minerals] = [at("Rocks practice"), at("Minerals practice")];
    const start = await widths();
    expect([titles[0], rocks, minerals]).toEqual(["Student", 2, 3]);
    await drag("Rocks practice", 90);
    const wider = start.map((w, i) => (i === rocks ? w + 90 : w));
    near(await widths(), wider);
    // Scores line up with their heading.
    const box = (await heads.nth(rocks).boundingBox())!;
    const cell = (await cells(page, ada.name).first().boundingBox())!;
    expect(Math.abs(cell.x - box.x)).toBeLessThan(2);
    expect(Math.abs(cell.width - box.width)).toBeLessThan(2);

    // Names: the class grade stays right beside them, scrolled or not.
    await drag("Student", 60);
    wider[0] += 60;
    near(await widths(), wider);
    await page.getByRole("table").evaluate((t) => t.parentElement!.scrollTo({ left: 200 }));
    const name = (await row(page, ada.name).getByRole("rowheader").boundingBox())!;
    const total = (await row(page, ada.name).getByTestId("class-grade").boundingBox())!;
    expect(Math.abs(name.x + name.width - total.x)).toBeLessThan(2);

    // By keyboard, down to the narrowest, where every word still fits.
    await edge("Minerals practice").focus();
    await page.keyboard.press("ArrowLeft");
    wider[minerals] -= 16;
    near(await widths(), wider);
    for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft");
    wider[minerals] = 104;
    near(await widths(), wider);
    await expect(edge("Minerals practice")).toHaveAttribute("aria-valuenow", "104");
    expect(
      await page.getByRole("table").evaluate((t) =>
        [...t.querySelectorAll<HTMLElement>("th, td")].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent),
      ),
    ).toEqual([]);

    // Kept, and another period of the class uses them too.
    await page.reload();
    await ready(page);
    await expect(reset).toBeVisible();
    near(await widths(), wider);
    await chips(page).getByRole("link", { name: "P1", exact: true }).click();
    await expect(page).toHaveURL(/period=/);
    near(await widths(), wider);

    // A phone keeps its own widths.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(edge("Student")).toBeHidden();
    expect((await widths())[0]).toBe(120);
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.goto(gradesUrl);
    await ready(page);
    await reset.click();
    await expect(reset).toHaveCount(0);
    near(await widths(), start);
    await page.reload();
    await ready(page);
    near(await widths(), start);
  });
});
