import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// Link and File items in a unit's list (docs/units-page-design.md §2, U3).
// In its own unit per browser, so Chromium and WebKit don't meet:
// 1. The teacher adds a link (a script address and a Canvas address are
//    refused in plain words; a bare address gets https://), edits it, uploads
//    a PDF as a File item and renames it. Both start hidden, show the site's
//    name or the file's kind and size, and stay after a reload.
// 2. Shown with their eyes, the student (Period 2) sees the link (opening in
//    a new tab) and the file, and opens the file's page: the PDF in the
//    viewer, with Download. Hidden again, the file's page is gone for the
//    student. Removing the link takes it away.
// Lane b, after 72.
const { chem } = seed;
const units = `/classes/${chem.id}/units`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

const unitName = (browserName: string) => `Links ${browserName}`;
const rows = (page: Page, browserName: string) => unit(page, unitName(browserName)).getByTestId("unit-row");
const row = (page: Page, browserName: string, kind: "link" | "file") => rows(page, browserName).and(page.locator(`[data-kind="${kind}"]`));
/** A small real PDF, different per browser (files are stored once per teacher, by their bytes). */
const pdf = (browserName: string) =>
  Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n% ${browserName} ${Date.now()}\ntrailer<</Root 1 0 R>>\n%%EOF\n`);

async function openHere(page: Page, browserName: string) {
  const here = unit(page, unitName(browserName));
  const toggle = here.getByRole("button", { name: unitName(browserName), exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return here;
}

test("1. a link (bad addresses refused) and a file, edited in place; hidden at first; kept after a reload", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill(unitName(browserName));
  await page.getByRole("button", { name: "Add unit" }).click();
  const here = await openHere(page, browserName);

  // Link, under "Things to read or watch".
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-link-here").click();
  const form = here.getByTestId("add-link");
  await expect(form.getByLabel("Web address")).toBeFocused();
  await form.getByLabel("Web address").fill("javascript:alert(1)");
  await form.getByLabel("Title").fill("Gas sim");
  await form.getByRole("button", { name: "Add link" }).click();
  await expect(form.getByRole("alert")).toHaveText("Use a web address that starts with https://.");
  await form.getByLabel("Web address").fill("https://myschool.instructure.com/courses/1/pages/gas");
  await form.getByRole("button", { name: "Add link" }).click();
  await expect(form.getByRole("alert")).toContainText("students don't use Canvas");
  await form.getByLabel("Web address").fill("phet.colorado.edu/en/simulations/gas-properties");
  await form.getByLabel("Web address").press("Enter");
  const link = row(page, browserName, "link");
  await expect(link).toHaveAttribute("data-hidden", "");
  await expect(link).toContainText("Hidden from students");
  await expect(link.getByTestId("row-detail")).toContainText("phet.colorado.edu");
  const a = link.getByTestId("link-item");
  await expect(a).toHaveAttribute("href", "https://phet.colorado.edu/en/simulations/gas-properties");
  await expect(a).toHaveAttribute("target", "_blank");

  // Edit link from its ⋯ menu.
  await link.getByLabel("More for Gas sim").click();
  await page.getByRole("menuitem", { name: "Edit link" }).click();
  await link.getByTestId("edit-link").getByLabel("Title").fill(`PhET gas properties (${browserName})`);
  await link.getByRole("button", { name: "Save" }).click();
  await expect(link.getByTestId("link-item")).toContainText(`PhET gas properties (${browserName})`);

  // File: upload a PDF; its title comes from its name, then changed.
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-file-here").click();
  const add = here.getByTestId("add-file");
  await expect(add.getByRole("button", { name: "Add file" })).toBeDisabled();
  await add.getByTestId("file-input").setInputFiles({ name: "gas_lab-sheet.pdf", mimeType: "application/pdf", buffer: pdf(browserName) });
  await expect(add.getByTestId("file-chosen")).toContainText("PDF · gas_lab-sheet.pdf", { timeout: 20_000 });
  await expect(add.getByLabel("Title")).toHaveValue("gas lab-sheet");
  await add.getByLabel("Title").fill(`Lab sheet (${browserName})`);
  await add.getByRole("button", { name: "Add file" }).click();
  const file = row(page, browserName, "file");
  await expect(file).toContainText(`Lab sheet (${browserName})`);
  await expect(file).toContainText("Hidden from students");
  await expect(file.getByTestId("row-detail")).toContainText("PDF · 1 KB");

  // Rename file.
  await file.getByLabel(`More for Lab sheet (${browserName})`).click();
  await page.getByRole("menuitem", { name: "Rename file" }).click();
  await file.getByTestId("edit-link").getByLabel("Title").fill(`Gas lab sheet (${browserName})`);
  await file.getByTestId("edit-link").getByLabel("Title").press("Enter");
  await expect(file).toContainText(`Gas lab sheet (${browserName})`);

  // The teacher's file page says it's hidden.
  await file.getByRole("link", { name: `Gas lab sheet (${browserName})` }).click();
  await expect(page.getByTestId("unit-file-title")).toHaveText(`Gas lab sheet (${browserName})`);
  await expect(page.getByTestId("unit-file-note")).toContainText("Hidden from students");
  await expect(page.getByTestId("unit-file-pdf")).toBeVisible();

  // All of it stays.
  await page.goto(units);
  await openHere(page, browserName);
  await expect(rows(page, browserName)).toHaveCount(2);
  await expect(row(page, browserName, "link").getByTestId("link-item")).toContainText(`PhET gas properties (${browserName})`);
  await expect(row(page, browserName, "file")).toContainText(`Gas lab sheet (${browserName})`);
});

test("2. shown with their eyes, the student opens the link and the file; hidden again, the file is gone; Remove", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  await openHere(page, browserName);
  for (const kind of ["link", "file"] as const) {
    const r = row(page, browserName, kind);
    await r.getByRole("button", { name: "Hidden from students. Click to show." }).click();
    await expect(r.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();
  }

  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  const student = await context.newPage();
  await student.goto(`/classes/${chem.id}/work`);
  await closeTour(student);
  const group = student.getByTestId("student-unit").filter({ hasText: unitName(browserName) });
  await expect(group).toBeVisible();
  if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
  const link = group.getByTestId("student-link");
  await expect(link).toContainText(`PhET gas properties (${browserName})`);
  await expect(link).toContainText("phet.colorado.edu");
  const out = link.getByRole("link", { name: `PhET gas properties (${browserName}) (opens in a new tab)` });
  await expect(out).toHaveAttribute("href", "https://phet.colorado.edu/en/simulations/gas-properties");
  await expect(out).toHaveAttribute("target", "_blank");
  const file = group.getByTestId("student-file");
  await expect(file).toContainText("PDF · 1 KB");
  await file.getByRole("link", { name: `Gas lab sheet (${browserName})` }).click();
  await expect(student.getByTestId("unit-file-title")).toHaveText(`Gas lab sheet (${browserName})`);
  await expect(student.getByTestId("unit-file-note")).toHaveCount(0);
  await expect(student.getByTestId("unit-file-pdf")).toBeVisible();
  await expect(student.getByTestId("unit-file-download")).toBeVisible();
  // U4: "← Unit" at the top; links aren't stops in Next / Previous (they open another site).
  await expect(student.getByTestId("item-unit-link").filter({ visible: true })).toHaveText(`← ${unitName(browserName)}`);
  await expect(student.getByTestId("item-steps").filter({ visible: true })).not.toContainText("PhET gas properties");
  const fileUrl = student.url();

  // Hidden again: the student's link to the file's page goes nowhere.
  const fileRow = row(page, browserName, "file");
  await fileRow.getByRole("button", { name: "Shown to students. Click to hide." }).click();
  await expect(fileRow.getByRole("button", { name: "Hidden from students. Click to show." })).toBeVisible();
  await student.goto(fileUrl);
  await expect(student.getByTestId("unit-file")).toHaveCount(0);
  await expect(student.getByText(/could not be found|not found/i).first()).toBeVisible();

  // Remove the link: gone for both.
  const linkRow = row(page, browserName, "link");
  await linkRow.getByLabel(/^More for /).click();
  await page.getByRole("menuitem", { name: "Remove link" }).click();
  await acceptConfirm(page, `Remove the link “PhET gas properties (${browserName})”? Students won't see it any more.`);
  await expect(rows(page, browserName)).toHaveCount(1);
  await student.goto(`/classes/${chem.id}/work`);
  const again = student.getByTestId("student-unit").filter({ hasText: unitName(browserName) });
  // Only the hidden file is left, so the unit has nothing for the student.
  await expect(again).toHaveCount(0);
  await context.close();
});
