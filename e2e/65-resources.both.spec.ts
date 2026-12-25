import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, material } from "./helpers";
import { authFile, seed } from "./seed-data";

// Resources in units (docs/resources-design.md §4, R3):
// 1. The teacher makes a resource from + New: its title is ready to type
//    over; the text has headings; it's shown with Moles practice. It saves on
//    its own and stays a draft: a student can't open it.
// 2. "Show to students": the student sees it in the unit, beside Moles
//    practice ("Stuck? Review:") on Home, the class page and the practice
//    page, and reads it with a table of contents.
// 3. Find finds it by a word in its text; Resources shows
//    only resources; Duplicate makes a draft copy, and Remove takes it away.
// Lane b, last (it links a resource to Moles practice).
const { chem } = seed;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

let resourceUrl = "";
let readUrl = "";
const titleOf = (browserName: string) => `Molar mass notes ${browserName}`;

async function asStudent(page: Page) {
  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  return { student: await context.newPage(), context };
}

test("1. a new resource: title, headings, shown with Moles practice; a draft students can't open", async ({ page, browserName }) => {
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByTestId("goes-in").selectOption({ label: "No unit" });
  await page.getByTestId("new-resource").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/classes\/[^/]+\/resources\/[0-9a-f-]{36}\?new=1$/);
  resourceUrl = page.url().replace(/\?new=1$/, "");

  const title = page.getByTestId("resource-title");
  await expect(title).toHaveValue("Untitled resource");
  await expect(title).toBeFocused();
  await page.keyboard.type(titleOf(browserName));
  await expect(page.getByTestId("resource-status")).toHaveText("Resource · Draft");

  const box = page.getByTestId("resource-editor-box");
  await expect(box).toBeEditable();
  await box.click();
  await page.keyboard.type("## What a mole is");
  await page.keyboard.press("Enter");
  await page.keyboard.type("A mole is 6.022e23 particles of avogadrium.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Molar mass");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Add up the atomic masses.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("### Worked example");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Water is 18.02 g/mol.");
  await expect(box.locator("h2")).toHaveCount(2);
  await expect(box.locator("h3")).toHaveCount(1);

  const showWith = page.getByTestId("show-with");
  await showWith.getByRole("checkbox", { name: /Moles practice/ }).check();
  await expect(showWith.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  await page.reload();
  await expect(page.getByTestId("resource-title")).toHaveValue(titleOf(browserName));
  await expect(page.getByTestId("resource-editor-box").locator("h2")).toHaveCount(2);
  await expect(page.getByTestId("show-with").getByRole("checkbox", { name: /Moles practice/ })).toBeChecked();

  // A draft: the student can't open it, and nothing links to it.
  readUrl = `/resources/${resourceUrl.split("/").pop()}`;
  const { student, context } = await asStudent(page);
  await student.goto(readUrl);
  await expect(student.getByRole("heading", { name: titleOf(browserName) })).toHaveCount(0);
  await student.goto(`/assignments/${chem.assignments.molesP2}`);
  await expect(student.getByRole("heading", { level: 1 })).toBeVisible();
  // (The other browser's resource may be shown there by now: only this one counts.)
  await expect(student.getByTestId("linked-resources").filter({ hasText: titleOf(browserName) })).toHaveCount(0);
  await context.close();
});

