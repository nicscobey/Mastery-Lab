import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Class settings › Gradebook & defaults (docs/one-page-builder-design.md §9),
// as the teacher with one class (Biology, no categories yet). Everything
// saves as it's changed: the pill, the "✓ Saved" checks, and a reload shows
// what was kept.

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("oneTeacher") });

const url = `/classes/${seed.bio.id}/settings`;
const pill = (page: Page) => page.getByTestId("save-status");
const rows = (page: Page) => page.getByTestId("category-row");
const names = async (page: Page) => rows(page).locator('input[aria-label$="name"]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
const savedNow = async (page: Page) => {
  await expect(pill(page)).toHaveAttribute("data-state", "saved");
};
/** Everything typed is kept, and new weights need their own click. */
const waitingNow = async (page: Page) => {
  await expect(pill(page)).toHaveAttribute("data-state", "waiting");
};

test("a new class has no categories: the tip, the empty state, and the starting set", async ({ page }) => {
  await page.goto(`/classes/${seed.bio.id}`);
  await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading", { name: "Gradebook & defaults" })).toBeVisible();
  await expect(page.getByTestId("one-time-tip")).toContainText("There’s no Save button");
  await expect(page.getByTestId("categories-empty")).toContainText("Set up your gradebook categories");
  await expect(pill(page)).toHaveText("✓ Saved automatically");

  await page.getByRole("button", { name: /Use Tests 40/ }).click();
  await savedNow(page);
  // No grades yet, and one click picked them: nothing waits.
  await expect(page.getByTestId("weights-waiting")).toHaveCount(0);
  expect(await names(page)).toEqual(["Tests", "Quizzes", "Labs", "Practice"]);
  await expect(page.getByTestId("weight-total")).toHaveText("Total 100% ✓");

  await page.getByTestId("one-time-tip").getByRole("button", { name: "Got it" }).click();
  await expect(page.getByTestId("one-time-tip")).toHaveCount(0);
  await page.waitForTimeout(500); // the tip's record is saved in the background
  await page.reload();
  expect(await names(page)).toEqual(["Tests", "Quizzes", "Labs", "Practice"]);
  await expect(page.getByTestId("one-time-tip")).toHaveCount(0);
});

test("names and order save as they change, and new weights wait; a check that fails says so", async ({ page }) => {
  // Reloading with new weights waiting: the browser asks first.
  page.on("dialog", (d) => void d.accept());
  await page.goto(url);
  await page.getByLabel("Tests weight, percent").fill("35");
  await expect(page.getByTestId("weight-total")).toHaveText("Total 95%: 5% to go");
  await waitingNow(page);
  await expect(page.getByTestId("categories").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");

  // Two with the same name: not saved, and it says why.
  await page.getByLabel("Category 2 name").fill("tests");
  await expect(page.getByTestId("categories-problem")).toHaveText("Not saved: Two categories are called “tests”.");
  await page.getByLabel("Category 2 name").fill("Quizzes and checks");
  await expect(page.getByTestId("categories-problem")).toHaveCount(0);
  await page.getByLabel("Quizzes and checks weight, percent").fill("30");
  await expect(page.getByTestId("weight-total")).toHaveText("Total 100% ✓");

  await page.getByRole("button", { name: "Move Labs up" }).click();
  await waitingNow(page);
  await page.reload();
  expect(await names(page)).toEqual(["Tests", "Labs", "Quizzes and checks", "Practice"]);
  await expect(page.getByLabel("Tests weight, percent")).toHaveValue("35");

  // The new weights are kept, and wait: Cancel brings back the old ones, and only them.
  const waiting = page.getByTestId("weights-waiting");
  await expect(waiting).toContainText("Grades still use the old weights");
  await expect(waiting).toContainText("The new ones would change no grades.");
  await expect(rows(page).first().getByTestId("weight-now")).toHaveText("Now 40%");
  await waiting.getByRole("button", { name: "Cancel" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(page.getByLabel("Tests weight, percent")).toHaveValue("40");
  expect(await names(page)).toEqual(["Tests", "Labs", "Quizzes and checks", "Practice"]);
  await page.getByLabel("Tests weight, percent").fill("35");
  await page.getByLabel("Quizzes and checks weight, percent").fill("30");
  await waiting.getByRole("button", { name: "Use these weights" }).click();
  await expect(page.getByTestId("toast")).toContainText("Grades use the new weights.");
  await expect(waiting).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Tests weight, percent")).toHaveValue("35");
  await expect(waiting).toHaveCount(0);

  // Without weights, the weights and the total are hidden. The switch waits too.
  await page.getByRole("switch", { name: /Weight the categories/ }).click();
  await waitingNow(page);
  await expect(page.getByTestId("weight-total")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("switch", { name: /Weight the categories/ })).toHaveAttribute("aria-checked", "false");
  await expect(waiting).toContainText("Grades still use the weights");
  await waiting.getByRole("button", { name: "Stop using weights" }).click();
  await expect(waiting).toHaveCount(0);
  await page.getByRole("switch", { name: /Weight the categories/ }).click();
  await expect(waiting).toContainText("Grades don’t use the weights yet");
  await waiting.getByRole("button", { name: "Use these weights" }).click();
  await expect(waiting).toHaveCount(0);
  await savedNow(page);
});

test("removing an empty category, then Undo; adding one", async ({ page }) => {
  await page.goto(url);
  await rows(page).filter({ has: page.locator('input[value="Practice"]') }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("toast")).toContainText("Removed “Practice”.");
  await savedNow(page);
  expect(await names(page)).toEqual(["Tests", "Labs", "Quizzes and checks"]);
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("toast")).toContainText("Undone.");
  await savedNow(page);
  await page.reload();
  expect(await names(page)).toEqual(["Tests", "Labs", "Quizzes and checks", "Practice"]);

  await page.getByRole("button", { name: "+ Add category" }).click();
  await expect(page.getByLabel("Category 5 name")).toBeFocused();
  await page.getByLabel("Category 5 name").fill("Projects");
  await savedNow(page);
  await page.reload();
  expect(await names(page)).toEqual(["Tests", "Labs", "Quizzes and checks", "Practice", "Projects"]);
});

test("course defaults: each saves on its own, with a check that fails shown next to it", async ({ page }) => {
  await page.goto(url);
  const defaults = page.getByTestId("course-defaults");
  const panel = defaults.getByRole("tabpanel", { name: "Assessments" });
  await panel.getByLabel("Gradebook category").selectOption({ label: "Quizzes and checks" });
  await savedNow(page);
  await panel.getByLabel("Time limit").fill("0");
  await expect(panel.getByText("Not saved: 1 to 300 minutes.")).toBeVisible();
  await panel.getByLabel("Time limit").fill("45");
  await expect(panel.getByText("Not saved: 1 to 300 minutes.")).toHaveCount(0);
  await savedNow(page);
  await panel.getByRole("radio", { name: "After the window closes" }).check();
  await savedNow(page);
  await panel.getByRole("checkbox", { name: "Solubility chart" }).check();
  await savedNow(page);

  // Arrow keys move between the tabs.
  await defaults.getByRole("tab", { name: "Assessments" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(defaults.getByRole("tab", { name: "Labs" })).toBeFocused();
  const labs = defaults.getByRole("tabpanel", { name: "Labs" });
  await labs.getByRole("radio", { name: /Completion/ }).check();
  await savedNow(page);
  await labs.getByLabel("Gradebook category").selectOption({ label: "Labs" });
  await savedNow(page);

  await page.reload();
  const again = page.getByTestId("course-defaults").getByRole("tabpanel", { name: "Assessments" });
  await expect(again.getByLabel("Gradebook category")).toHaveValue(/[0-9a-f-]{36}/);
  await expect(again.getByLabel("Gradebook category").locator("option:checked")).toHaveText("Quizzes and checks");
  await expect(again.getByLabel("Time limit")).toHaveValue("45");
  await expect(again.getByRole("radio", { name: "After the window closes" })).toBeChecked();
  await expect(again.getByRole("checkbox", { name: "Solubility chart" })).toBeChecked();
  await expect(again.getByRole("checkbox", { name: "Periodic table" })).toBeChecked();
  await page.getByTestId("course-defaults").getByRole("tab", { name: "Labs" }).click();
  await expect(page.getByTestId("course-defaults").getByRole("tabpanel", { name: "Labs" }).getByRole("radio", { name: /Completion/ })).toBeChecked();
});

test("a new item copies the defaults; removing a category with items asks where they go", async ({ page }) => {
  await page.goto(url);
  const practice = page.getByTestId("course-defaults").getByRole("tabpanel", { name: "Practice" });
  await page.getByTestId("course-defaults").getByRole("tab", { name: "Practice" }).click();
  await practice.getByLabel("Gradebook category").selectOption({ label: "Practice" });
  await savedNow(page);
  // A new practice (made as this teacher, like "+ Add to unit") lands in Practice.
  const made = JSON.parse(
    execFileSync("node", [path.join(__dirname, "gradebook-fixture.mjs"), seed.bio.id, "Cells practice"], { encoding: "utf8" }),
  ) as { activity: string; category: string | null };
  expect(made.category).not.toBeNull();

  await page.reload();
  const row = rows(page).filter({ has: page.locator('input[value="Practice"]') });
  // Order, name, weight, drop the lowest, items.
  await expect(row.getByRole("cell").nth(4)).toHaveText("1");
  // It's a draft, so the defaults can be applied to it. (There can be a second: spec 07 opens "New practice" and
  // leaves, which sometimes makes one first.)
  await page.getByTestId("course-defaults").getByRole("tab", { name: "Practice" }).click();
  await expect(practice.getByTestId("apply-to-drafts")).toContainText(/\d+ draft practices? (isn't|aren't) assigned yet/);

  await row.getByRole("button", { name: "Remove" }).click();
  const dialog = page.getByTestId("remove-category");
  await expect(dialog).toContainText("Remove “Practice”? It has 1 item.");
  await dialog.getByLabel("Move it to").selectOption({ label: "Not graded" });
  await dialog.getByRole("button", { name: "Move and remove" }).click();
  await expect(page.getByTestId("toast")).toContainText("Removed “Practice”; 1 item moved to Not graded.");
  await page.reload();
  expect(await names(page)).toEqual(["Tests", "Labs", "Quizzes and checks", "Projects"]);
  // The practice default followed it to Not graded.
  await page.getByTestId("course-defaults").getByRole("tab", { name: "Practice" }).click();
  await expect(practice.getByLabel("Gradebook category")).toHaveValue("");
});

test("phone width: nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await expect(page.getByTestId("course-defaults")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await settled(page);
  await page.screenshot({ path: path.join(screenshotDir, "38-class-settings-phone.png"), fullPage: true });
});
