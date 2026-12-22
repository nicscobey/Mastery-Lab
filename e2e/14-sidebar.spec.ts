import { expect, test, type Page } from "@playwright/test";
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

    test("no Labs link, only Home and the placeholder bars", async ({ page }) => {
      await page.goto(`/classes/${chem.id}`);
      const nav = sidebarNav(page);
      await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
      await expect(nav.getByTestId("nav-placeholder")).toHaveCount(2);
      await expect(nav.getByRole("link", { name: "Classes", exact: true })).toHaveCount(0);
    });

    test("the phone menu: no Labs link either", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/classes/${chem.id}`);
      const nav = phoneNav(page);
      await expect(nav.getByRole("link", { name: "Home", exact: true, includeHidden: true })).toHaveCount(1);
      await expect(nav.getByRole("link", { name: "Labs", exact: true, includeHidden: true })).toHaveCount(0);
      await expect(nav.getByTestId("nav-placeholder")).toHaveCount(2);
    });
  });

  test("on a phone, the menu button opens the links and Escape closes them", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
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
    await expect(nav.getByRole("link", { name: "My Classes", exact: true })).toBeVisible();
    await expect(nav.getByText("Reports", { exact: true })).toBeVisible();
    await expect(nav.getByTestId("nav-placeholder")).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("after loading: Labs is still there for free play", async ({ page }) => {
    await page.goto("/");
    const nav = sidebarNav(page);
    await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveAttribute("href", "/labs");
    await expect(nav.getByRole("link", { name: "Classes", exact: true })).toBeVisible();
    await expect(nav.getByTestId("nav-placeholder")).toHaveCount(0);
  });
});
