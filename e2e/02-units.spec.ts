import { expect, test } from "@playwright/test";
import { acceptConfirm, moveTo, practiceIn, settled, skillsIn, unit, unitMenu } from "./helpers";
import { authFile, seed } from "./seed-data";

// Browser test list items 10-18: the Units tab. Runs in order: each test
// starts from where the last one left the class.
test.use({ storageState: authFile("teacher") });
test.describe.configure({ mode: "serial" });
const { chem, phys } = seed;
const units = `/classes/${chem.id}/units`;

test.beforeEach(async ({ page }) => {
  await page.goto(units);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(chem.name);
});

test("17-18. rows: periods, dates vary, hidden, skills needing questions", async ({ page }) => {
  await settled(page);
  const moles = unit(page, "Unit 2: Moles");
  await expect(moles.getByText("Current", { exact: true })).toBeVisible();
  const row = moles.locator("li").filter({ hasText: "Moles practice" });
  await expect(row).toContainText("2 skills");
  await expect(row).toContainText("P2 · P3");
  await expect(row).toContainText("dates vary");
  await expect(row).toContainText(/Due /);
  const quiz = moles.locator("li").filter({ hasText: "Moles quiz" });
  // U1: one eye and "Hidden from students" in place of "Draft" and "Not assigned yet".
  await expect(quiz).toContainText("Hidden from students");
  await expect(quiz.getByRole("button", { name: "Hidden from students. Click to show." })).toBeVisible();
  await expect(moles.getByText("Skills in this unit (2)")).toBeVisible();
  await expect(moles.locator("li").filter({ hasText: "Mole conversions" })).toContainText("12 questions");

  // Past unit collapsed with a summary; the next unit too, "not started".
  await expect(unit(page, "Unit 1: Atoms")).toContainText("Done · 1 practice · 1 skill");
  await expect(unit(page, "Unit 1: Atoms").getByText("Atoms review")).toHaveCount(0);
  await expect(unit(page, "Unit 3: Gases")).toContainText("1 skill · not started");
  await unit(page, "Unit 3: Gases").getByRole("button", { name: "Unit 3: Gases" }).click();
  await expect(unit(page, "Unit 3: Gases").locator("li").filter({ hasText: "Gas laws" })).toContainText(
    "6 of 10 questions needed",
  );
  // No unit is last and open.
  await expect(skillsIn(page, "No unit")).toHaveText(["Significant figures"]);
  const headings = await page.getByRole("region").getByRole("heading", { level: 2 }).allTextContents();
  expect(headings.at(-1)).toBe("No unit");
});

test("16. search and the All / Practice / Skills chips", async ({ page }) => {
  await page.getByPlaceholder("Search this class").fill("gas");
  await expect(skillsIn(page, "Unit 3: Gases")).toHaveText(["Gas laws"]);
  await expect(unit(page, "Unit 2: Moles")).toHaveCount(0);
  await page.getByPlaceholder("Search this class").fill("");

  await page.getByRole("button", { name: "Practice", exact: true }).click();
  await expect(skillsIn(page, "Unit 2: Moles")).toHaveCount(0);
  await expect(practiceIn(page, "Unit 2: Moles")).toHaveText(["Moles practice", "Moles quiz"]);
  await page.getByRole("button", { name: "Skills", exact: true }).click();
  await expect(practiceIn(page, "Unit 2: Moles")).toHaveCount(0);
  await expect(skillsIn(page, "Unit 2: Moles")).toHaveText(["Mole conversions", "Molar mass"]);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(practiceIn(page, "Unit 2: Moles")).toHaveCount(2);
});

test("14a. ↑ and ↓ reorder skills and practice, and the order survives a reload", async ({ page }) => {
  // The new order shows before it's saved: wait for each save, or the reload cancels it.
  const save = async (name: string) => {
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === units);
    await page.getByRole("button", { name }).click();
    await (await saved).finished();
  };
  await save("Move Molar mass up");
  await expect(skillsIn(page, "Unit 2: Moles")).toHaveText(["Molar mass", "Mole conversions"]);
  await save("Move Moles practice down");
  await expect(practiceIn(page, "Unit 2: Moles")).toHaveText(["Moles quiz", "Moles practice"]);
  await page.reload();
  await expect(skillsIn(page, "Unit 2: Moles")).toHaveText(["Molar mass", "Mole conversions"]);
  await expect(practiceIn(page, "Unit 2: Moles")).toHaveText(["Moles quiz", "Moles practice"]);
});

test("14b. Move to… another unit", async ({ page }) => {
  await moveTo(page, "Move Moles quiz to another unit", "Unit 3: Gases");
  await expect(practiceIn(page, "Unit 2: Moles")).toHaveText(["Moles practice"]);
  await expect(unit(page, "Unit 3: Gases")).toContainText("1 practice · 1 lab · 1 skill · not started");
  await unit(page, "Unit 3: Gases").getByRole("button", { name: "Unit 3: Gases" }).click();
  await expect(practiceIn(page, "Unit 3: Gases")).toHaveText(["Moles quiz"]);
});

