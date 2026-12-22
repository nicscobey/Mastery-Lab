import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { pdf, png } from "./test-files";

// Files and pictures stored in STEMwise (docs/resources-design.md §3, R2):
// 1. The teacher attaches a PDF and a picture to Moles practice's
//    instructions (straight to storage, no address needed), describes the
//    picture and makes it medium. It saves on its own and is there after a
//    reload. Class settings shows the storage used.
// 2. The student sees the picture (it really loads) and the PDF's card;
//    Open gives the PDF itself, from a link made for them.
// Runs after 63 in lane c (both change Moles practice's instructions).
const { chem } = seed;
const practiceUrl = `/classes/${chem.id}/practice/${chem.practice.molesPractice}`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

test("1. the teacher attaches a PDF and a picture; they save, and the storage meter counts them", async ({ page, browserName }) => {
  await page.goto(`${practiceUrl}?tab=settings`);
  const field = page.getByTestId("instructions-field");
  const box = page.getByTestId("instructions-editor-box");
  await expect(box).toBeEditable();
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Bring your lab sheet. ");

  const input = page.getByTestId("instructions-editor-file-input");
  // Not a kind STEMwise stores: said plainly, nothing added.
  await input.setInputFiles({ name: "page.html", mimeType: "text/html", buffer: Buffer.from("<p>hi</p>") });
  await expect(field.getByRole("alert")).toContainText("can't store that kind of file");

  await input.setInputFiles({ name: "Lab sheet.pdf", mimeType: "application/pdf", buffer: pdf(`lab sheet ${browserName}`) });
  await expect(box.getByTestId("editor-file-card")).toContainText("Lab sheet.pdf");
  await expect(box.getByTestId("editor-file-card")).toContainText("PDF");

  await input.setInputFiles({ name: "flask.png", mimeType: "image/png", buffer: png(640, 480, browserName === "webkit" ? [30, 90, 200] : [200, 90, 30]) });
  const picture = box.getByTestId("editor-file-picture");
  await expect(picture.locator("img")).toBeVisible();
  await expect(picture).toContainText("No description yet");
  await picture.getByTestId("file-picture-alt").fill("A flask of blue liquid");
  await picture.getByTestId("file-picture-size").selectOption("medium");
  await expect(picture).not.toContainText("No description yet");

  await expect(field.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(box.getByTestId("editor-file-card")).toContainText("Lab sheet.pdf");
  await expect(box.getByTestId("file-picture-alt")).toHaveValue("A flask of blue liquid");
  await expect(box.getByTestId("file-picture-size")).toHaveValue("medium");

  await page.goto(`/classes/${chem.id}/settings`);
  await expect(page.getByTestId("storage-used")).toContainText(/(KB|MB|under 1 MB) of 10 GB used/);
});

test("2. the student sees the picture and opens the PDF from a link made for them", async ({ browser }) => {
  const context = await browser.newContext({ storageState: authFile("student") });
  const student = await context.newPage();
  await student.goto(`/assignments/${chem.assignments.molesP2}`);
  const shown = student.getByTestId("practice-instructions");
  await expect(shown).toContainText("Bring your lab sheet.");
  const img = shown.getByRole("img", { name: "A flask of blue liquid" });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await expect(shown.locator("figure.file-picture.size-medium")).toHaveCount(1);

  const card = shown.getByTestId("file-card");
  await expect(card).toContainText("Lab sheet.pdf");
  const open = card.getByRole("link", { name: /^Open/ });
  await expect(open).toHaveAttribute("target", "_blank");
  const href = await open.getAttribute("href");
  expect(href).toContain("/storage/v1/object/sign/content-files/");
  const res = await student.request.get(href!);
  expect(res.status()).toBe(200);
  expect((await res.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  const download = await card.getByRole("link", { name: /^Download/ }).getAttribute("href");
  expect(download).toContain("download=");
  await context.close();
});

// Dec 21 hand test: a picture added with the cursor in a bulleted list said
// Saved, then was gone after a reload. Runs last: it replaces the instructions.
test("3. a picture added inside a bulleted list are still there after a reload, and the student sees it", async ({ page, browser, browserName }) => {
  await page.goto(`${practiceUrl}?tab=settings`);
  const box = page.getByTestId("instructions-editor-box");
  await expect(box).toBeEditable();
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("- Look at the flask.");
  await expect(box.locator("li")).toContainText("Look at the flask.");
  const input = page.getByTestId("instructions-editor-file-input");
  await input.setInputFiles({ name: "listed.png", mimeType: "image/png", buffer: png(320, 240, browserName === "webkit" ? [20, 160, 90] : [160, 20, 90]) });
  await expect(box.locator("li").getByTestId("editor-file-picture").locator("img")).toBeVisible();
  await box.locator("li").getByTestId("file-picture-alt").fill("A flask in a list");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(box.locator("li").getByTestId("file-picture-alt")).toHaveValue("A flask in a list");
  await expect(box.locator("li").first()).toContainText("Look at the flask.");

  const context = await browser.newContext({ storageState: authFile("student") });
  const student = await context.newPage();
  await student.goto(`/assignments/${chem.assignments.molesP2}`);
  const img = student.getByTestId("practice-instructions").getByRole("listitem").getByRole("img", { name: "A flask in a list" });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await context.close();
});
