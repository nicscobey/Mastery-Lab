import { expect, test, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// The menu on an item's heading in Grades (docs/class-grade-design.md, "An
// item's menu"). In Safari's engine too: it's placed by hand, over the page.
const { earth } = seed;
const { ada, gia, lee, mo } = earth.students;
const [e1, e4] = earth.periods;
const gradesUrl = `/classes/${earth.id}/grades`;

const names = (page: Page) => page.getByTestId("grades-row").getByRole("rowheader");
const button = (page: Page) => page.getByRole("button", { name: "Options for Rocks practice" });
const menu = (page: Page) => page.getByTestId("column-menu");

/** The table is there and its buttons work (it comes in after the page). */
async function ready(page: Page) {
  await expect(button(page)).toBeEnabled();
  await settled(page);
}

/** All of it is on the screen, and nothing covers it. */
async function onScreen(page: Page, testId: string) {
  const box = (await page.getByTestId(testId).boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
}

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("due dates by period; sorting by an item, remembered in the address and the export", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(gradesUrl);
    await ready(page);
    await button(page).click();
    await onScreen(page, "column-menu");
    const dates = menu(page).getByTestId("column-menu-dates").getByRole("listitem");
    await expect(dates).toHaveCount(2);
    await expect(dates.nth(0)).toHaveText(new RegExp(`^${e1.label}Due [A-Z][a-z]{2}, [A-Z][a-z]{2} \\d+$`));
    await expect(dates.nth(1)).toHaveText(new RegExp(`^${e4.label}Due [A-Z][a-z]{2}, [A-Z][a-z]{2} \\d+$`));
    // Practice shows scores right away: nothing to share.
    await expect(menu(page).getByRole("menuitem", { name: /Share scores/ })).toHaveCount(0);

    // One period, so one list to sort.
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await ready(page);
    await expect(names(page)).toHaveText([ada.name, gia.name, lee.name, mo.name]);
    const sortBy = async (label: string) => {
      await button(page).click();
      await menu(page).getByRole("menuitem", { name: /^Sort by/ }).click();
      await menu(page).getByRole("menuitemradio", { name: label }).click();
      await expect(menu(page)).toHaveCount(0);
    };
    // Ada 85, Gia 100, Lee 0 (late), Mo missing.
    await sortBy("Score, high to low");
    await expect(names(page).first()).toHaveText(gia.name);
    await expect(names(page).nth(1)).toHaveText(ada.name);
    await expect(page.getByTestId("grades-column").first()).toHaveAttribute("aria-sort", "descending");
    await sortBy("Missing first");
    await expect(names(page)).toHaveText([mo.name, ada.name, gia.name, lee.name]);
    await sortBy("Late first");
    await expect(names(page)).toHaveText([lee.name, ada.name, gia.name, mo.name]);
    await page.reload();
    await ready(page);
    await expect(names(page)).toHaveText([lee.name, ada.name, gia.name, mo.name]);
    const csv = await (await page.request.get((await page.getByRole("link", { name: "Export CSV" }).getAttribute("href"))!)).text();
    expect(csv.trim().split("\r\n").slice(1).map((l) => l.split(",")[0])).toEqual([lee.name, ada.name, gia.name, mo.name]);
    // It says so, and one click goes back.
    await expect(page.getByTestId("filter-chip")).toContainText("Sorted by Rocks practice: late first");
    await page.getByRole("button", { name: "Go back to sorting by name" }).click();
    await expect(names(page)).toHaveText([ada.name, gia.name, lee.name, mo.name]);
    await expect(page.getByTestId("filter-chip")).toHaveCount(0);
  });

  test("by keyboard; it closes on Escape, a click outside and scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(gradesUrl);
    await ready(page);
    await button(page).focus();
    await page.keyboard.press("Enter");
    const row = (name: string | RegExp) => menu(page).getByRole("menuitem", { name });
    await expect(row(/^Sort by/)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(row(/^Show scores as/)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowRight");
    await expect(menu(page).getByRole("menuitemradio", { name: "Student name" })).toBeFocused();
    await page.keyboard.press("End");
    await expect(menu(page).getByRole("menuitemradio", { name: "Not shared first" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu(page).getByRole("menuitemradio")).toHaveCount(0);
    await expect(row(/^Sort by/)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();

    await button(page).click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(menu(page)).toHaveCount(0);
    // A window shorter than the page, so there's something to scroll.
    await page.setViewportSize({ width: 1280, height: 600 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(650);
    await button(page).click();
    await expect(menu(page)).toBeVisible();
    await page.mouse.move(140, 500);
    await page.mouse.wheel(0, 200);
    await expect(menu(page)).toHaveCount(0);
  });

  test("a short window: all of the menu and its list show, whatever is below the button", async ({ page }) => {
    for (const height of [720, 600, 480]) {
      await page.setViewportSize({ width: 1280, height });
      await page.goto(gradesUrl);
      await ready(page);
      await button(page).click();
      await onScreen(page, "column-menu");
      await expect(menu(page).getByTestId("column-menu-dates")).toBeInViewport();
      await menu(page).getByRole("menuitem", { name: /^Sort by/ }).click();
      await onScreen(page, "column-menu");
      const last = menu(page).getByRole("menuitemradio", { name: "Not shared first" });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
    }
  });

  test("on a phone it comes up from the bottom, one list at a time", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(gradesUrl);
    await ready(page);
    await page.getByRole("table").evaluate((t) => t.parentElement!.scrollTo({ left: 110 }));
    await button(page).click();
    await onScreen(page, "column-menu");
    const box = (await menu(page).boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.abs(box.y + box.height - 800)).toBeLessThan(2);
    await menu(page).getByRole("menuitem", { name: /^Sort by/ }).click();
    await expect(menu(page).getByRole("menuitemradio")).toHaveCount(7);
    await expect(menu(page).getByRole("menuitem", { name: /^Show scores as/ })).toHaveCount(0);
    await menu(page).getByRole("menuitem", { name: "Sort by" }).click();
    await expect(menu(page).getByRole("menuitem", { name: /^Show scores as/ })).toBeVisible();
    // The dark page above it closes it.
    await page.mouse.click(195, 40);
    await expect(menu(page)).toHaveCount(0);
  });

  test("message students who are missing it, haven't started, or scored below a percent", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e1.id}`);
    await ready(page);
    await button(page).click();
    await menu(page).getByRole("menuitem", { name: "Message students who…" }).click();
    const box = page.getByTestId("message-who");
    await expect(box).toContainText(`Rocks practice · ${e1.label}`);
    await expect(box.getByTestId("message-who-names")).toHaveText(`1 student: ${mo.name}`);
    // An email to them, never to each other's eyes, and nothing about a score in its subject.
    const link = new URL((await box.getByTestId("message-who-send-gmail").getAttribute("href"))!);
    expect(link.searchParams.get("bcc")).toMatch(/^[^,]+@[^,]+$/);
    expect(link.searchParams.get("su")).toBe("Rocks practice");
    await box.getByRole("radio", { name: /Haven.t started/ }).check();
    await expect(box).toContainText("No students to message.");
    await box.getByRole("radio", { name: "Scored below" }).check();
    await box.getByRole("textbox").fill("90");
    await expect(box.getByTestId("message-who-names")).toHaveText(`2 students: ${ada.name}, ${lee.name}`);
    await box.getByRole("textbox").fill("");
    await expect(box).toContainText("Type a percent, such as 70.");
    await box.getByRole("button", { name: "Close" }).last().click();
    await expect(box).toHaveCount(0);
    await expect(button(page)).toBeFocused();
  });

  test("its results open for the period shown", async ({ page }) => {
    await page.goto(`${gradesUrl}?period=${e4.id}`);
    await ready(page);
    await button(page).click();
    await menu(page).getByRole("menuitem", { name: "See results" }).click();
    await expect(page).toHaveURL(new RegExp(`/practice/${earth.practice.rocksPractice}/periods/${e4.id}$`));
  });
});