test("14c + 13. drag a skill into a unit; No unit disappears when empty", async ({ page }) => {
  const row = unit(page, "No unit").locator("li").filter({ hasText: "Significant figures" });
  await row.dragTo(unit(page, "Unit 2: Moles").getByRole("heading", { name: "Unit 2: Moles" }));
  await expect(skillsIn(page, "Unit 2: Moles")).toHaveText(["Molar mass", "Mole conversions", "Significant figures"]);
  await expect(unit(page, "No unit")).toHaveCount(0);

  // Drag onto a row: lands at that row's place.
  const sig = unit(page, "Unit 2: Moles").locator("li").filter({ hasText: "Significant figures" });
  await sig.dragTo(unit(page, "Unit 2: Moles").locator("li").filter({ hasText: "Molar mass" }));
  await expect(skillsIn(page, "Unit 2: Moles")).toHaveText(["Significant figures", "Molar mass", "Mole conversions"]);
});

test("10-11. + New → Unit, rename, mark current, stop marking", async ({ page }) => {
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill("Unit 4: Solutions");
  await page.getByRole("button", { name: "Add unit" }).click();
  await expect(unit(page, "Unit 4: Solutions")).toBeVisible();

  await unitMenu(page, "Unit 4: Solutions", "Rename");
  await page.getByLabel("Unit name").fill("Unit 4: Stoichiometry");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(unit(page, "Unit 4: Stoichiometry")).toBeVisible();

  await unitMenu(page, "Unit 3: Gases", "Mark as current");
  await expect(unit(page, "Unit 3: Gases").getByText("Current", { exact: true })).toBeVisible();
  await expect(unit(page, "Unit 2: Moles")).toContainText(/Done · 2 practice|Done · 1 practice/);
  await expect(unit(page, "Unit 4: Stoichiometry")).toContainText("Empty");
  await page.goto(`/classes/${chem.id}`);
  await expect(page.getByText(/Now teaching Unit 3: Gases/)).toBeVisible();
  await page.goto(units);

  await unitMenu(page, "Unit 3: Gases", "Stop marking as current");
  await expect(page.getByText("Current", { exact: true })).toHaveCount(0);
  // With no current unit, every unit is open.
  await expect(practiceIn(page, "Unit 1: Atoms")).toHaveText(["Atoms review"]);
  await page.goto(`/classes/${chem.id}`);
  await expect(page.getByText("No unit is marked Current")).toBeVisible();
  await page.goto(units);
  await unitMenu(page, "Unit 2: Moles", "Mark as current");
  await expect(unit(page, "Unit 2: Moles").getByText("Current", { exact: true })).toBeVisible();
});

test("11. move a unit up", async ({ page }) => {
  await unitMenu(page, "Unit 4: Stoichiometry", "Move unit up");
  await expect(page.getByRole("region").getByRole("heading", { level: 2 })).toHaveText([
    "Unit 1: Atoms",
    "Unit 2: Moles",
    "Unit 4: Stoichiometry",
    "Unit 3: Gases",
  ]);
});

test("15. + Add to unit → move here from elsewhere", async ({ page }) => {
  const target = unit(page, "Unit 4: Stoichiometry");
  await target.locator("summary", { hasText: "+ Add to unit" }).click();
  await target.getByLabel("Move here from elsewhere").selectOption({ label: "Practice · Moles quiz (Unit 3: Gases)" });
  await expect(target).toContainText(/1 practice/);
});

test("12. delete a unit: confirm text, contents move to No unit", async ({ page }) => {
  await unitMenu(page, "Unit 4: Stoichiometry", "Delete unit");
  await acceptConfirm(page, "Delete Unit 4: Stoichiometry? Its practice, labs and skills move to No unit. Nothing is lost.");
  await expect(unit(page, "Unit 4: Stoichiometry")).toHaveCount(0);
  await expect(practiceIn(page, "No unit")).toHaveText(["Moles quiz"]);
});

test("15. + Add to unit → New practice here lands in that unit", async ({ page }) => {
  const gases = unit(page, "Unit 3: Gases");
  await gases.locator("summary", { hasText: "+ Add to unit" }).click();
  await gases.getByRole("menuitem", { name: "New practice here" }).click();
  // A draft, its name ready to type (docs/one-page-builder-design.md §3). The first visit compiles the page in dev.
  await expect(page).toHaveURL(new RegExp(`/classes/${chem.id}/practice/[0-9a-f-]{36}(\\?new=1)?$`), { timeout: 90_000 });
  await expect(page.getByTestId("practice-name")).toBeFocused();
  await page.keyboard.type("Gas laws practice");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.goto(units);
  await unit(page, "Unit 3: Gases").getByRole("button", { name: "Unit 3: Gases" }).click();
  await expect(practiceIn(page, "Unit 3: Gases")).toContainText(["Gas laws practice"]);
});

test("10 + 13. a class with no units: Create your first unit; No unit goes when emptied", async ({ page }) => {
  await page.goto(`/classes/${phys.id}/units`);
  await expect(practiceIn(page, "No unit")).toHaveText(["Vectors practice"]);
  await page.getByRole("button", { name: "Create your first unit" }).click();
  await page.getByLabel("New unit").fill("Unit 1: Motion");
  await page.getByRole("button", { name: "Add unit" }).click();
  await expect(unit(page, "Unit 1: Motion")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create your first unit" })).toHaveCount(0);
  await moveTo(page, "Move Vectors practice to another unit", "Unit 1: Motion");
  await expect(practiceIn(page, "Unit 1: Motion")).toHaveText(["Vectors practice"]);
  await moveTo(page, "Move Vectors to another unit", "Unit 1: Motion");
  await expect(skillsIn(page, "Unit 1: Motion")).toHaveText(["Vectors"]);
  await expect(unit(page, "No unit")).toHaveCount(0);
});
