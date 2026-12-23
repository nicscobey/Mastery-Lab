import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Pinned class resources and the Syllabus tab (docs/resources-design.md §4, R4):
// 1. The teacher writes the syllabus; it's a draft, so the student has no
//    Syllabus tab and the page says so. The filled-in blocks show below the
//    text; Units can be switched on and shows the class's units.
// 2. "Show to students": the student has the tab and reads the text and the
//    blocks, with Print.
// 3. A resource pinned and shown: at the top of the student's class page and
//    the teacher's Dashboard.
// Lane b, after 65.
const { chem } = seed;
const syllabusUrl = `/classes/${chem.id}/syllabus`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

async function asStudent(page: Page) {
  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  return { student: await context.newPage(), context };
}

test("1. the teacher writes a draft syllabus; filled-in blocks below; students can't see it yet", async ({ page, browserName }) => {
  await page.goto(`/classes/${chem.id}`);
  await closeTour(page);
  await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Syllabus" }).click();
  await expect(page).toHaveURL(syllabusUrl);
  // Both browsers share this class: the second starts by putting it back to a
  // draft with Units switched off (which also checks "Back to draft").
  const status = page.getByTestId("syllabus-status");
  await expect(status).toHaveText(/^Syllabus · (Draft|Visible)$/);
  if ((await status.textContent())?.includes("Visible")) {
    await page.getByTestId("syllabus-visible").click();
  }
  await expect(status).toHaveText("Syllabus · Draft");
  const unitsSwitch = page.getByTestId("syllabus-blocks").getByTestId("syllabus-showUnits");
  if (await unitsSwitch.isChecked()) {
    await unitsSwitch.uncheck();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  }

  const box = page.getByTestId("syllabus-editor-box");
  await expect(box).toBeEditable();
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(`## Welcome to chemistry ${browserName}`);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Bring a calculator every day.");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  const blocks = page.getByTestId("syllabus-blocks");
  await expect(blocks.getByTestId("syllabus-grading")).toContainText("How grades work");
  await expect(blocks.getByTestId("syllabus-late")).toContainText("Late and missing work");
  await expect(blocks.getByTestId("syllabus-units")).toHaveCount(0);
  await blocks.getByTestId("syllabus-showUnits").check();
  await expect(blocks.getByTestId("syllabus-units")).toContainText("Moles");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  await page.reload();
  await expect(page.getByTestId("syllabus-editor-box").locator("h2")).toContainText(`Welcome to chemistry ${browserName}`);
  await expect(page.getByTestId("syllabus-blocks").getByTestId("syllabus-showUnits")).toBeChecked();

  const { student, context } = await asStudent(page);
  await student.goto(`/classes/${chem.id}`);
  await closeTour(student);
  await expect(student.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Syllabus" })).toHaveCount(0);
  await student.goto(syllabusUrl);
  await expect(student.getByTestId("syllabus-none")).toHaveText("Your teacher hasn’t shared a syllabus yet.");
  await context.close();
});

test("2. shown to students: the tab, the text and the blocks, ready to print", async ({ page, browserName }) => {
  await page.goto(syllabusUrl);
  await page.getByTestId("syllabus-visible").click();
  await expect(page.getByTestId("syllabus-status")).toHaveText("Syllabus · Visible");

  await page.getByTestId("syllabus-preview").click();
  await expect(page.getByTestId("syllabus-preview-note")).toContainText("what students see");
  await expect(page.getByTestId("syllabus-read")).toContainText(`Welcome to chemistry ${browserName}`);

  const { student, context } = await asStudent(page);
  await student.goto(`/classes/${chem.id}`);
  await student.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Syllabus" }).click();
  await expect(student).toHaveURL(syllabusUrl);
  const read = student.getByTestId("syllabus-read");
  await expect(read.getByTestId("syllabus-text")).toContainText("Bring a calculator every day.");
  await expect(read.getByTestId("syllabus-grading")).toBeVisible();
  await expect(read.getByTestId("syllabus-late")).toContainText("Late work gets no credit until your teacher changes the grade");
  await expect(read.getByTestId("syllabus-units")).toContainText("Moles");
  await expect(read.getByTestId("print-now")).toBeVisible();
  await context.close();
});

test("3. a pinned, visible resource sits at the top of the class page for students and the teacher", async ({ page, browserName }) => {
  const title = `Supply list ${browserName}`;
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByTestId("new-resource").filter({ visible: true }).click();
  await expect(page.getByTestId("resource-title")).toBeFocused();
  await page.keyboard.type(title);
  await page.getByTestId("resource-pinned").check();
  await expect(page.getByTestId("pin-field").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // Pinned but still a draft: the teacher sees it marked Draft; students don't see it.
  await page.goto(`/classes/${chem.id}`);
  const mine = page.getByTestId("pinned-resources");
  await expect(mine.getByRole("link", { name: title })).toBeVisible();
  await expect(mine.getByRole("listitem").filter({ hasText: title })).toContainText("Draft");
  const { student, context } = await asStudent(page);
  await student.goto(`/classes/${chem.id}`);
  await expect(student.getByRole("link", { name: title })).toHaveCount(0);

  await mine.getByRole("link", { name: title }).click();
  await page.getByTestId("resource-visible").click();
  await expect(page.getByTestId("resource-status")).toHaveText("Resource · Visible");

  await student.reload();
  const pinned = student.getByTestId("pinned-resources");
  await expect(pinned).toContainText("Class resources");
  await pinned.getByRole("link", { name: title }).click();
  await expect(student.getByTestId("resource-read-title")).toHaveText(title);
  await context.close();
});
