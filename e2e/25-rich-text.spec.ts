import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./seed-data";

// The shared rich-text editor and save status (builder step 1), on the
// test-only page app/(app)/dev/rich-text (STEMWISE_DEV_PAGES=1 on the test
// server; never in production).

test.use({ storageState: authFile("teacher") });

const box = (page: Page) => page.getByRole("textbox", { name: "Instructions" });
const saved = (page: Page) => page.getByTestId("saved-html");
const pill = (page: Page) => page.getByTestId("save-status");
const mod = process.platform === "darwin" ? "Meta" : "Control";

async function paste(page: Page, html: string, text: string) {
  await box(page).evaluate(
    (el, [h, t]) => {
      const data = new DataTransfer();
      data.setData("text/html", h);
      data.setData("text/plain", t);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [html, text],
  );
}

test("typing, bold, a list and a link save as you go; students see the same", async ({ page }) => {
  await page.goto("/dev/rich-text");
  await expect(pill(page)).toContainText("✓ Saved automatically");
  await expect(pill(page)).toContainText("Only you can see this draft");
  await box(page).click();
  await page.keyboard.type("Read the lab ");
  await page.keyboard.press(`${mod}+b`);
  await page.keyboard.type("before");
  await page.keyboard.press(`${mod}+b`);
  await page.keyboard.type(" class.");
  await expect(page.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Bulleted list" }).click();
  await page.keyboard.type("Goggles on");
  await page.keyboard.press("Enter");
  await page.keyboard.type("H");
  await page.getByRole("button", { name: "Subscript" }).click();
  await page.keyboard.type("2");
  await page.getByRole("button", { name: "Subscript" }).click();
  await page.keyboard.type("O only");
  await expect(saved(page)).toHaveText(
    "<p>Read the lab <strong>before</strong> class.</p><ul><li>Goggles on</li><li>H<sub>2</sub>O only</li></ul>",
  );
  await expect(pill(page)).toHaveAttribute("data-state", "saved");
  await expect(page.getByTestId("preview").locator("strong")).toHaveText("before");
  await expect(page.getByTestId("preview").locator("li")).toHaveCount(2);

  // A link from the panel (Ctrl/⌘+K), with a bad address first.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press(`${mod}+k`);
  const panel = page.getByRole("group", { name: "Add a link" });
  await panel.getByLabel("Link address").fill("javascript:alert(1)");
  await panel.getByLabel("Text to show (optional)").fill("Lab guide");
  await panel.getByRole("button", { name: "Add link" }).click();
  await expect(panel).toContainText("Use a web address");
  await panel.getByLabel("Link address").fill("example.com/lab");
  await panel.getByRole("button", { name: "Add link" }).click();
  await expect(saved(page)).toContainText('<a href="https://example.com/lab" target="_blank" rel="noopener noreferrer">Lab guide</a>');
  await expect(page.getByTestId("preview").getByRole("link", { name: "Lab guide" })).toHaveAttribute("href", "https://example.com/lab");
});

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

  await box(page).click();
  for (const [key, word] of [["b", "bold"], ["i", "italic"], ["u", "under"]]) {
    if (key !== "b") await page.keyboard.type(" ");
    await page.keyboard.press(`${mod}+${key}`);
    await page.keyboard.type(word);
    await page.keyboard.press(`${mod}+${key}`);
  }
  await expect(saved(page)).toHaveText("<p><strong>bold</strong> <em>italic</em> <u>under</u></p>");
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

test("pasting from another app keeps the formatting and drops anything else", async ({ page }) => {
  await page.goto("/dev/rich-text");
  await box(page).click();
  await paste(
    page,
    '<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:700">Safety</span><span> first</span></p></b><script>window.hacked=1</script><img src="x" onerror="window.hacked=2"><p style="color:red" onclick="window.hacked=3">Done</p>',
    "Safety first\nDone",
  );
  await expect(saved(page)).toHaveText("<p><strong>Safety</strong> first</p><p>Done</p>");
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  await expect(box(page).locator("script, img, [onclick], [style]")).toHaveCount(0);
});

test("a save that fails says so and retries; a toast offers Undo", async ({ page }) => {
  await page.goto("/dev/rich-text");
  await box(page).click();
  await page.keyboard.type("This one [fail]s once");
  await expect(pill(page)).toContainText("Not saved, retrying…");
  await expect(page.getByTestId("field-error")).toContainText("Retrying…");
  // The text stays while it retries, then it saves.
  await expect(box(page)).toHaveText("This one [fail]s once");
  await expect(pill(page)).toHaveAttribute("data-state", "saved", { timeout: 10_000 });
  await expect(saved(page)).toHaveText("<p>This one [fail]s once</p>");

  await page.getByRole("button", { name: "Show a toast with Undo" }).click();
  await expect(page.getByTestId("toast")).toContainText("Skill removed.");
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("toast")).toContainText("Undone.");
});
