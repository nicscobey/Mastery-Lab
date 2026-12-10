import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Every reference sheet in a test sitting and in Preview as student, with and
// without full screen, in Chromium and WebKit. The sitting's header has a
// backdrop blur, which traps fixed children: the panel used to be squashed to
// the header's height, the sheet wasn't drawn and the zoom read "NaN%".
// Each run makes its own quiz (every sheet, open now in Period 2, Avery's).
const { chem } = seed;
const [p2] = chem.periods;
const SHEETS = ["Periodic table", "Electronegativity", "Polyatomic ions", "Activity series", "Solubility chart"];

test.describe.configure({ mode: "serial" });

let quiz = { testId: "", periodTestId: "" };
test.beforeAll(() => {
  const title = `Sheets check ${Math.random().toString(36).slice(2, 7)}`;
  quiz = JSON.parse(
    execFileSync("node", [path.join(__dirname, "sheets-fixture.mjs"), seed.teacher.email, chem.id, p2.id, title], { encoding: "utf8" }),
  );
});

/** No full-screen support (like an iPad): the sitting carries on without it. */
const noFullscreen = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(Document.prototype, "fullscreenEnabled", { configurable: true, get: () => false }));

async function start(page: Page, fullscreen: boolean) {
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await main.getByTestId("enter-fullscreen").click();
  if (fullscreen) await expect.poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null)).toBe("test-area");
  await expect(main.getByTestId("test-question").first()).toBeVisible();
}

/** Opens Reference and checks each sheet is drawn at a real size with a numeric zoom. */
async function checkEverySheet(page: Page) {
  await page.getByTestId("reference-button").click();
  const panel = page.getByTestId("reference-panel");
  await expect(panel).toBeVisible();
  const viewport = panel.getByRole("region");
  const window = page.viewportSize()!;
  for (const name of SHEETS) {
    await panel.getByRole("tab", { name, exact: true }).click();
    await expect(panel.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
    // The panel is the screen's height, not the header's.
    const box = (await viewport.boundingBox())!;
    expect(box.height, `${name}: viewport height`).toBeGreaterThan(window.height * 0.6);
    const sheet = panel.getByTestId("reference-sheet");
    await expect(sheet, name).toBeVisible();
    const drawn = (await sheet.boundingBox())!;
    expect(drawn.width, `${name}: drawn width`).toBeGreaterThan(200);
    expect(drawn.height, `${name}: drawn height`).toBeGreaterThan(100);
    await expect(panel.getByTestId("reference-zoom"), name).toHaveText("100%");
    await panel.getByRole("button", { name: "Zoom in" }).click();
    await expect(panel.getByTestId("reference-zoom"), name).toHaveText("125%");
    await panel.getByTestId("reference-zoom").click();
    await expect(panel.getByTestId("reference-zoom"), name).toHaveText("100%");
  }
  await panel.getByTestId("reference-close").click();
  await expect(panel).toHaveCount(0);
}

test.describe("student sitting", () => {
  test.use({ storageState: authFile("student") });

  test("full screen: every sheet is drawn and the zoom is a number", async ({ page }) => {
    await page.goto(`/tests/${quiz.periodTestId}`);
    await start(page, true);
    await checkEverySheet(page);
  });

  test("without full screen: every sheet is drawn and the zoom is a number", async ({ page }) => {
    await noFullscreen(page);
    await page.goto(`/tests/${quiz.periodTestId}`);
    // The attempt started above resumes.
    await page.getByRole("main").getByTestId("enter-fullscreen").click();
    await expect(page.getByRole("main").getByTestId("test-question").first()).toBeVisible();
    await checkEverySheet(page);
  });
});

test.describe("Preview as student", () => {
  test.use({ storageState: authFile("teacher") });

  test("full screen: every sheet is drawn and the zoom is a number", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/tests/${quiz.testId}/preview`);
    await start(page, true);
    await checkEverySheet(page);
  });

  test("without full screen: every sheet is drawn and the zoom is a number", async ({ page }) => {
    await noFullscreen(page);
    await page.goto(`/classes/${chem.id}/tests/${quiz.testId}/preview`);
    await start(page, false);
    await checkEverySheet(page);
  });
});
