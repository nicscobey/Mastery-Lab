import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Class settings while the page wakes up (docs/review/settings-early-clicks.md):
// the page's scripts are held back, as on a slow connection or computer. Its
// controls wait and say so, so an early click is never silently lost.

test.use({ storageState: authFile("oneTeacher") });

const url = `/classes/${seed.bio.id}/settings`;
const pill = (page: Page) => page.getByTestId("save-status");
const weights = (page: Page) => page.getByRole("switch", { name: /Weight the categories/ });

test("an early click waits, and says so; once ready, a click saves", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "with its scripts held back, WebKit doesn't show the controls at all yet: nothing to click early");
  let wakeUp = () => {};
  const held = new Promise<void>((resolve) => (wakeUp = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(url, { waitUntil: "commit" });
  await expect(weights(page)).toBeVisible({ timeout: 30_000 });
  await expect(pill(page)).toHaveText("Getting ready…");
  await expect(weights(page)).toBeDisabled();
  await expect(page.getByTestId("settings-controls").getByRole("button").first()).toBeDisabled();
  // A way out of the page still works.
  await expect(page.getByRole("link", { name: "Manage periods" })).toBeEnabled();
  const before = await weights(page).getAttribute("aria-checked");
  const box = (await weights(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  wakeUp();
  await expect(pill(page)).toHaveText("✓ Saved automatically", { timeout: 30_000 });
  await expect(weights(page)).toBeEnabled();
  await expect(weights(page)).toHaveAttribute("aria-checked", before!);

  const after = before === "true" ? "false" : "true";
  await weights(page).click();
  await expect(weights(page)).toHaveAttribute("aria-checked", after);
  await expect(pill(page)).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(weights(page)).toHaveAttribute("aria-checked", after);
  // As it was, for the other tests.
  await weights(page).click();
  await expect(pill(page)).toHaveAttribute("data-state", "saved");
});

test("a click straight after a reload saves", async ({ page }) => {
  await page.goto(url);
  for (let i = 0; i < 4; i++) {
    await page.reload({ waitUntil: "commit" });
    const was = await weights(page).getAttribute("aria-checked");
    await weights(page).click();
    await expect(pill(page)).toHaveAttribute("data-state", "saved");
    await page.reload();
    await expect(weights(page)).toHaveAttribute("aria-checked", was === "true" ? "false" : "true");
  }
});

test("a page that never gets ready says what to do, at phone width too", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route(/\/_next\/static\/.*\.js/, (route) => route.abort());
  await page.goto(url, { waitUntil: "commit" });
  await expect(weights(page)).toBeVisible({ timeout: 30_000 });
  const message = page.getByText("This page is taking a while to get ready. If nothing changes, reload it.");
  await expect(message).toBeHidden();
  await expect(message).toBeVisible({ timeout: 15_000 });
  await expect(weights(page)).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/early-clicks-phone.png" });
});

// The same for an assessment's and a practice's page (docs/review/settings-wait.md).
for (const kind of ["assessment", "practice"] as const)
  test.describe(`the ${kind} page`, () => {
    let path: string;
    const title = `Early ${kind}`;
    test.beforeAll(() => {
      const run = (file: string, ...args: string[]) => JSON.parse(execFileSync("node", [`e2e/${file}`, seed.bio.id, ...args], { encoding: "utf8" }));
      path =
        kind === "assessment"
          ? `/classes/${seed.bio.id}/tests/${run("assessment-fixture.mjs", title, "2").test}`
          : `/classes/${seed.bio.id}/practice/${run("gradebook-fixture.mjs", title).review}`;
    });
    const name = (page: Page) => page.getByTestId(`${kind}-name`);

    test("everything on it waits, and says so; once ready, typing saves", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "with its scripts held back, WebKit doesn't show the controls at all yet");
      let wakeUp = () => {};
      const held = new Promise<void>((resolve) => (wakeUp = resolve));
      await page.route(/\/_next\/static\/.*\.js/, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(path, { waitUntil: "commit" });
      await expect(name(page)).toBeVisible({ timeout: 30_000 });
      await expect(pill(page)).toContainText("Getting ready…");
      const controls = page.getByTestId("builder-controls").locator("button, input, select, textarea");
      expect(await controls.count()).toBeGreaterThan(5);
      for (const control of await controls.all()) await expect(control).toBeDisabled();
      // A way out still works.
      await expect(page.getByTestId("builder-controls").getByRole("link").first()).toBeEnabled();

      wakeUp();
      await expect(pill(page)).toContainText("Saved automatically", { timeout: 30_000 });
      await name(page).fill(`${title}, renamed`);
      await expect(pill(page)).toHaveAttribute("data-state", "saved");
      await page.reload();
      await expect(name(page)).toHaveValue(`${title}, renamed`);
    });

    test("a click straight after a reload works", async ({ page }) => {
      await page.goto(path);
      for (let i = 0; i < 3; i++) {
        await page.reload({ waitUntil: "commit" });
        await page.getByTestId("tab-settings").click();
        await expect(page.getByTestId("panel-settings")).toBeVisible();
        await page.goto(path);
      }
    });

    test("a page that never gets ready says what to do, at phone width too", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await page.route(/\/_next\/static\/.*\.js/, (route) => route.abort());
      await page.goto(path, { waitUntil: "commit" });
      const message = page.getByText("This page is taking a while to get ready. If nothing changes, reload it.");
      await expect(message).toBeVisible({ timeout: 40_000 });
      await expect(name(page)).toBeDisabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
