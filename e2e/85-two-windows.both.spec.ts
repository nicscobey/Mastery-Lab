import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour } from "./helpers";
import { addDraftQuestion, scheduledQuiz, seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// The same text open in two tabs (docs/review/live-site-fixes-2.md): the
// second to save is asked before it saves over the first, and typing on in one
// tab, save after save, is never asked anything.

let c: NumberClass;
let laterQuizId: string;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`two85-${browserName}`, { quiz: true });
  laterQuizId = await scheduledQuiz(c);
});
test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
});

const status = (page: Page) => page.getByTestId("save-status").filter({ visible: true });
const saved = (page: Page) => expect(status(page)).toHaveAttribute("data-state", "saved");
const box = (page: Page, id: string) => page.getByTestId(`${id}-box`).filter({ visible: true });
async function add(page: Page, id: string, text: string) {
  await expect(box(page, id)).toBeEditable();
  await box(page, id).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}

/** Both open it empty; the first saves twice; the second is asked. */
async function clash(first: Page, url: string, id: string) {
  await first.goto(url);
  await closeTour(first);
  const second = await first.context().newPage();
  await second.goto(url);
  await expect(box(second, id)).toBeEditable();
  await add(first, id, "From the first tab.");
  await saved(first);
  await add(first, id, " And more.");
  await saved(first);
  await expect(first.getByTestId("confirm")).toHaveCount(0);

  await add(second, id, "From the second tab.");
  const ask = second.getByTestId("confirm");
  await expect(ask).toContainText("This was changed in another window, or by another teacher");
  return { second, ask };
}

test("1. the syllabus: Don't save mine keeps the newer text", async ({ page }) => {
  const url = `/classes/${c.courseId}/syllabus`;
  const { second, ask } = await clash(page, url, "syllabus-editor");
  await ask.getByRole("button", { name: "Don’t save mine" }).click();
  await expect(second.getByText("Copy what you need from here, then reload the page")).toBeVisible();
  // Typing on doesn't ask again, or save.
  await add(second, "syllabus-editor", " Still here.");
  await expect(status(second)).toHaveAttribute("data-state", "failed");
  await second.reload();
  await expect(box(second, "syllabus-editor")).toContainText("From the first tab. And more.");
  await expect(box(second, "syllabus-editor")).not.toContainText("second");
});

test("2. a draft quiz's instructions: Save mine saves over it", async ({ page }) => {
  const url = `/classes/${c.courseId}/tests/${c.draftQuizId}?tab=settings`;
  const { second } = await clash(page, url, "instructions-editor");
  await acceptConfirm(second, /^Save over the newer version\?/);
  await saved(second);
  await add(second, "instructions-editor", " Again.");
  await saved(second);
  await expect(second.getByTestId("confirm")).toHaveCount(0);
  await second.reload();
  await expect(box(second, "instructions-editor")).toContainText("From the second tab. Again.");
});

test("3. a rubric: saving again and again in one tab asks nothing; another tab's is noticed", async ({ page }) => {
  await page.goto(`/classes/${c.courseId}/rubrics/new`);
  await closeTour(page);
  await page.getByRole("button", { name: "Lab report" }).click();
  await expect(page.getByRole("textbox", { name: "Rubric name" })).toHaveValue("Lab report");
  await page.getByRole("button", { name: "Create rubric" }).click();
  await expect(page).toHaveURL(/\/rubrics\/[0-9a-f-]{36}/);
  const name = (p: Page) => p.getByRole("textbox", { name: "Rubric name" }).filter({ visible: true });
  const second = await page.context().newPage();
  await second.goto(page.url());
  await expect(name(second)).toHaveValue("Lab report");
  for (const next of ["Lab report A", "Lab report B"]) {
    await name(page).fill(next);
    await saved(page);
  }
  await expect(page.getByTestId("confirm")).toHaveCount(0);
  await name(second).fill("Another name");
  await expect(second.getByTestId("confirm")).toContainText("This was changed in another window");
});

