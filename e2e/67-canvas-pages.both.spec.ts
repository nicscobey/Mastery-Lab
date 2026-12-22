import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { madeUpCourse, zip } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// R5 (docs/resources-design.md §6; docs/review/canvas-pages.md): the made-up
// course with its pages. During review the files the pages use upload; the
// front page, syllabus and spare files are listed for the whole class; after
// import the pages are draft resources whose pictures, files and links work,
// with nothing of Canvas's left in them.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();
const fileOf = () => ({ name: "kitchen-science-export.imscc", mimeType: "application/octet-stream", buffer: Buffer.from(zip(madeUpCourse({ pages: true }))) });
const filesReady = (page: Page) => page.getByTestId("import-files-ready");
const total = (page: Page, name: string) => page.getByTestId("import-report").locator("dl > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");

test("pages, the front page, the syllabus and files come over as drafts, their files and links working", async ({ page, browserName }) => {
  test.setTimeout(150_000);
  const id = newClass(`Pages ${browserName}`);
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(fileOf());

  // Review: what's made, and the pages' files upload while the teacher looks.
  await expect(page.getByTestId("import-counts")).toContainText("resources and the syllabus", { timeout: 40_000 });
  await expect(filesReady(page)).toHaveText(/^Files for pages: 3 of 3 ready/, { timeout: 30_000 });
  const forClass = page.getByTestId("import-class-pages");
  await expect(forClass.getByTestId("import-page")).toHaveCount(3);
  await expect(forClass.getByLabel("Front page name")).toHaveValue("Start here");
  await expect(forClass).toContainText("Goes in the class's Syllabus tab, as a draft.");

  // Files nothing uses stay behind unless the teacher wants them.
  const leaveOut = page.getByTestId("import-leave-out-files");
  await expect(leaveOut).toBeChecked();
  await expect(page.getByText("1 file (1 KB) that no page links to.", { exact: false })).toBeVisible();
  await leaveOut.uncheck();
  await expect(filesReady(page)).toHaveText(/^Files for pages: 4 of 4 ready/, { timeout: 30_000 });

  // Pages in no module start unticked; an assignment says what it was.
  await page.getByRole("button", { name: /Not in a module/ }).click();
  const loose = page.getByRole("region", { name: "Not in a module" });
  await expect(loose.getByRole("checkbox", { name: "Import A page on its own" })).not.toBeChecked();
  await expect(loose.getByRole("checkbox", { name: "Import Bake a loaf" })).not.toBeChecked();
  await expect(loose).toContainText("In Canvas, students hand something in for this.");
  // One goes into a unit after all, so Mixing's link to it will work.
  const alone = loose.getByTestId("import-page").filter({ has: page.getByRole("checkbox", { name: "Import A page on its own" }) });
  await alone.getByRole("checkbox").check();
  await alone.getByLabel("Put in unit").selectOption({ label: "Week 2: Eggs" });
  await expect(loose.getByRole("checkbox", { name: "Import A page on its own" })).toHaveCount(0);

  // Saved with the import: a reload doesn't ask for the file again.
  await expect(page.getByTestId("save-status")).toContainText("Saved automatically");
  await page.reload();
  await expect(filesReady(page)).toHaveText(/^Files for pages: 4 of 4 ready/);
  await expect(page.getByTestId("import-files-file")).toHaveCount(0);

  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  // Bread notes, Mixing, A page on its own, Handouts' Files, Start here, Class files.
  await expect(total(page, "Resources")).toHaveText("6");
  await page.getByTestId("import-report").getByText("6 resources", { exact: true }).click();

  // Mixing: its picture, its PDF's card, its link to a practice; Canvas's link only words.
  await page.getByTestId("import-report").getByRole("link", { name: "Mixing" }).click();
  await expect(page.getByTestId("resource-status")).toContainText("Draft");
  const body = page.getByTestId("resource-editor");
  await expect(body.locator("img").first()).toBeVisible();
  await expect(body.getByTestId("editor-file-card")).toContainText("recipe.pdf");
  await expect(body.locator('a[href^="/go/practice/"]')).toHaveText("Egg practice");
  await expect(body.locator('a[href^="/go/resource/"]')).toHaveText("the page on its own");
  await expect(body).toContainText("Canvas grades");
  await expect(body.locator('a[href*="school.example.com"]')).toHaveCount(0);
  await expect(body.locator('a[href="https://example.org/mixing"]')).toHaveCount(1);
  await expect(body).not.toContainText("alert");

  // The syllabus tab has the syllabus, as a draft.
  await page.goto(`/classes/${id}/syllabus`);
  await expect(page.getByTestId("syllabus-status")).toContainText("Draft");
  await expect(page.getByTestId("syllabus-editor")).toContainText("Bring an apron to every lab.");

  // Importing again leaves them as they are.
  await page.goto(`/classes/${id}/import`);
  await page.getByRole("button", { name: "Import from Canvas again" }).click();
  await page.locator('input[type="file"]').setInputFiles(fileOf());
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
  await expect(filesReady(page)).toHaveText(/^Files for pages: 3 of 3 ready/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  await expect(total(page, "Resources")).toHaveText("0");
});
