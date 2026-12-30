import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// Every reference sheet in a test sitting and in Preview as student, with and
// without full screen, in Chromium and WebKit; and the student tools: the
// calculator and the windows, side by side or floating
// (docs/one-page-builder-design.md §10). The sitting's header has a
// backdrop blur, which traps fixed children: the panel used to be squashed to
// the header's height, the sheet wasn't drawn and the zoom read "NaN%".
// Each run makes its own quiz (every sheet, open now in Period 2, Avery's).
// It doesn't lock students out for leaving: each test opens the same attempt
// again in a new tab. That lock is e2e/83-leaving-a-test.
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
  if (fullscreen) await expect.poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null)).toBe("test-area");
  await expect(main.getByTestId("test-question").first()).toBeVisible();
}

/** Opens each sheet in its own window from the Reference menu and checks it's drawn at a real size with a numeric zoom. */
async function checkEverySheet(page: Page) {
  for (const name of SHEETS) {
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name, exact: true }).click();
    const panel = page.getByRole("dialog", { name, exact: true });
    await expect(panel).toBeVisible();
    // The sheet's own area has a real height (not squashed to the header's).
    const box = (await panel.getByRole("region").boundingBox())!;
    expect(box.height, `${name}: viewport height`).toBeGreaterThan(250);
    const sheet = panel.getByTestId("reference-sheet");
    await expect(sheet, name).toBeVisible();
    const drawn = (await sheet.boundingBox())!;
    // Fitted whole into the window: a portrait page is narrow, a landscape one short.
    expect(drawn.width, `${name}: drawn width`).toBeGreaterThan(150);
    expect(drawn.height, `${name}: drawn height`).toBeGreaterThan(100);
    expect(Math.max(drawn.width, drawn.height), `${name}: drawn size`).toBeGreaterThan(250);
    await expect(panel.getByTestId("reference-zoom"), name).toHaveText("100%");
    await panel.getByRole("button", { name: "Zoom in" }).click();
    await expect(panel.getByTestId("reference-zoom"), name).toHaveText("125%");
    await panel.getByTestId("reference-zoom").click();
    await expect(panel.getByTestId("reference-zoom"), name).toHaveText("100%");
    await panel.getByTestId("reference-close").click();
    await expect(panel).toHaveCount(0);
  }
  // More than one sheet at once.
  for (const name of ["Periodic table", "Solubility chart"]) {
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name, exact: true }).click();
  }
  await expect(page.getByTestId("reference-panel")).toHaveCount(2);
  // Closing the window underneath works on the first click.
  await page.getByRole("dialog", { name: "Periodic table", exact: true }).getByTestId("reference-close").click();
  await expect(page.getByTestId("reference-panel")).toHaveCount(1);
  await page.getByRole("dialog", { name: "Solubility chart", exact: true }).getByTestId("reference-close").click();
  await expect(page.getByTestId("reference-panel")).toHaveCount(0);
}

