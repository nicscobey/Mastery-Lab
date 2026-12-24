import { expect, test, type Page } from "@playwright/test";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { closeTour, graderDrawn, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// The Dec 21 production hand test (docs/review/prod-fixes-dec21.md), bug 1:
// on the live site the browser's own calls to the database (/rest/v1 and
// /auth/v1) were refused with 401 while the server's calls for the same
// teacher worked, so the grader never saved and adding a file to a unit said
// "You've been signed out". Here the browser's calls are refused the same
// way, and grading, a student switch, a download and adding a file must all
// still work: they go through the server now. Storage uploads stay in the
// browser (they worked on the live site).

test.describe.configure({ mode: "serial" });

/** Refuses every database and sign-in call the page itself makes, as the live site did, and counts them. */
async function refuseBrowserDatabase(page: Page): Promise<string[]> {
  const refused: string[] = [];
  await page.route(/\/(rest|auth)\/v1\//, (route) => {
    refused.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.fulfill({ status: 401, contentType: "application/json", body: '{"message":"refused in this test"}' });
  });
  return refused;
}

let g: GraderClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  g = await seedGraderClass({ students: 2, pages: 1, label: `g85-${browserName}`, rubric: false });
});

test("1. the grader saves a score and a note and opens another student, with the browser's database calls refused", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/login");
  await page.getByLabel("Email").fill(g.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  const refused = await refuseBrowserDatabase(page);

  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=results`);
  await page.getByTestId("hand-in-grade").click();
  await expect(page.getByTestId("grader")).toBeVisible();
  const saved = () => expect(page.getByTestId("grader-save")).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
  await graderDrawn(page);
  await page.getByTestId("grader-total").fill("4");
  await saved();
  await expect(page.getByTestId("grader-graded")).toHaveText("✓ Graded");
  await page.getByLabel("Note to the student").fill("Good work on the units.");
  await saved();

  // The next student loads too (it used to be read from the browser).
  const student = page.getByTestId("grader-student");
  await student.selectOption(g.students[1].id);
  await expect(student.locator("option:checked")).toContainText(g.students[1].name);
  await expect(page.getByTestId("grader-graded")).toHaveText("Not graded yet");
  await student.selectOption(g.students[0].id);
  await expect(student.locator("option:checked")).toContainText(g.students[0].name);
  await expect(page.getByTestId("grader-total")).toHaveValue("4");

  // A reload keeps it.
  await page.reload();
  await expect(page.getByTestId("grader-total")).toHaveValue("4");
  await expect(page.getByLabel("Note to the student")).toHaveValue("Good work on the units.");
  expect(refused.filter((r) => !r.includes("/auth/v1/token"))).toEqual([]);

  // On a slow computer the boxes show before the page's scripts arrive. They
  // take no typing until then, so a score can't vanish unsaved.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  await expect(page.getByTestId("grader-total")).toHaveValue("4");
  await expect(page.getByTestId("grader-total")).toBeDisabled();
  await expect(page.getByLabel("Note to the student")).toBeDisabled();
  release();
  await expect(page.getByTestId("grader-total")).toBeEnabled();
  await graderDrawn(page);
  await page.getByTestId("grader-total").fill("5");
  await saved();
  await page.reload();
  await expect(page.getByTestId("grader-total")).toHaveValue("5");
});

test.describe(() => {
  test.use({ storageState: authFile("teacher") });

  test("2. adding a file to a unit works with the browser's database calls refused", async ({ page, browserName }) => {
    test.setTimeout(90_000);
    const refused = await refuseBrowserDatabase(page);
    const name = `Prod fix files ${browserName}`;
    await page.goto(`/classes/${seed.chem.id}/units`);
    await closeTour(page);
    await page.locator("summary", { hasText: "+ New" }).click();
    await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
    await page.getByLabel("New unit").fill(name);
    await page.getByRole("button", { name: "Add unit" }).click();
    const here = unit(page, name);
    const toggle = here.getByRole("button", { name, exact: true });
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();

    await here.locator("summary", { hasText: "+ Add to unit" }).click();
    await here.getByTestId("add-file-here").click();
    const add = here.getByTestId("add-file");
    const pdf = Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n% 85 ${browserName} ${Date.now()}\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
    await add.getByTestId("file-input").setInputFiles({ name: "moles-sheet.pdf", mimeType: "application/pdf", buffer: pdf });
    await expect(add.getByTestId("file-chosen")).toContainText("PDF · moles-sheet.pdf", { timeout: 20_000 });
    await add.getByRole("button", { name: "Add file" }).click();
    const file = here.getByTestId("unit-row").and(page.locator('[data-kind="file"]'));
    await expect(file).toContainText("moles-sheet");
    await expect(page.getByText("You've been signed out")).toHaveCount(0);
    expect(refused.filter((r) => !r.includes("/auth/v1/token"))).toEqual([]);
  });
});
