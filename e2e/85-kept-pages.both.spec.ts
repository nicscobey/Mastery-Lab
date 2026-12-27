import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, saveChanges } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Next.js keeps a page you leave and shows it again when you come back, but
// the editors on it are made anew. They must come back with what was typed,
// not with what the page opened with: typing on that older text saved it over
// the newer (docs/review/live-site-fixes.md). Every page that has a student's
// preview, and a hand-in and a question, which are left by other links.

let c: NumberClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`kept85-${browserName}`, { quiz: true });
});
test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
});

const saved = (page: Page) => expect(page.getByTestId("save-status").filter({ visible: true })).toHaveAttribute("data-state", "saved");
const editor = (page: Page, testId: string) => page.getByTestId(`${testId}-box`).filter({ visible: true });
/** Types at the end of the editor. */
async function add(page: Page, testId: string, text: string) {
  const box = editor(page, testId);
  await expect(box).toBeEditable();
  await box.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}
/** Leaves, comes back, types more: both parts are there, now and after a reload. */
async function roundTrip(page: Page, testId: string, keep: () => Promise<void>, away: () => Promise<void>, back: () => Promise<void>) {
  await add(page, testId, "Written first.");
  await keep();
  await away();
  await back();
  await expect(editor(page, testId)).toContainText("Written first.");
  await add(page, testId, " Written after.");
  await keep();
  await page.reload();
  await expect(editor(page, testId)).toContainText("Written first. Written after.");
}
const backToEditing = (page: Page) => page.getByRole("link", { name: "Back to editing" }).click();

async function newResource(page: Page) {
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByTestId("new-resource").filter({ visible: true }).click();
  await expect(page.getByTestId("resource-title")).toHaveValue("Untitled resource");
}

test("1. a resource: Preview as student and back", async ({ page }) => {
  await newResource(page);
  await roundTrip(
    page,
    "resource-editor",
    () => saved(page),
    async () => {
      await page.getByTestId("resource-preview").click();
      await expect(page.getByTestId("resource-text").filter({ visible: true })).toContainText("Written first.");
    },
    () => backToEditing(page),
  );
});

test("2. the syllabus: Preview and print, and back", async ({ page }) => {
  await page.goto(`/classes/${c.courseId}/syllabus`);
  await closeTour(page);
  await roundTrip(
    page,
    "syllabus-editor",
    () => saved(page),
    async () => {
      await page.getByTestId("syllabus-preview").click();
      await expect(page.getByTestId("syllabus-read").filter({ visible: true })).toContainText("Written first.");
    },
    () => backToEditing(page),
  );
});

test("3. an open quiz's and an open practice's instructions: saved, previewed, and back", async ({ page }) => {
  for (const [at, away, done] of [
    [`/classes/${c.courseId}/tests/${c.quizId}?tab=settings`, "Preview as student", /preview/],
    [`/classes/${c.courseId}/practice/${c.reviewId}?tab=settings`, "Try it as a student", /preview/],
  ] as const) {
    await page.goto(at);
    await closeTour(page);
    await roundTrip(
      page,
      "instructions-editor",
      () => saveChanges(page),
      async () => {
        await page.getByRole("link", { name: away }).click();
        await expect(page).toHaveURL(done);
      },
      async () => {
        await page.goBack();
        await expect(page).toHaveURL(at);
      },
    );
  }
});

test("4. leaving within a second of typing still saves it", async ({ page }) => {
  await newResource(page);
  const url = page.url().replace(/\?.*$/, "");
  await add(page, "resource-editor", "Typed just before leaving.");
  await page.goBack();
  await expect(page).toHaveURL(/\/units/);
  await page.waitForTimeout(3_000);
  await page.goto(url);
  await expect(editor(page, "resource-editor")).toContainText("Typed just before leaving.");
});

test("5. a box ticked just before leaving is saved too", async ({ page }) => {
  await newResource(page);
  const url = page.url().replace(/\?.*$/, "");
  const box = page.getByTestId("show-with").getByRole("checkbox", { name: /Molarity practice/ });
  await expect(box).toBeEnabled();
  // Both at once: a tick waits a moment before it's sent.
  await box.evaluate((el: HTMLInputElement) => {
    el.click();
    history.back();
  });
  await expect(page).toHaveURL(/\/units/);
  await page.waitForTimeout(3_000);
  await page.goto(url);
  await expect(page.getByTestId("show-with").getByRole("checkbox", { name: /Molarity practice/ })).toBeChecked();
});

test("6. a passage: leaving asks; left, or saved, the next new one starts empty", async ({ page }) => {
  const skill = `/classes/${c.courseId}/skills/${c.skillId}`;
  await page.goto(skill);
  await closeTour(page);
  const open = async () => {
    await page.getByRole("link", { name: /passage/i }).first().click();
    await expect(page.getByTestId("passage-form").filter({ visible: true })).toBeVisible();
  };
  const title = page.getByLabel("Title").filter({ visible: true });
  const cancel = page.getByRole("link", { name: "Cancel" }).filter({ visible: true });
  await open();
  await add(page, "passage-editor", "A table of reaction rates.");
  await cancel.click();
  await expect(page.getByTestId("confirm")).toContainText("What you wrote is lost.");
  await page.getByTestId("confirm").getByRole("button", { name: "Keep writing" }).click();
  await expect(editor(page, "passage-editor")).toContainText("A table of reaction rates.");
  await cancel.click();
  await acceptConfirm(page, /^Leave without saving this passage\?/);
  await expect(page).toHaveURL(new RegExp(`${skill}$`));
  await open();
  await expect(editor(page, "passage-editor")).toHaveText("");
  // Nothing written: nothing asked.
  await cancel.click();
  await expect(page).toHaveURL(new RegExp(`${skill}$`));
  await open();
  await add(page, "passage-editor", "A table of reaction rates.");
  await title.fill("Rates");
  await page.getByRole("button", { name: "Save passage" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/#passage-/);
  await open();
  await expect(title).toHaveValue("");
  await expect(editor(page, "passage-editor")).toHaveText("");
});