test("2. shown to students: in the unit, beside Moles practice, and read with a table of contents", async ({ page, browserName }) => {
  await page.goto(resourceUrl);
  await page.getByTestId("resource-visible").click();
  await expect(page.getByTestId("resource-status")).toHaveText("Resource · Visible");
  await expect(page.getByTestId("resource-visible")).toHaveText("Back to draft");
  await page.reload();
  await expect(page.getByTestId("resource-status")).toHaveText("Resource · Visible");

  // Preview as student: the same page, with a way back.
  await page.getByTestId("resource-preview").click();
  await expect(page.getByTestId("resource-preview-note")).toBeVisible();
  await page.getByRole("link", { name: "Back to editing" }).click();
  await expect(page).toHaveURL(resourceUrl);

  const { student, context } = await asStudent(page);
  const name = titleOf(browserName);

  await student.goto("/my-work");
  await closeTour(student);
  const homeRow = student.getByTestId("student-assignment").filter({ hasText: "Moles practice" });
  // The other browser's resource may be listed there too.
  await expect(homeRow.getByTestId("linked-resources")).toContainText("Stuck? Review:");
  await expect(homeRow.getByTestId("linked-resources").getByRole("link", { name })).toBeVisible();

  await student.goto(`/assignments/${chem.assignments.molesP2}`);
  await expect(student.getByTestId("linked-resources")).toContainText("Stuck? Review:");
  await student.getByTestId("linked-resources").getByRole("link", { name }).click();
  await expect(student).toHaveURL(readUrl);

  await expect(student.getByTestId("resource-read-title")).toHaveText(name);
  const contents = student.getByTestId("resource-contents");
  await expect(contents.getByRole("link")).toHaveText(["What a mole is", "Molar mass", "Worked example"]);
  await contents.getByRole("link", { name: "Worked example" }).click();
  await expect(student).toHaveURL(/#section-3$/);
  await expect(student.getByTestId("resource-text").locator("h3#section-3")).toBeInViewport();
  await expect(student.getByTestId("resource-preview-note")).toHaveCount(0);

  // The class page lists it to read. It was made from + New with no unit,
  // so it's in the "Other assignments" group, folded until opened.
  await student.goto(`/classes/${chem.id}/work`);
  const row = student.getByTestId("student-resource").filter({ hasText: name });
  await expect(row).toHaveCount(1);
  const group = student.getByTestId("student-unit").filter({ has: row });
  await expect(group.locator("summary")).toContainText("Other assignments");
  await group.locator("summary").click();
  // The student read it above, so it says so (U4).
  await expect(row.getByTestId("resource-opened")).toHaveText("✓ Opened");
  await expect(row.getByRole("link", { name: "Read again →" })).toHaveAttribute("href", readUrl);
  await context.close();
});

test("3. search finds it by its text; Resources filter; Duplicate makes a draft copy; Remove takes it away", async ({ page, browserName }) => {
  const name = titleOf(browserName);
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  await page.getByTestId("find").filter({ visible: true }).getByRole("combobox").fill("avogadrium");
  const panel = page.getByTestId("find-panel");
  await expect(panel.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  await expect(panel).not.toContainText("Moles practice");

  await page.goto(`/classes/${chem.id}/materials`);
  await page.getByRole("button", { name: "Resources", exact: true }).click();
  await expect(material(page, name)).toBeVisible();
  await expect(material(page, "Moles practice")).toHaveCount(0);

  await page.goto(resourceUrl);
  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByRole("button", { name: "Duplicate" }).click();
  // Next keeps the page it came from mounted but hidden: only what shows counts.
  const shown = (id: string) => page.getByTestId(id).filter({ visible: true });
  await expect(shown("resource-title")).toHaveValue(`Copy of ${name}`);
  await expect(shown("resource-status")).toHaveText("Resource · Draft");
  await expect(shown("resource-editor-box").locator("h2")).toHaveCount(2);
  const copyUrl = page.url().split("?")[0];
  expect(copyUrl).not.toBe(resourceUrl);

  await shown("more-menu").locator("summary").click();
  await page.getByRole("button", { name: "Remove from class" }).filter({ visible: true }).click();
  await acceptConfirm(page);
  await expect(page).toHaveURL(new RegExp(`/classes/${chem.id}/units$`));
  await page.goto(`/classes/${chem.id}/materials`);
  await expect(material(page, name)).toBeVisible();
  await expect(material(page, `Copy of ${name}`)).toHaveCount(0);
});
