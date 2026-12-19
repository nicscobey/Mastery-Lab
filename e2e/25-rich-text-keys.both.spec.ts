import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// The rich-text editor's keyboard shortcuts (app/ui/rich-text-editor.tsx), in
// Chromium and Safari's WebKit: their tooltips, formatting, lists, undo and
// redo, and formats turned off at the end of a line staying off on the next
// (WebKit carried underline over). On the test-only page /dev/rich-text.

test.use({ storageState: authFile("teacher") });

const box = (page: Page) => page.getByRole("textbox", { name: "Instructions" });
const saved = (page: Page) => page.getByTestId("saved-html");
const mod = process.platform === "darwin" ? "Meta" : "Control";

test("keyboard shortcuts: bold, italic, underline, lists, a link, undo and redo; each button names its shortcut", async ({ page }) => {
  await page.goto("/dev/rich-text");
  const toolbar = page.getByRole("toolbar", { name: "Instructions: formatting" });
  const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  const tips: [string, string, string, string][] = [
    ["Bold", "B", "⌘B", "Ctrl+B"],
    ["Italic", "I", "⌘I", "Ctrl+I"],
    ["Underline", "U", "⌘U", "Ctrl+U"],
    ["Numbered list", "Shift+7", "⌘⇧7", "Ctrl+Shift+7"],
    ["Bulleted list", "Shift+8", "⌘⇧8", "Ctrl+Shift+8"],
  ];
  for (const [name, keys, macText, otherText] of tips) {
    const button = toolbar.getByRole("button", { name, exact: true });
    await expect(button).toHaveAttribute("title", `${name} (${mac ? macText : otherText})`);
    await expect(button).toHaveAttribute("aria-keyshortcuts", `Control+${keys} Meta+${keys}`);
  }
  await expect(toolbar.getByRole("button", { name: "Link" })).toHaveAttribute("title", `Link (${mac ? "⌘K" : "Ctrl+K"})`);
  await expect(toolbar.getByRole("button", { name: "Link" })).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");

  // Typing only works once the page is awake (the box says so with a busy cursor till then).
  await expect(box(page)).toBeEditable();
  await box(page).click();
  for (const [key, word] of [["b", "bold"], ["i", "italic"], ["u", "under"]]) {
    if (key !== "b") await page.keyboard.type(" ");
    await page.keyboard.press(`${mod}+${key}`);
    await page.keyboard.type(word);
    await page.keyboard.press(`${mod}+${key}`);
  }
  await expect(saved(page)).toHaveText("<p><strong>bold</strong> <em>italic</em> <u>under</u></p>");
  // Underline was turned off at the end of the line: the next line isn't underlined (Safari carried it over).
  await page.keyboard.press("Enter");
  await page.keyboard.press(`${mod}+Shift+Digit7`);
  await page.keyboard.type("First");
  await expect(toolbar.getByRole("button", { name: "Numbered list" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press(`${mod}+Shift+Digit8`);
  await page.keyboard.type("Dot");
  await expect(saved(page)).toContainText("<ol><li>First</li></ol>");
  await expect(saved(page)).toContainText("<ul><li>Dot</li></ul>");

  // Undo takes back the last typing and the bulleted list; redo puts them back.
  const withList = await saved(page).textContent();
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  await expect(saved(page)).not.toContainText("<ul><li>Dot</li></ul>");
  await page.keyboard.press(`${mod}+Shift+z`);
  await page.keyboard.press(`${mod}+Shift+z`);
  await expect(saved(page)).toHaveText(withList ?? "");

  await page.keyboard.press(`${mod}+k`);
  await expect(page.getByRole("group", { name: "Add a link" })).toBeVisible();
});
