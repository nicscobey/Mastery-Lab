import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { authFile, seed } from "./seed-data";
import { acceptConfirm, closeTour, settled, unit } from "./helpers";

// Photo hand-in, H1 (docs/hand-in-grader-calendar-design.md, Part 1;
// docs/review/photo-hand-in.md): the teacher makes a hand-in from the Units
// tab and assigns it; the student adds photos and a PDF, the blurry and dark
// photos are flagged and keep Hand in off until removed, the draft survives a
// reload, they hand in and see exactly the PDF the teacher sees, then hand in
// again; the teacher's Results link opens the PDF. Photos are the
// handwriting fixtures in lib/hand-in/test/fixtures.

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
const fixtures = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures");
const photo = (name: string) => path.join(fixtures, `${name}.jpg`);
let title = "";
let studentUrl = "";

async function twoPagePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const n of [1, 2]) doc.addPage([612, 792]).drawText(`Worksheet page ${n}`, { x: 72, y: 700, size: 24, font });
  return Buffer.from(await doc.save());
}

const cards = (page: Page) => page.getByTestId("draft-page");

test("1. the teacher makes a hand-in in a unit and assigns it", async ({ browser, browserName }) => {
  title = `Mole worksheet (${browserName} ${seed.tag})`;
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  const moles = unit(page, "Unit 2: Moles");
  await moles.locator("summary", { hasText: "+ Add to unit" }).click();
  await moles.getByRole("menuitem", { name: /^Hand-in here/ }).click();

  // The page drops ?new=1 once it has selected the name (builder-shell), so either address is right here.
  await expect(page).toHaveURL(/\/classes\/[^/]+\/hand-ins\/[0-9a-f-]{36}(\?new=1)?$/);
  const name = page.getByTestId("handin-name");
  await expect(name).toBeFocused();
  await name.fill(title);
  await name.press("Tab");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // The one editor (Full): a paragraph and a bulleted list.
  const editor = page.getByTestId("hand-in-instructions").locator("[contenteditable]");
  await editor.click();
  await page.keyboard.type("Do problems 1 to 6.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Hand in a photo of each page.");
  await page.getByTestId("handin-name").focus();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // Settings: 10 points to start; the photo check follows the class.
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByTestId("hand-in-points")).toHaveValue("10");
  await expect(page.getByTestId("hand-in-sharpness").getByLabel("Class setting (Normal)")).toBeChecked();
  await page.getByTestId("hand-in-points").fill("12");
  await page.getByTestId("hand-in-points").press("Enter");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // Periods & dates: Period 2 only, due in three days.
  await page.getByRole("tab", { name: "Periods & dates" }).click();
  const planner = page.getByTestId("hand-in-assign");
  for (const box of await planner.getByRole("checkbox").all()) {
    const label = (await box.locator("xpath=..").textContent()) ?? "";
    if (label.trim() === p2.label) await box.check();
    else await expect(box).not.toBeChecked();
  }
  const due = new Date(Date.now() + 3 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("hand-in-assign-due").fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await expect(page.getByTestId("hand-in-assign-submit")).toHaveText(`Open to ${p2.label} now`);
  await page.getByTestId("hand-in-assign-submit").click();
  await acceptConfirm(page, `Open to ${p2.label} now? Students can start right away.`);
  await expect(page.getByTestId(`hand-in-period-${p2.label}`)).toBeVisible();

  // Moving the due date waits for a click (docs/ux-principles.md §5): Cancel, then Move.
  const dueField = page.getByTestId(`hand-in-due-${p2.label}`);
  const was = await dueField.inputValue();
  const later = was.replace("T15:00", "T16:00");
  const waiting = page.getByTestId("dates-waiting");
  await dueField.fill(later);
  await expect(waiting).toContainText(`Not changed yet: ${p2.label} is still due`);
  await expect(page.getByTestId("save-status")).toHaveText("New changes not saved yet");
  await waiting.getByRole("button", { name: "Cancel" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(dueField).toHaveValue(was);
  await dueField.fill(later);
  await waiting.getByRole("button", { name: `Make ${p2.label} due at 4:00 PM` }).click();
  await expect(waiting).toHaveCount(0);
  await expect(page.getByTestId("save-status")).toHaveCount(0);
  await page.reload();
  await expect(dueField).toHaveValue(later);

  // On the Units tab: a Hand-in in Unit 2.
  await page.goto(`/classes/${chem.id}/units`);
  const row = unit(page, "Unit 2: Moles").getByRole("link", { name: title });
  await expect(row).toBeVisible();
  await ctx.close();
});

test("2. the student adds pages; blurry and dark ones keep Hand in off until removed", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  const page = await ctx.newPage();

  // My work: in what's due.
  await page.goto("/my-work");
  await closeTour(page);
  await settled(page);
  const onHome = page.locator('[data-testid="student-assignment"][data-kind="handin"]').filter({ hasText: title });
  await expect(onHome).toBeVisible();
  await onHome.getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  studentUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("hand-in-instructions")).toContainText("Do problems 1 to 6.");
  await expect(page.getByTestId("hand-in-instructions").getByRole("listitem")).toHaveText("Hand in a photo of each page.");
  await expect(page.getByText("Take a photo of each page of your work, or choose a PDF.")).toBeVisible();
  await expect(page.getByTestId("hand-in-submit")).toBeDisabled();

  // Three photos, then a two-page PDF.
  await page.getByTestId("file-input").setInputFiles([photo("sharp-1"), photo("blurry-1"), photo("dark-1")]);
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(3, { timeout: 30_000 });
  await page.getByTestId("file-input").setInputFiles({ name: "worksheet.pdf", mimeType: "application/pdf", buffer: await twoPagePdf() });
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(5, { timeout: 30_000 });
  await expect(page.getByTestId("draft-status")).toHaveText("✓ Saved as a draft");

  await expect(cards(page).nth(0)).toHaveAttribute("data-problem", "");
  await expect(cards(page).nth(1)).toHaveAttribute("data-problem", "blurry");
  await expect(cards(page).nth(1)).toContainText("Too blurry to read. Retake page 2.");
  await expect(cards(page).nth(2)).toHaveAttribute("data-problem", "dark");
  await expect(cards(page).nth(2)).toContainText("Too dark to read. Retake page 3.");
  await expect(cards(page).nth(3)).toContainText("Page 4");
  await expect(cards(page).nth(3)).toContainText("chosen file");
  await expect(page.getByTestId("retake-tip")).toHaveText("Hold still, tap the page to focus, use good light.");
  await expect(page.getByTestId("hand-in-submit")).toBeDisabled();
  await expect(page.getByTestId("hand-in-why")).toHaveText("Retake or remove the 2 pages marked in red.");

  // The draft is saved: a reload keeps every page and its check.
  await page.reload();
  await expect(cards(page)).toHaveCount(5);
  await expect(cards(page).nth(1)).toHaveAttribute("data-problem", "blurry");

  // Remove the two bad pages and turn the first.
  await cards(page).nth(1).getByTestId("page-remove").click();
  await expect(cards(page)).toHaveCount(4);
  await cards(page).nth(1).getByTestId("page-remove").click();
  await expect(cards(page)).toHaveCount(3);
  await cards(page).nth(0).getByTestId("page-rotate").click();
  await expect(page.getByTestId("draft-status")).toHaveText("✓ Saved as a draft");
  await expect(page.getByTestId("hand-in-submit")).toBeEnabled();
  await expect(page.getByTestId("hand-in-submit")).toHaveText("Hand in 3 pages");

  await page.reload();
  await expect(cards(page)).toHaveCount(3);
  await expect(cards(page).nth(0).getByRole("img", { name: "Page 1" })).toHaveAttribute("style", /rotate\(90deg\)/);
  await expect(page.getByTestId("hand-in-submit")).toHaveText("Hand in 3 pages");
  await ctx.close();
});

