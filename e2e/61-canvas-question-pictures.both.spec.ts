import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { item, madeUpCourse, png, zip, type ZipFile } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Canvas import of pictures, P2 (docs/number-and-picture-questions-design.md,
// "Canvas import of pictures"; docs/review/canvas-question-pictures.md): the
// made-up course with a real oven picture. During review the browser takes it
// out of the export, shrinks and uploads it ("Pictures: 1 of 1 ready"); a
// failed upload has Retry; after a reload the page asks for the same file;
// imported, the question shows its picture. The single-quiz import (Skills ›
// Import from Canvas) does the same with a quiz's pictures
// (docs/review/quiz-import-pictures.md).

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
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await expect(page.getByText("Choose the same Canvas file to finish getting the pictures.", { exact: false })).toBeVisible();
  // Uploads work again only now: any sooner, and the held one could finish before the reload.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await expect(importButton(page)).toBeDisabled();
  // Not that one: a file without the picture.
  await page.getByTestId("import-pictures-file").setInputFiles(fileOf(madeUpCourse().filter((f) => f.name !== "web_resources/oven.png")));
  await expect(page.getByText("None of the pictures are in that file.", { exact: false })).toBeVisible();
  await page.getByTestId("import-pictures-file").setInputFiles(fileOf(withOven()));
  await expect(ready(page)).toHaveText("Pictures: 1 of 1 ready", { timeout: 20_000 });
  await expect(importButton(page)).toBeEnabled();
});

// ---- The single-quiz import ---------------------------------------------------

const quizPicture = (file: string, alt = "") => `<img src="$IMS-CC-FILEBASE$/Uploaded%20Media/${file}" alt="${alt}">`;
const quizFile = () => ({
  name: "kitchen-quiz-export.zip",
  mimeType: "application/zip",
  buffer: Buffer.from(
    zip([
      {
        name: "kitchen/kitchen.xml",
        data: `<?xml version="1.0" encoding="UTF-8"?>\n<questestinterop><assessment ident="kitchen" title="Kitchen tools"><section ident="root_section">${[
          item(`<p>Which tool is this?</p>${quizPicture("oven.png", "A small oven")}`, { choices: ["An oven", "A kettle", "A sink"] }),
          item("<p>Which one is the oven?</p>", { choices: [quizPicture("oven.png", "Oven"), "A kettle", "A sink"] }),
          item(`<p>Where did this go?</p>${quizPicture("gone.png")}`),
          item(`<p>Is this blurry?</p>${quizPicture("broken.png")}`),
          item("<p>Which is hot?</p>", { choices: ["Oven", "Fridge", "Freezer"] }),
        ].join("")}</section></assessment></questestinterop>`,
      },
      { name: "web_resources/Uploaded Media/oven.png", data: png(640, 480) },
      { name: "web_resources/Uploaded Media/broken.png", data: new Uint8Array(5_000).fill(7) },
    ]),
  ),
});

test("single-quiz import: a quiz's pictures are got ready in the preview and come over with the questions", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Quiz pictures ${browserName}`);
  // One file, used twice: each made-up question gets a new Canvas id each time it's made.
  const file = quizFile();
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(file);

  // The picture that isn't in the file stays behind at once; the one the browser can't open, once it's tried.
  await expect(ready(page)).toHaveText("Pictures: 1 of 2 ready", { timeout: 20_000 });
  await expect(page.getByTestId("import-pictures-unusable")).toHaveText("1 picture couldn’t be used, so its questions stay behind.");
  await expect(page.getByTestId("import-counts")).toContainText("3 ready to import, 2 skipped");
  await page.getByText("2 questions will be skipped").click();
  await expect(page.getByText("Its picture isn't in the export.")).toBeVisible();
  await expect(page.getByText("Its picture couldn't be used.")).toBeVisible();
  await page.getByText("Preview the 3 questions to import").click();
  await expect(page.getByTestId("import-preview-picture")).toHaveText(["Picture: A small oven", "Picture: Oven"]);

  await page.getByLabel("New skill title").fill("Kitchen tools");
  await page.getByRole("button", { name: "Import 3 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("3 imported", { exact: false })).toBeVisible();

  // On the skill, the question shows its picture, at its size.
  await page.getByRole("link", { name: "Open the skill" }).click();
  const row = page.locator("li", { hasText: "Which tool is this?" }).first();
  await row.locator("summary").click();
  const picture = row.getByTestId("question-picture");
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(640);

  // The same file again into the same skill: nothing is copied.
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(ready(page)).toHaveText("Pictures: 1 of 2 ready", { timeout: 20_000 });
  await page.getByRole("radio", { name: /A skill already in/ }).check();
  await page.getByLabel("Existing skill").selectOption({ label: "Kitchen tools" });
  await page.getByRole("button", { name: "Import 3 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("already in this skill, so not imported again")).toContainText("3");
});

test("single-quiz import: Import waits for the pictures, and a failed upload has Retry", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Quiz pictures retry ${browserName}`);
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  let fail = true;
  await page.route("**/storage/v1/object/question-pictures/**", (route) => (fail ? route.abort() : route.continue()));
  await page.locator('input[type="file"]').setInputFiles(quizFile());
  await expect(page.getByText("1 picture didn’t upload.", { exact: false })).toBeVisible({ timeout: 20_000 });
  const button = page.getByRole("button", { name: /^(Import 3 questions|Getting pictures ready…)$/ });
  await expect(button).toHaveText("Getting pictures ready…");
  await expect(button).toBeDisabled();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(ready(page)).toHaveText("Pictures: 1 of 2 ready", { timeout: 20_000 });
  await expect(button).toHaveText("Import 3 questions");
  await expect(button).toBeEnabled();
});