/** The calculator: typed and clicked, degrees by default, with a history. */
async function checkCalculator(page: Page) {
  await page.getByTestId("calculator-button").click();
  const calc = page.getByTestId("calculator-window");
  await expect(calc).toBeVisible();
  const line = calc.getByTestId("calculator-input");
  await expect(line).toBeFocused();
  await line.fill("45.0/(22.99+35.45)");
  await line.press("Enter");
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 0.7700205339");
  await line.press("Escape");
  await expect(line).toHaveValue("");
  for (const key of ["sine", "3", "0", "close parenthesis", "equals"]) await calc.getByRole("button", { name: key, exact: true }).click();
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 0.5");
  await expect(calc.getByTestId("calculator-history").getByRole("listitem")).toHaveCount(2);

  // TI-84 style after =: an operator (clicked or typed) goes on from Ans…
  await calc.getByRole("button", { name: "times", exact: true }).click();
  await expect(line).toHaveValue("Ans×");
  await expect(calc.getByTestId("calculator-result")).toHaveText("");
  await calc.getByRole("button", { name: "2", exact: true }).click();
  await calc.getByRole("button", { name: "equals", exact: true }).click();
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 1");
  await expect(calc.getByTestId("calculator-history").getByRole("listitem").first()).toContainText("Ans×2");
  // Keys hand focus back to the line on the next frame; a person never types faster.
  await expect(line).toBeFocused();
  await page.keyboard.type("+3");
  await expect(line).toHaveValue("Ans+3");
  await line.press("Enter");
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 4");
  await calc.getByRole("button", { name: "squared", exact: true }).click();
  await expect(line).toHaveValue("Ans^2");
  await line.press("Enter");
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 16");
  // …a digit or a function starts a fresh line…
  await page.keyboard.type("9");
  await expect(line).toHaveValue("9");
  await line.press("Enter");
  await calc.getByRole("button", { name: "square root", exact: true }).click();
  await expect(line).toHaveValue("√(");
  await expect(line).toBeFocused();
  await page.keyboard.type("16)");
  await line.press("Enter");
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 4");
  // …and an arrow key keeps the old line for editing.
  await line.press("ArrowLeft");
  await page.keyboard.type("+9");
  await expect(line).toHaveValue("√(16+9)");
  await line.press("Enter");
  await expect(calc.getByTestId("calculator-result")).toHaveText("= 5");
  // Clicking into the line keeps it too (the click lands after the short line).
  await line.click();
  await page.keyboard.type("0");
  await expect(line).toHaveValue("√(16+9)0");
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

  test("tools: the calculator, side by side or floating, and the layout is remembered", async ({ page }) => {
    await noFullscreen(page);
    await page.goto(`/tests/${quiz.periodTestId}`);
    await page.getByRole("main").getByTestId("enter-fullscreen").click();
    await expect(page.getByRole("main").getByTestId("test-question").first()).toBeVisible();
    await checkCalculator(page);

    // 1280 px wide: floating. Drag it by the title bar; Alt+arrow moves it too.
    const mode = page.getByTestId("tools-mode");
    await expect(mode).toHaveAttribute("data-mode", "float");
    const calc = page.getByTestId("calculator-window");
    const start = (await calc.boundingBox())!;
    const bar = (await calc.getByTestId("tool-titlebar").boundingBox())!;
    await page.mouse.move(bar.x + 40, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x - 260, bar.y + bar.height / 2 + 80, { steps: 5 });
    await page.mouse.up();
    const moved = (await calc.boundingBox())!;
    expect(Math.round(moved.x - start.x)).toBe(-300);
    expect(Math.round(moved.y - start.y)).toBe(80);
    await calc.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(async () => Math.round((await calc.boundingBox())!.y - moved.y)).toBe(24);

    // Side by side: docked at the right, the question moved over to make room.
    await mode.click();
    await expect(mode).toHaveAttribute("data-mode", "side");
    const dock = page.getByTestId("tools-dock");
    await expect(dock).toBeVisible();
    const dockBox = (await dock.boundingBox())!;
    const question = (await page.getByTestId("test-question").first().boundingBox())!;
    expect(question.x + question.width).toBeLessThanOrEqual(dockBox.x + 1);

    // Remembered for the sitting: after a reload the calculator docks again.
    await page.reload();
    await page.getByRole("main").getByTestId("enter-fullscreen").click();
    await page.getByTestId("calculator-button").click();
    await expect(page.getByTestId("tools-dock")).toBeVisible();
    // Floating again: the dragged position is back.
    await page.getByTestId("tools-mode").click();
    await expect.poll(async () => Math.round((await calc.boundingBox())!.x)).toBe(Math.round(moved.x));
    // Reset layout puts it back where it started.
    await page.getByTestId("tools-reset").click();
    await expect.poll(async () => Math.round((await calc.boundingBox())!.x)).toBe(Math.round(start.x));
    // Minimize keeps the calculator's line; close returns focus to its button.
    await calc.getByTestId("calculator-input").fill("2^10");
    await calc.getByTestId("tool-minimize").click();
    await expect(calc.getByTestId("calculator-input")).toBeHidden();
    await calc.getByTestId("tool-minimize").click();
    await expect(calc.getByTestId("calculator-input")).toHaveValue("2^10");
    await calc.getByTestId("calculator-close").click();
    await expect(calc).toHaveCount(0);
    await expect(page.getByTestId("calculator-button")).toBeFocused();
  });

  test("tools: under 1280 px the windows open side by side", async ({ page }) => {
    await noFullscreen(page);
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(`/tests/${quiz.periodTestId}`);
    // A fresh tab: nothing remembered.
    await page.getByRole("main").getByTestId("enter-fullscreen").click();
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name: "Periodic table" }).click();
    await expect(page.getByTestId("tools-mode")).toHaveAttribute("data-mode", "side");
    await expect(page.getByTestId("tools-dock").getByTestId("reference-panel")).toBeVisible();
  });
});

