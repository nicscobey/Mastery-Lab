import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// The sidebar while the role loads (2026-12-09): it used to show the
// student's links first, so Labs flashed on teacher pages and then went
// away. Now the first paint shows Home and grey bars only. With JavaScript
// off, the links streamed in after the session check never replace the
// placeholder, so the page stays as it first painted.
const { chem } = seed;

const sidebarNav = (page: Page) => page.locator("aside").getByRole("navigation", { name: "Main" });
// On phones the links are in the menu behind the menu button; without JavaScript it stays closed, so look inside it.
const phoneNav = (page: Page) => page.getByTestId("phone-menu").getByRole("navigation", { name: "Main", includeHidden: true });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test.describe("first paint (no JavaScript)", () => {
    test.use({ javaScriptEnabled: false });

    test("no Labs link, only Home and the placeholder bar", async ({ page }) => {
      await page.goto(`/classes/${chem.id}`);
      const nav = sidebarNav(page);
      await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
      await expect(nav.getByTestId("nav-placeholder")).toHaveCount(1);
      await expect(nav.getByRole("link", { name: "Classes", exact: true })).toHaveCount(0);
    });

    test("the phone menu: no Labs link either", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/classes/${chem.id}`);
      const nav = phoneNav(page);
      await expect(nav.getByRole("link", { name: "Home", exact: true, includeHidden: true })).toHaveCount(1);
      await expect(nav.getByRole("link", { name: "Labs", exact: true, includeHidden: true })).toHaveCount(0);
      await expect(nav.getByTestId("nav-placeholder")).toHaveCount(1);
    });
  });

  test("on a phone, the menu button opens the links and Escape closes them", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    // The teacher's first visit, when no other test came before.
    await closeTour(page);
    await expect(page.locator("aside")).toBeHidden();
    const menu = page.getByRole("dialog", { name: "Menu" });
    const button = page.getByRole("button", { name: "Menu", exact: true });
    await expect(async () => {
      await button.click();
      await expect(menu).toBeVisible({ timeout: 1000 });
    }).toPass();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await button.click();
    await menu.getByRole("link", { name: "My Classes", exact: true }).click();
    await expect(page).toHaveURL(/\/classes$/);
    await expect(menu).toBeHidden();
  });

  test("after loading: My Classes and Reports, no Labs, no placeholder", async ({ page }) => {
    await page.goto(`/classes/${chem.id}`);
    const nav = sidebarNav(page);
    await expect(nav.getByRole("button", { name: "My Classes", exact: true })).toBeVisible();
    await expect(nav.getByText("Reports", { exact: true })).toBeVisible();
    await expect(nav.getByTestId("nav-placeholder")).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("after loading: Classes, no Labs, no placeholder", async ({ page }) => {
    await page.goto("/");
    const nav = sidebarNav(page);
    await expect(nav.getByRole("button", { name: "Classes", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
    await expect(nav.getByTestId("nav-placeholder")).toHaveCount(0);
  });
});

// The slim menu on computers: the classes, and the person's own menu, open beside it (docs/ux-principles.md §11).
test.describe("the lists beside the slim menu", () => {
  test.use({ storageState: authFile("teacher"), viewport: { width: 1280, height: 720 } });

  test("My Classes opens on a press, works by keyboard, and closes with Escape, a press outside or a choice", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/units`);
    const nav = sidebarNav(page);
    const button = nav.getByRole("button", { name: "My Classes", exact: true });
    const list = page.getByTestId("class-list").filter({ visible: true });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.hover();
    await expect(list).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settled(page);
    const before = await page.getByRole("main").boundingBox();
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(list).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    // It floats: the page doesn't move, and the whole list is on the screen.
    expect(await page.getByRole("main").boundingBox()).toEqual(before);
    await expect(list).toBeInViewport({ ratio: 1 });
    await expect(list.getByRole("link", { name: chem.name })).toHaveAttribute("aria-current", "page");

    await page.keyboard.press("ArrowDown");
    await expect(list.getByRole("link").first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(list.getByRole("link", { name: "See all classes" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(button).toBeFocused();

    await button.click();
    await expect(list).toBeVisible();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(list).toHaveCount(0);

    await button.click();
    await list.getByRole("link", { name: "See all classes" }).click();
    await expect(page).toHaveURL(/\/classes$/);
    await expect(list).toHaveCount(0);
  });

  test("the name at the bottom opens Your profile and Sign out", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/units`);
    const button = page.locator("aside [data-tour='nav-profile']");
    const menu = page.getByTestId("person-menu").filter({ visible: true });
    await expect(async () => {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
      await expect(menu).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible();
    await menu.getByRole("link", { name: "Your profile" }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(menu).toHaveCount(0);
  });
});