test("4. grade categories: one added in another tab stays when one is renamed here", async ({ page }) => {
  const url = `/classes/${c.courseId}/settings`;
  const names = (p: Page) => p.getByLabel(/^Category \d+ name$/).filter({ visible: true });
  const add = (p: Page) => p.getByRole("button", { name: "+ Add category" }).filter({ visible: true }).first().click();
  const values = (p: Page) => names(p).evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
  await page.goto(url);
  await closeTour(page);
  const before = await values(page);
  await add(page);
  await names(page).last().fill("Quizzes 85");
  await saved(page);
  const second = await page.context().newPage();
  await second.goto(url);
  await expect(names(second)).toHaveCount(before.length + 1);
  await add(page);
  await names(page).last().fill("Projects 85");
  await saved(page);
  await names(second).last().fill("Tests 85");
  await expect(names(second)).toHaveCount(before.length + 2);
  await saved(second);
  await page.reload();
  await expect.poll(() => values(page)).toEqual([...before, "Tests 85", "Projects 85"]);

  // Drop the lowest: leaving within a second of typing still saves it.
  await page.getByLabel("Tests 85: scores to drop").filter({ visible: true }).fill("1");
  await page.getByRole("link", { name: "Home", exact: true }).filter({ visible: true }).first().click();
  await expect(page).not.toHaveURL(/settings/);
  await expect(async () => {
    await second.reload();
    await expect(second.getByLabel("Tests 85: scores to drop").filter({ visible: true })).toHaveValue("1", { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
});

test("5. a draft quiz's questions: one added in another tab stays when one is moved here", async ({ page }) => {
  const url = `/classes/${c.courseId}/tests/${c.draftQuizId}`;
  const items = (p: Page) => p.getByTestId("test-item").filter({ visible: true });
  const add = async (p: Page, prompt: string) => {
    await addDraftQuestion(c, prompt);
    await p.reload();
    await expect(items(p).filter({ hasText: prompt })).toHaveCount(1);
  };
  await page.goto(url);
  await closeTour(page);
  await add(page, "Question one 85");
  await add(page, "Question two 85");
  const second = await page.context().newPage();
  await second.goto(url);
  await expect(items(second)).toHaveCount(2);
  // The other tab gets one more; this one doesn't know.
  await add(second, "Question three 85");
  await page.getByRole("button", { name: "Move Question two 85 up" }).click();
  await expect(items(page).filter({ hasText: "Question three 85" })).toHaveCount(1);
  await second.reload();
  await expect(items(second)).toHaveText([/Question two 85/, /Question one 85/, /Question three 85/]);
});

test("6. a period's dates: Grade locks set here keeps the due time moved in another tab", async ({ page }) => {
  const url = `/classes/${c.courseId}/tests/${laterQuizId}?tab=periods`;
  const field = (p: Page, name: string) => p.getByLabel(new RegExp(`^${name}, `)).filter({ visible: true });
  const go = (p: Page) => p.getByTestId("confirm-dates").filter({ visible: true }).click();
  const day = (n: number) => new Date(Date.now() + n * 86_400_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  await page.goto(url);
  await closeTour(page);
  const second = await page.context().newPage();
  await second.goto(url);
  await expect(field(second, "Due")).toBeEditable();
  await field(page, "Due").fill(`${day(9)}T15:00`);
  await go(page);
  await expect(page.getByTestId("confirm-dates")).toHaveCount(0);

  await field(second, "Grade locks").fill(`${day(20)}T15:00`);
  await go(second);
  await expect(second.getByTestId("confirm-dates")).toHaveCount(0);
  await expect(field(second, "Due")).toHaveValue(`${day(9)}T15:00`);
  await page.reload();
  await expect(field(page, "Due")).toHaveValue(`${day(9)}T15:00`);
  await expect(field(page, "Grade locks")).toHaveValue(`${day(20)}T15:00`);

  // The same date changed in both: the second is told, and sees the newer one.
  await field(page, "Due").fill(`${day(12)}T15:00`);
  await go(page);
  await expect(page.getByTestId("confirm-dates")).toHaveCount(0);
  await field(second, "Due").fill(`${day(15)}T15:00`);
  await go(second);
  await expect(second.getByTestId("dates-changed")).toContainText("These dates were just changed in another window");
  await expect(field(second, "Due")).toHaveValue(`${day(12)}T15:00`);
});
