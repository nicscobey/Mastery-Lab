import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, unit } from "./helpers";
import { seedNotesClass, UNIT, type NotesClass } from "./notes-seed";
import { seed } from "./seed-data";

// Notes made of a teacher's own files (docs/notes-design.md), in a class of
// their own per browser. Google is never called: its pages are answered here,
// and in a test build the made-up file's id says whether it's shared
// (lib/notes-check.ts).

test.describe.configure({ mode: "serial" });

let f: NotesClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedNotesClass(`n95-${browserName}`);
});

const doc = (id: string) => `https://docs.google.com/document/d/${id.padEnd(44, "0")}/edit?usp=sharing`;
const slides = (id: string) => `https://docs.google.com/presentation/d/${id.padEnd(44, "0")}/edit`;
const units = () => `/classes/${f.courseId}/units`;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const TITLE = "Parts of a cell";
let notesUrl = "";
const idOf = () => notesUrl.split("/").pop()!;

test.beforeEach(async ({ context }) => {
  await context.route(/^https:\/\/(docs|drive)\.google\.com\//, (route) => route.fulfill({ contentType: "text/html", body: "<title>Google</title><p>Google shows the file here.</p>" }));
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
/** Pictures to look at by hand: NOTES_SHOTS=folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.NOTES_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${name}.png`) });
}
/** Nothing runs off the side on a phone; then back to a computer. */
async function onPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, `${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
}
async function openUnit(page: Page) {
  await page.goto(units());
  await closeTour(page);
  const here = unit(page, UNIT);
  const toggle = here.getByRole("button", { name: UNIT, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  return here;
}
const row = (page: Page) => unit(page, UNIT).locator('[data-testid="unit-row"][data-kind="notes"]').filter({ hasText: TITLE });

test("1. notes from pasted links: a folder and a stranger's site are refused, a private page is caught", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  const here = await openUnit(page);
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-notes-here").click();
  const form = page.getByTestId("add-notes");
  await expect(form.getByTestId("notes-name")).toBeFocused();
  await form.getByTestId("add-notes-save").click();
  await expect(form.getByRole("alert")).toHaveText("Give the notes a name.");
  await form.getByTestId("notes-name").fill(TITLE);
  await form.getByTestId("add-notes-save").click();
  await expect(form.getByRole("alert")).toHaveText("Add at least one file.");

  const student = form.getByTestId("notes-part-student");
  const link = student.getByRole("textbox");
  await link.fill("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt");
  await link.blur();
  await expect(student).toContainText("That link goes to a folder.");
  await link.fill("https://example.com/notes");
  await link.blur();
  await expect(student).toContainText("Upload the file instead.");

  // Slides may stay private; the page students open may not.
  await form.getByTestId("notes-part-slides").getByRole("textbox").fill(slides("closedSlides"));
  await expect(form.getByTestId("notes-status-slides")).toContainText("This isn’t shared, and that’s fine.");
  await link.fill(doc("closedPage"));
  await expect(form.getByTestId("notes-status-student")).toContainText("Students can’t open this yet.");
  await expect(student.getByTestId("share-help")).toContainText("Anyone with the link");
  await shot(page, "add");
  await onPhone(page, "add");
  await student.getByRole("checkbox").check();
  await expect(form.getByTestId("notes-status-student")).toContainText("Shared with everyone at your school, you said.");
  await link.fill(doc("openPage"));
  await expect(form.getByTestId("notes-status-student")).toHaveText("Students can open this.");
  await expect(student.getByTestId("share-help")).toHaveCount(0);
  await form.getByTestId("notes-part-finished").getByRole("textbox").fill(doc("silentKey"));
  await expect(form.getByTestId("notes-status-finished")).toContainText("Google didn’t answer");
  await form.getByTestId("add-notes-save").click();
  await expect(form).toHaveCount(0);

  await expect(row(page)).toContainText("Hidden from students");
  await expect(row(page).getByTestId("present")).toHaveAttribute("href", /^https:\/\/docs\.google\.com\/presentation\/d\/closedSlides0+\/present$/);
  await shot(page, "units");
  await onPhone(page, "units");
  await row(page).getByRole("link", { name: TITLE, exact: true }).click();
  await expect(page.getByTestId("notes-page")).toBeVisible();
  notesUrl = page.url().split("?")[0];
});

test("2. its page: rename, another file (uploaded), show; what's in it stays", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await expect(page.getByTestId("notes-visible")).toContainText("Hidden from students");
  const finished = page.getByTestId("notes-card-finished");
  await finished.getByRole("button", { name: /Use a different file/ }).click();
  const change = page.getByTestId("change-part");
  await change.getByTestId("notes-upload-finished").setInputFiles({ name: "cell key.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(change).toContainText("cell key.pdf", { timeout: 20_000 });
  await change.getByTestId("change-part-save").click();
  await expect(change).toHaveCount(0);
  await expect(finished).toContainText("cell key.pdf");
  await expect(finished).toContainText("Students can’t see it until you give it to them.");

  await page.getByTestId("notes-title").fill(`${TITLE} (new)`);
  await expect(page.getByTestId("notes-page").getByText("Saved")).toBeVisible();
  await page.getByTestId("notes-title").fill(TITLE);
  await page.getByTestId("notes-title").blur();
  await expect(page.getByRole("heading", { level: 1, name: TITLE, exact: true })).toBeAttached();
  await shot(page, "page");
  await onPhone(page, "page");
});

test("3. hidden from students, then shown: the student page only, in every period", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  await expect(page.getByText(/could not be found|not found/i).first()).toBeVisible();

  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Students can see them");

  for (const email of [f.leo.email, f.student.email]) {
    await signIn(page, email);
    await page.goto(`/classes/${f.courseId}/work`);
    await closeTour(page);
    const group = page.getByTestId("student-unit").filter({ hasText: UNIT });
    await expect(group).toBeVisible();
    if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
    const item = group.getByTestId("student-notes");
    await expect(item).toContainText("Student page");
    await expect(item).not.toContainText("Finished");
    await item.getByRole("link", { name: TITLE, exact: true }).click();
    await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
  }
  await expect(page.getByTestId("notes-copy")).toHaveAttribute("href", /\/document\/d\/openPage0+\/copy$/);
  await expect(page.getByTestId("notes-pdf")).toHaveAttribute("href", /\/export\?format=pdf$/);
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
  // Asking for what they haven't got gives nothing away.
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
  expect(await page.content()).not.toContain("closedSlides");
  for (const part of ["slides", "finished"]) expect((await page.request.get(`/notes/${idOf()}/${part}`, { maxRedirects: 0 })).status(), part).toBe(404);
  await shot(page, "student");
  await onPhone(page, "student");
});

test("4. Present, come back, and give one period the finished page", async ({ page, context }) => {
  await signIn(page, f.teacherEmail);
  await openUnit(page);
  const opened = context.waitForEvent("page");
  await row(page).getByTestId("present").click();
  const deck = await opened;
  await expect(deck).toHaveURL(/\/present$/);
  await page.waitForTimeout(400); // long enough for the press itself to count as leaving
  await deck.close();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const give = page.getByTestId("give-notes");
  await expect(give).toBeVisible();
  await expect(give.getByTestId("give-notes-save")).toBeDisabled();
  // By keyboard.
  await give.getByRole("checkbox", { name: "Period 2" }).focus();
  await page.keyboard.press("Space");
  await shot(page, "give");
  await onPhone(page, "give");
  await expect(give.getByTestId("give-notes-save")).toHaveText("Give it to Period 2");
  await give.getByTestId("give-notes-save").press("Enter");
  await expect(give).toHaveCount(0);
  await expect(page.getByText("Period 2 has the finished page.").first()).toBeVisible();
  await page.goto(notesUrl);
  await expect(page.getByTestId("notes-given")).toHaveText("Period 2 has the finished page.");
});

test("5. Period 2 and their observer read it; Period 3 doesn't; taken back, it's gone", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Finished notes" }).click();
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "finished");
  await expect(page.getByTestId("notes-copy")).toHaveCount(0);
  await shot(page, "student-finished");

  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);

  await signIn(page, f.parent.email);
  await page.goto(`/family/${f.student.id}/classes/${f.courseId}/read/notes/${idOf()}`);
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages" }).getByRole("link")).toHaveText(["Student page", "Finished notes"]);
  await expect(page.getByTestId("notes-copy")).toHaveCount(0);
  await shot(page, "observer");
  await onPhone(page, "observer");

  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await page.getByTestId("give-open").click();
  await page.getByTestId("give-notes").getByRole("checkbox", { name: "Period 2" }).uncheck();
  await expect(page.getByTestId("give-notes-save")).toHaveText("Take it back from Period 2");
  await page.getByTestId("give-notes-save").click();
  await expect(page.getByTestId("notes-given")).toHaveCount(0);
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
});

test("6. in Materials, and removed from its unit", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(`/classes/${f.courseId}/materials`);
  await closeTour(page);
  await expect(page.getByTestId("material").filter({ visible: true }).filter({ hasText: TITLE })).toContainText("Notes");
  await openUnit(page);
  await row(page).getByLabel(`More for ${TITLE}`).click();
  await page.getByRole("menuitem", { name: "Remove notes" }).click();
  await acceptConfirm(page, `Remove the notes “${TITLE}”? Students won't see it any more. Your files stay where they are, in Google Drive or your storage.`);
  await expect(row(page)).toHaveCount(0);
  await page.goto(notesUrl);
  await expect(page.getByText(/could not be found|not found/i).first()).toBeVisible();
});