test("3. the student hands in, sees what the teacher sees, and hands in again", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  const page = await ctx.newPage();
  await page.goto(studentUrl);
  // The connection drops as they press it: the page stays, and says so.
  await ctx.setOffline(true);
  await page.getByTestId("hand-in-submit").click();
  await expect(page.getByText("Couldn't reach STEMwise. Check your connection, then try again.")).toBeVisible();
  await ctx.setOffline(false);
  await page.getByTestId("hand-in-submit").click();

  const receipt = page.getByTestId("hand-in-receipt");
  await expect(receipt).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("receipt-line")).toContainText(/Handed in .* · 3 pages · On time/);
  await expect(page.getByTestId("receipt-score")).toContainText("Not scored yet");
  await expect(page.getByTestId("pdf-pages")).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
  await expect(page.getByTestId("pdf-page")).toHaveCount(3);
  await expect(page.getByTestId("pdf-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });

  // Hand in again: a new draft that starts with the same pages; the first version is kept.
  await page.getByTestId("hand-in-again").click();
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Hand in again" })).toBeVisible();
  await page.getByTestId("hand-in-submit").click();
  await expect(page.getByTestId("receipt-line")).toContainText("version 2", { timeout: 30_000 });
  await expect(page.getByTestId("earlier-versions")).toContainText("Version 1");

  // Home: handed in.
  await page.goto("/");
  await settled(page);
  await ctx.close();
});

test("4. the teacher's Results list the hand-in with its PDF", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  await unit(page, "Unit 2: Moles").getByRole("link", { name: title }).click();
  await page.getByRole("tab", { name: "Results" }).click();
  const results = page.getByTestId("hand-in-results");
  const row = results.locator('[data-testid="hand-in-result-row"][data-status="handed_in"]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Handed in");
  const link = row.getByTestId("hand-in-pdf-link");
  await expect(link).toBeVisible();
  const res = await page.request.get((await link.getAttribute("href"))!);
  expect(res.ok()).toBe(true);
  const body = await res.body();
  expect(body.subarray(0, 5).toString()).toBe("%PDF-");
  const doc = await PDFDocument.load(body);
  expect(doc.getPageCount()).toBe(3);
  expect(doc.getPage(0).getRotation().angle).toBe(90);
  await expect(results.locator('[data-testid="hand-in-result-row"][data-status="not_yet"]').first()).toContainText("Not handed in");
  await ctx.close();
});

test("5. at phone width, the receipt fits the screen", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student"), viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(studentUrl);
  await expect(page.getByTestId("hand-in-receipt")).toBeVisible();
  await expect(page.getByTestId("hand-in-again")).toBeVisible();
  await expect(page.getByTestId("pdf-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await ctx.close();
});
