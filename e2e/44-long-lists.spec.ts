import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, unitMenu } from "./helpers";
import { seed } from "./seed-data";

// A full-size class (docs/review/long-lists.md): 150 students, 1,200 grade
// cells, 240 skills and 1,205 questions. The database hands out 1,000 rows
// at a time, and refuses a request that names more than about 200 ids.

type Big = { email: string; courseId: string; unit: string; firstSkill: string; lastSkill: string };
let big: Big;

test.beforeAll(() => {
  test.setTimeout(120_000);
  big = JSON.parse(execFileSync("node", ["e2e/big-class-fixture.mjs", seed.password], { encoding: "utf8" }));
});

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(big.email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
});

/** Every grade cell on the page, in words. */
const cells = (page: Page) => page.getByTestId("grades-cell").allTextContents();

test("Grades: every student's cell is there, none left blank", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`/classes/${big.courseId}/grades?period=all`);
  await expect(page.getByTestId("grades-row")).toHaveCount(150);
  const all = await cells(page);
  expect(all).toHaveLength(1200);
  expect(all.filter((c) => !c.includes("Not started")).length).toBe(0);
});

test("the class opens with 240 skills, each with its real number of questions", async ({ page }) => {
  await page.goto(`/classes/${big.courseId}/units`);
  const counts = page.locator("li").filter({ hasText: /Skill \d{3}/ });
  await expect(counts).toHaveCount(240);
  await expect(counts.filter({ hasText: "5 of 10 questions needed" })).toHaveCount(239);
  await expect(counts.filter({ hasText: "10 questions" }).filter({ hasNotText: "needed" })).toHaveCount(1);
});

// Each tab reads only what it shows, so check the short lists against the class
// (before the tests below move skills out of the unit).
test("Dashboard, Students and Settings count the current unit's live skills and the published practice", async ({ page }) => {
  await page.goto(`/classes/${big.courseId}`);
  const skills = page.locator('main a[href*="/skills/"]');
  await expect(skills).toHaveCount(241);
  await expect(skills.first()).toHaveText("Skill 001");
  await expect(skills.last()).toHaveText("Shared from the other class");
  await page.goto(`/classes/${big.courseId}/students`);
  await expect(page.getByText("0 of 241 proficient").first()).toBeVisible();
  await page.goto(`/classes/${big.courseId}/settings`);
  await expect(page.locator('optgroup[label="One practice"] option')).toHaveText(Array.from({ length: 8 }, (_, i) => `Practice ${i + 1}`));
});

// Dec 21 hand test: an imported class with 37 units froze its Units page for
// 12 seconds. Every unit's menu listed every item in the class, open or not.
test("the Units page fills its long menus only when they're used, and they still move things", async ({ page }) => {
  await page.goto(`/classes/${big.courseId}/units`);
  const rowMenu = page.getByLabel("Move Skill 001 to another unit");
  await expect(rowMenu).toBeEnabled();
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill("Unit 2: Empty");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  const empty = page.getByRole("region", { name: "Unit 2: Empty", exact: true });
  await expect(empty).toBeVisible();
  await page.reload();
  await expect(rowMenu).toBeEnabled();
  // 251 rows and 2 units: before, over 500 options; now only each menu's own first line.
  // + New has the class's units once ("Goes in"), however many rows there are.
  await expect(page.getByTestId("goes-in").locator("option")).toHaveText(["Unit 1: Everything", "Unit 2: Empty", "No unit"]);
  const filled = page.locator('main select:not([data-testid="goes-in"]) option:not([disabled])').filter({ hasText: /Skill \d{3}|Practice \d|Unit \d/ });
  await expect(filled).toHaveCount(0);

  // The unit's menu lists everything once it's open, moves one, and empties again.
  await empty.locator("summary", { hasText: "+ Add to unit" }).click();
  const elsewhere = empty.getByLabel("Move here from elsewhere");
  await expect(elsewhere.locator("option:not([disabled])")).toHaveCount(251);
  await elsewhere.selectOption({ label: "Skill · Skill 002 (Unit 1: Everything)" });
  await expect(page.getByLabel("Move Skill 002 to another unit")).toHaveCount(0);
  await expect(empty).toContainText("1 skill");
  await expect(filled).toHaveCount(0);

  // A row's menu, by keyboard focus and by pointer.
  await rowMenu.focus();
  await expect(rowMenu.locator("option", { hasText: "Unit 2: Empty" })).toHaveCount(1);
  await rowMenu.selectOption({ label: "Unit 2: Empty" });
  await expect(empty).toContainText("2 skills");
  const third = page.getByLabel("Move Skill 003 to another unit");
  await third.hover();
  await expect(third.locator("option", { hasText: "Unit 2: Empty" })).toHaveCount(1);
});

// Dec 22: with no current unit, an imported class opened every unit at once.
test("with no current unit, only the first unit opens; the rest open when asked", async ({ page }) => {
  await page.goto(`/classes/${big.courseId}/units`);
  const toggle = (title: string) => page.getByRole("region", { name: title, exact: true }).getByRole("button", { name: title, exact: true });
  await unitMenu(page, "Unit 1: Everything", "Stop marking as current");
  await expect(page.getByText("Current", { exact: true })).toHaveCount(0);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill("Another unit");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(toggle("Another unit")).toBeVisible();
  await page.reload();
  await expect(toggle("Unit 1: Everything")).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("Another unit")).toHaveAttribute("aria-expanded", "false");
  await toggle("Another unit").click();
  await expect(toggle("Another unit")).toHaveAttribute("aria-expanded", "true");
});

test("the class's other pages open too", async ({ page }) => {
  for (const path of ["", "/students", `/skills/${big.lastSkill}`]) {
    await page.goto(`/classes/${big.courseId}${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/went wrong|couldn.t be loaded|could not load/i)).toHaveCount(0);
  }
});
