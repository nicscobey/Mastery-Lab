import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { madeUpCourse, zip } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// I1 (docs/canvas-grade-setup-design.md): Canvas's assignment groups, weights,
// late rules, points and due dates come over with the course, and graded
// assignments become hand-ins.

test.use({ storageState: authFile("importTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.importTeacher.email, name], { encoding: "utf8" }).trim();
/** Three weeks from now, so it's still to come whenever this runs. */
const due = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 21 * 86_400_000).toISOString().replace(".000Z", "Z");
const fileOf = () => ({ name: "kitchen-science-export.imscc", mimeType: "application/octet-stream", buffer: Buffer.from(zip(madeUpCourse({ grades: true, due }))) });
/** Drops the file in once the page is ready for it. */
const upload = async (page: Page) => {
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(fileOf());
};

test("grade setup comes over: categories, late rules, hand-ins with points, and due dates filled in when assigning", async ({ page, browserName }) => {
  test.setTimeout(150_000);
  const id = newClass(`Grade setup ${browserName}`);
  await page.goto(`/classes/${id}/import`);
  await upload(page);

  const setup = page.getByTestId("import-grades");
  await expect(setup).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("import-counts")).toContainText("3 hand-ins");
  await expect(setup.getByTestId("import-category")).toHaveCount(3);
  await expect(page.getByTestId("import-weight-total")).toHaveText("Total 100% ✓");
  await expect(setup).toContainText("10% off for each day late, never below 50%. Missing work counts as 0%.");
  await expect(setup.getByLabel("Where Old stuff goes")).toHaveValue("new");
  await expect(setup).toContainText("Stays out of the class grade while it’s worth 0%.");

  // Two categories with one name can't be made, and Import waits.
  const start = page.getByRole("button", { name: "Import", exact: true });
  const labs = setup.getByLabel("Category name for Labs");
  await labs.fill("tests");
  await expect(page.getByTestId("import-grades-problem")).toContainText("Two grade categories are called");
  await expect(start).toBeDisabled();
  await labs.fill("Kitchen labs");
  await expect(page.getByTestId("import-grades-problem")).toHaveCount(0);
  await setup.getByLabel("Kitchen labs weight, percent").fill("30");
  await expect(page.getByTestId("import-weight-total")).toHaveText("Total 90%: 10% to go");
  await setup.getByLabel("Tests weight, percent").fill("70");
  await expect(page.getByTestId("import-weight-total")).toHaveText("Total 100% ✓");

  // The on-paper ones all at once, then one by hand.
  await setup.getByTestId("import-paper").uncheck();
  await expect(page.getByTestId("import-counts")).toContainText("1 hand-in");
  await setup.getByTestId("import-paper").check();
  await expect(page.getByTestId("import-counts")).toContainText("3 hand-ins");

  await expect(page.getByTestId("save-status")).toContainText("Saved automatically");
  await page.reload();
  await expect(setup.getByLabel("Category name for Labs")).toHaveValue("Kitchen labs");
  await expect(setup.getByLabel("Kitchen labs weight, percent")).toHaveValue("30");

  await start.click();
  const report = page.getByTestId("import-report");
  await expect(report).toBeVisible({ timeout: 60_000 });
  const made = page.getByTestId("import-grades-made");
  await expect(made).toContainText("3 new grade categories.");
  await expect(made).toContainText("2 Canvas due dates kept.");

  // Bake a loaf: its instructions, points and category; Due is filled in.
  await report.getByText("3 hand-ins", { exact: true }).click();
  await report.getByRole("link", { name: "Bake a loaf" }).click();
  await page.waitForURL(/\/hand-ins\//);
  // The page itself, not only its address: WebKit stops a goto that comes while it's still arriving.
  await expect(page.getByTestId("hand-in-instructions-field")).toBeVisible();
  const loaf = page.url().split("?")[0];
  await page.goto(`${loaf}?tab=periods`);
  await expect(page.getByTestId("canvas-due")).toContainText("Due is filled in from Canvas");
  await page.getByTestId("hand-in-assign").getByRole("checkbox", { name: "Period 1" }).check();
  await page.getByTestId("hand-in-assign-submit").click();
  await page.getByRole("button", { name: "Open now" }).click();
  await expect(page.getByTestId("hand-in-assign")).toHaveCount(0, { timeout: 20_000 });

  // The eye on Units fills it in too.
  await page.goto(`/classes/${id}/units`);
  await page.getByTestId("unit-row").filter({ hasText: "Week 1 test" }).getByRole("button", { name: "Hidden from students. Click to show." }).click();
  await expect(page.getByTestId("show-panel").getByTestId("canvas-due")).toBeVisible();

  // The class has the categories, weights and late rules.
  await page.goto(`/classes/${id}/settings`);
  await expect(page.locator('input[value="Kitchen labs"]')).toBeVisible();
  await expect(page.getByText("Total 100% ✓")).toBeVisible();
});

test("a class with its own categories keeps them, and same-named groups go in them", async ({ page, browserName }) => {
  test.setTimeout(150_000);
  const id = newClass(`Own grade setup ${browserName}`);
  await page.goto(`/classes/${id}/import`);
  await upload(page);
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });

  // Again: now the class has Labs and Tests, and its own late rules.
  await page.getByRole("button", { name: "Import from Canvas again" }).click();
  await upload(page);
  const setup = page.getByTestId("import-grades");
  await expect(setup).toBeVisible({ timeout: 40_000 });
  await expect(setup).toContainText("Your class already has grade categories.");
  await expect(setup.getByLabel("Where Labs goes").locator("option:checked")).toHaveText("Labs");
  // The class's late rules are the same as Canvas's by now: nothing to ask.
  await expect(setup.getByTestId("import-late")).toHaveCount(0);
});
