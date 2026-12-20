import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { madeUpCourse, png, zip, type ZipFile } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Canvas import of pictures, P2 (docs/number-and-picture-questions-design.md,
// "Canvas import of pictures"; docs/review/canvas-question-pictures.md): the
// made-up course with a real oven picture. During review the browser takes it
// out of the export, shrinks and uploads it ("Pictures: 1 of 1 ready"); a
// failed upload has Retry; after a reload the page asks for the same file;
// imported, the question shows its picture.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();
const withOven = (): ZipFile[] => madeUpCourse().map((f) => (f.name === "web_resources/oven.png" ? { ...f, data: png(640, 480) } : f));
const fileOf = (files: ZipFile[]) => ({ name: "kitchen-science-export.imscc", mimeType: "application/octet-stream", buffer: Buffer.from(zip(files)) });
const ready = (page: Page) => page.getByTestId("import-pictures-ready");
const importButton = (page: Page) => page.getByRole("button", { name: /^(Import|Getting pictures ready…)$/ });

async function open(page: Page, id: string) {
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
}

test("the oven picture comes over: ready during review, and on the question after import", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Oven ${browserName}`);
  await open(page, id);
  await page.locator('input[type="file"]').setInputFiles(fileOf(withOven()));
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
  await expect(ready(page)).toHaveText("Pictures: 1 of 1 ready", { timeout: 20_000 });
  await expect(importButton(page)).toHaveText("Import");
  // Saved with the import: a reload still has it, and doesn't ask for the file.
  await page.reload();
  await expect(ready(page)).toHaveText("Pictures: 1 of 1 ready");
  await expect(page.getByTestId("import-pictures-file")).toHaveCount(0);

  await importButton(page).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  await page.goto(`/classes/${id}/units`);
  await page.getByRole("link", { name: "Flour", exact: true }).first().click();
  const row = page.locator("li", { hasText: "What is this?" }).first();
  await row.locator("summary").click();
  const picture = row.getByTestId("question-picture");
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(640);
});

test("a failed upload has Retry, and Import waits for it", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Oven retry ${browserName}`);
  await open(page, id);
  let fail = true;
  await page.route("**/storage/v1/object/question-pictures/**", (route) => (fail ? route.abort() : route.continue()));
  await page.locator('input[type="file"]').setInputFiles(fileOf(withOven()));
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("1 picture didn’t upload.", { exact: false })).toBeVisible({ timeout: 20_000 });
  await expect(ready(page)).toHaveText("Pictures: 0 of 1 ready");
  await expect(importButton(page)).toHaveText("Getting pictures ready…");
  await expect(importButton(page)).toBeDisabled();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(ready(page)).toHaveText("Pictures: 1 of 1 ready", { timeout: 20_000 });
  await expect(importButton(page)).toBeEnabled();
});

test("after a reload before the pictures are ready, the page asks for the same file", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Oven reload ${browserName}`);
  await open(page, id);
  // The picture's upload never finishes, then the page is reloaded.
  await page.route("**/storage/v1/object/question-pictures/**", () => {});
  await page.locator('input[type="file"]').setInputFiles(fileOf(withOven()));
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("getting the rest", { exact: false })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await expect(page.getByText("Choose the same Canvas file to finish getting the pictures.", { exact: false })).toBeVisible();
  await expect(importButton(page)).toBeDisabled();
  // Not that one: a file without the picture.
  await page.getByTestId("import-pictures-file").setInputFiles(fileOf(madeUpCourse().filter((f) => f.name !== "web_resources/oven.png")));
  await expect(page.getByText("None of the pictures are in that file.", { exact: false })).toBeVisible();
  await page.getByTestId("import-pictures-file").setInputFiles(fileOf(withOven()));
  await expect(ready(page)).toHaveText("Pictures: 1 of 1 ready", { timeout: 20_000 });
  await expect(importButton(page)).toBeEnabled();
});
