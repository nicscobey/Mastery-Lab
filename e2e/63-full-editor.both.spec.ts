import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// The full editor in practice instructions (docs/resources-design.md §1, R1):
// 1. The teacher adds math, a table, a Note box and a YouTube video; it saves
//    on its own and is there after a reload. A link that can't be embedded
//    says why in plain words; broken math says so too.
// 2. The student sees the same: math drawn, the table, the box with its word,
//    and the video in a sandboxed frame STEMwise built, with an "open it"
//    link under it. Nothing from the stored HTML runs.
// 3. An item link that doesn't open for you says so plainly.
// These change Moles practice's instructions, so they run in order (last in lane c).
const { chem } = seed;
const practiceUrl = `/classes/${chem.id}/practice/${chem.practice.molesPractice}`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

test("1. the teacher adds math, a table, a box and a video; each saves on its own", async ({ page }) => {
  await page.goto(`${practiceUrl}?tab=settings`);
  const field = page.getByTestId("instructions-field");
  const box = page.getByTestId("instructions-editor-box");
  await expect(box).toBeEditable();
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Read this first. ");

  // Math: broken LaTeX is refused with a reason; good LaTeX is drawn.
  await field.getByRole("button", { name: "Math" }).click();
  const math = field.getByTestId("editor-panel-math");
  await math.getByLabel("Math (LaTeX)").fill("\\frac{1}{");
  await math.getByRole("button", { name: "Insert" }).click();
  await expect(math.getByRole("alert")).toContainText("This math can't be drawn yet");
  await math.getByLabel("Math (LaTeX)").fill("n = \\frac{m}{M}");
  await math.getByRole("button", { name: "Insert" }).click();
  await expect(math).toHaveCount(0);
  await expect(box.locator(".katex")).toHaveCount(1);

  // A table, then a Note box around a new paragraph.
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await field.getByRole("button", { name: "Table" }).click();
  await expect(box.locator("table th")).toHaveCount(3);
  await page.keyboard.type("Mass");
  await expect(field.getByRole("button", { name: "Add row" })).toBeVisible();

  // A link that isn't from a site that can be shown in the page is refused.
  await field.getByRole("button", { name: "Embed" }).click();
  const embed = field.getByTestId("editor-panel-embed");
  await embed.getByLabel("Link or embed code").fill("not a link");
  await embed.getByRole("button", { name: "Insert" }).click();
  await expect(embed.getByRole("alert")).toBeVisible();
  await embed.getByLabel("Link or embed code").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30");
  await embed.getByRole("button", { name: "Insert" }).click();
  await expect(box.getByTestId("editor-embed")).toContainText("YouTube");

  await box.locator("p").first().click();
  await field.getByRole("combobox", { name: "Box" }).selectOption("note");
  await expect(box.locator(".box-note")).toHaveCount(1);

  await expect(field.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(box.locator(".katex")).toHaveCount(1);
  await expect(box.locator("table")).toContainText("Mass");
  await expect(box.locator(".box-note")).toContainText("Read this first.");
  await expect(box.getByTestId("editor-embed")).toHaveCount(1);
});

test("2. the student sees math, the table, the box and the video in a sandboxed frame", async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile("student") });
  const student = await context.newPage();
  await student.goto(`/assignments/${chem.assignments.molesP2}`);
  const shown = student.getByTestId("practice-instructions");
  await expect(shown.locator(".katex")).toHaveCount(1);
  await expect(shown.locator("table")).toContainText("Mass");
  await expect(shown.locator(".box-note")).toContainText("Read this first.");
  const frame = shown.locator("figure.embed iframe");
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/);
  await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);
  await expect(frame).not.toHaveAttribute("sandbox", /allow-top-navigation(?!-by-user)/);
  await expect(shown.getByRole("link", { name: /open it in a new tab/i })).toHaveAttribute("href", /youtube\.com\/watch\?v=dQw4w9WgXcQ/);
  await expect(student.locator("body")).not.toContainText(/master/i);
  await context.close();
});

test("3. an item link that doesn't open for you says so", async ({ page }) => {
  await page.goto("/go/practice/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "This link doesn't open for you" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to Home" })).toBeVisible();
  await page.goto("/go/nothing/abc");
  await expect(page.getByRole("heading", { name: "This link doesn't open for you" })).toBeVisible();
});

test("4. the / menu inserts blocks by keyboard; a picture needs a description; math changes in place", async ({ page }) => {
  await page.goto(`${practiceUrl}?tab=settings`);
  const field = page.getByTestId("instructions-field");
  const box = page.getByTestId("instructions-editor-box");
  await expect(box).toBeEditable();
  await expect(box.locator(".katex")).toHaveCount(1);

  // "/" on an empty line opens the menu; arrows and Enter pick; the "/" isn't typed.
  await box.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  const menu = field.getByTestId("editor-slash-menu");
  await expect(menu.getByRole("listbox")).toBeFocused();
  await expect(menu.getByRole("option", { selected: true })).toHaveText("Heading");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await page.keyboard.type("Before you start");
  await expect(box.locator("h3")).toHaveText("Before you start");
  await expect(box).not.toContainText("/");

  // Escape closes the menu and leaves the line as it was.
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // A picture: refused without a description.
  await field.getByRole("button", { name: "Picture" }).click();
  const pic = field.getByTestId("editor-panel-picture");
  await pic.getByLabel("Picture address").fill("https://upload.wikimedia.org/wikipedia/commons/x.png");
  await pic.getByRole("button", { name: "Insert" }).click();
  await expect(pic.getByRole("alert")).toHaveText("Describe the picture for students who can't see it.");
  await pic.getByLabel(/Describe it/).fill("A balance with a beaker");
  await pic.getByRole("button", { name: "Insert" }).click();
  await expect(box.locator('img[alt="A balance with a beaker"]')).toHaveCount(1);

  // Click the math, then Math: it opens with its LaTeX, and Apply changes it.
  await box.locator(".rich-math").click();
  await field.getByRole("button", { name: "Math" }).click();
  const math = field.getByTestId("editor-panel-math");
  await expect(math.getByLabel("Math (LaTeX)")).toHaveValue("n = \\frac{m}{M}");
  await math.getByLabel("Math (LaTeX)").fill("m = n M");
  await math.getByRole("button", { name: "Apply" }).click();
  await expect(box.locator(".katex")).toHaveCount(1);
  await expect(box.locator(".rich-math")).toHaveAttribute("aria-label", "Math: m = n M");

  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(box.locator("h3")).toHaveText("Before you start");
  await expect(box.locator('img[alt="A balance with a beaker"]')).toHaveCount(1);
  await expect(box.locator(".rich-math")).toHaveAttribute("aria-label", "Math: m = n M");
});
