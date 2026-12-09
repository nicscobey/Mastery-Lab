import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// The sidebar while the role loads (2026-12-09): it used to show the
// student's links first, so Labs flashed on teacher pages and then went
// away. Now the first paint shows Home and grey bars only. With JavaScript
// off, the links streamed in after the session check never replace the
// placeholder, so the page stays as it first painted.
const { chem } = seed;

const sidebarNav = (page: Page) => page.locator("aside").getByRole("navigation", { name: "Main" });
const topBarNav = (page: Page) => page.locator("header").getByRole("navigation", { name: "Main" });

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

    test("the small-screen top bar: no Labs link either", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/classes/${chem.id}`);
      const nav = topBarNav(page);
      await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
      await expect(nav.getByTestId("nav-placeholder")).toHaveCount(2);
    });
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