test.describe("values into the calculator", () => {
  test.use({ storageState: authFile("student") });

  test("click a mass or an electronegativity value to insert it; a drag doesn't; arrow keys and Enter work", async ({ page }) => {
    await noFullscreen(page);
    await page.goto(`/tests/${quiz.periodTestId}`);
    await page.getByRole("main").getByTestId("enter-fullscreen").click();
    await expect(page.getByRole("main").getByTestId("test-question").first()).toBeVisible();
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name: "Periodic table", exact: true }).click();
    const table = page.getByRole("dialog", { name: "Periodic table", exact: true });
    const value = (symbol: string) => table.locator(`[data-value="${symbol}"]`);

    // A click opens the calculator with the value in it, and says so.
    await value("Na").click();
    const calc = page.getByTestId("calculator-window");
    const line = calc.getByTestId("calculator-input");
    await expect(line).toHaveValue("22.990");
    await expect(table.getByTestId("sheet-note")).toHaveText("Inserted 22.990");
    await expect(line).toBeFocused();
    await calc.getByRole("button", { name: "times", exact: true }).click();
    await value("Cl").click();
    await expect(line).toHaveValue("22.990×35.453");

    // A drag that starts on a value moves the sheet and inserts nothing.
    const k = (await value("K").boundingBox())!;
    await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
    await page.mouse.down();
    await page.mouse.move(k.x + k.width / 2 + 60, k.y + k.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await expect(line).toHaveValue("22.990×35.453");

    // Keyboard: arrows move between values, Enter inserts, focus stays on the sheet.
    await calc.getByRole("button", { name: "equals", exact: true }).click();
    await expect(calc.getByTestId("calculator-result")).toHaveText(/^= 815\.06/);
    // = hands focus back to the line on the next frame; then move it to the sheet.
    await expect(line).toBeFocused();
    await value("Na").focus();
    await page.keyboard.press("ArrowRight");
    await expect(value("Mg")).toBeFocused();
    await expect(value("Mg")).toHaveAttribute("aria-label", "Magnesium, atomic mass 24.305. Insert into the calculator");
    await page.keyboard.press("Enter");
    await expect(line).toHaveValue("24.305", { timeout: 5000 });
    await expect(value("Mg")).toBeFocused();

    // Electronegativity: values with a number only; the other sheets stay plain.
    await calc.getByRole("button", { name: "Clear", exact: true }).click();
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name: "Electronegativity", exact: true }).click();
    const en = page.getByRole("dialog", { name: "Electronegativity", exact: true });
    await expect(en.locator('[data-value="He"]')).toHaveCount(0);
    await en.locator('[data-value="Cl"]').click();
    await expect(line).toHaveValue("3.16");
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name: "Polyatomic ions", exact: true }).click();
    const ions = page.getByRole("dialog", { name: "Polyatomic ions", exact: true });
    await expect(ions.getByTestId("reference-sheet")).toBeVisible();
    await expect(ions.getByTestId("sheet-values")).toHaveCount(0);
  });
});

test.describe("Preview as student", () => {
  test.use({ storageState: authFile("teacher") });

  test("full screen: every sheet is drawn and the zoom is a number", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/tests/${quiz.testId}/preview`);
    await start(page, true);
    await checkEverySheet(page);
    // In full screen, a value clicked on a sheet still goes into the calculator.
    await page.getByTestId("reference-button").click();
    await page.getByTestId("reference-menu").getByRole("menuitemcheckbox", { name: "Periodic table", exact: true }).click();
    await page.getByRole("dialog", { name: "Periodic table", exact: true }).locator('[data-value="O"]').click();
    await expect(page.getByTestId("calculator-window").getByTestId("calculator-input")).toHaveValue("15.999");
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  });

  test("without full screen: every sheet is drawn and the zoom is a number", async ({ page }) => {
    await noFullscreen(page);
    await page.goto(`/classes/${chem.id}/tests/${quiz.testId}/preview`);
    await start(page, false);
    await checkEverySheet(page);
  });
});
