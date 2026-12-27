import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedGraderClass } from "./grader-seed";
import { addDraftQuestion, scheduledQuiz, seedNumberClass } from "./number-seed";
import { authFile, seed } from "./seed-data";

// A save that goes through while only its answer is lost: the connection drops
// at the wrong moment (docs/review/live-site-fixes-3.md). The page doesn't
// take its own save for someone else's, and doesn't make a thing twice.

const { chem } = seed;
test.use({ storageState: authFile("teacher") });
test.setTimeout(90_000);

const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const asked = (page: Page) => page.getByTestId("confirm");
const signIn = async (page: Page, email: string) => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
};
/** The next save reaches the server, and its answer never comes back. */
const loseNextReply = async (page: Page) => {
  const state = { lost: false };
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (state.lost || request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    state.lost = true;
    await route.fetch({ maxRedirects: 0 });
    await route.abort();
  });
  return state;
};
const isLost = (state: { lost: boolean }) => expect.poll(() => state.lost, { timeout: 15_000 }).toBe(true);
const newThing = async (page: Page, testId: string) => {
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await seen(page, testId).click();
};

test("1. a page's text: typing goes on saving, with no question about another window", async ({ page }) => {
  await newThing(page, "new-resource");
  await page.waitForURL(/resources\//);
  const box = seen(page, "resource-editor-box");
  await box.click();
  const reply = await loseNextReply(page);
  await page.keyboard.type("First words.");
  await isLost(reply);
  await page.keyboard.type(" Second words.");
  await expect(seen(page, "save-status").first()).toHaveAttribute("data-state", "saved", { timeout: 20_000 });
  await expect(asked(page)).toHaveCount(0);
  await page.reload();
  await expect(box).toContainText("First words. Second words.");
});

test("2. a new category typed on while its save is lost: still one category", async ({ page }) => {
  const c = await seedNumberClass("lost-categories", { quiz: false });
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/settings`);
  await closeTour(page);
  const names = page.getByLabel(/^Category \d+ name$/).filter({ visible: true });
  const list = () => names.evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
  await expect(page.getByRole("button", { name: "+ Add category" }).filter({ visible: true }).first()).toBeEnabled();
  const before = await list();
  await page.getByRole("button", { name: "+ Add category" }).filter({ visible: true }).first().click();
  const reply = await loseNextReply(page);
  await names.last().fill("Lost one");
  await isLost(reply);
  await names.last().fill("Lost one more");
  const sent = page.waitForResponse((r) => r.request().method() === "POST" && r.ok());
  await sent;
  await expect(page.getByText("changed in another window")).toHaveCount(0);
  await expect(async () => {
    await page.reload();
    await expect(names.first()).toBeVisible();
    expect(await list()).toEqual([...before, "Lost one more"]);
  }).toPass({ timeout: 25_000 });
});

test("3. a score changed after its answer is lost: the newest one is saved, with no question", async ({ page }) => {
  const g = await seedGraderClass({ students: 1, pages: 1, label: "lost-g85" });
  await signIn(page, g.teacherEmail);
  const url = `/classes/${g.courseId}/hand-ins/${g.handInId}/grade?period=${g.periodId}&student=${g.students[0].id}`;
  const points = (row: string) => page.getByRole("textbox", { name: new RegExp(`^${row} points`) }).filter({ visible: true });
  await page.goto(url);
  await closeTour(page);
  await expect(points("Labels")).toBeEditable();
  const reply = await loseNextReply(page);
  await points("Labels").fill("4");
  await isLost(reply);
  await expect(seen(page, "grader-save")).toContainText("Couldn't save. Check your connection");
  await points("Labels").fill("3");
  await points("Drawing").fill("6");
  await expect(seen(page, "grader-save")).toHaveAttribute("data-state", "saved", { timeout: 20_000 });
  await expect(asked(page)).toHaveCount(0);
  await page.goto(url);
  await expect(points("Labels")).toHaveValue("3");
  await expect(points("Drawing")).toHaveValue("6");
});

test("4. a new question, then Try again: one question", async ({ page }) => {
  const skill = `/classes/${chem.id}/skills/${chem.skills.sigFigs}`;
  const name = `Lost question ${Date.now()}?`;
  await page.goto(skill);
  await closeTour(page);
  await page.getByRole("button", { name: /New question/ }).or(page.getByRole("link", { name: /New question/ })).filter({ visible: true }).first().click();
  const prompt = page.getByRole("textbox", { name: "Question", exact: true }).filter({ visible: true });
  const kind = seen(page, "answer-type-choice").first();
  await expect(prompt.or(kind).first()).toBeVisible();
  if (!(await prompt.isVisible())) await kind.click();
  await prompt.fill(name);
  for (const l of ["A", "B", "C", "D"]) await page.getByLabel(`Choice ${l}`, { exact: true }).filter({ visible: true }).fill(`${l} words`);
  await page.getByLabel("Choice B is correct").filter({ visible: true }).check();
  const reply = await loseNextReply(page);
  await page.getByRole("button", { name: /^(Save|Add|Create)/ }).filter({ visible: true }).last().click();
  await expect(asked(page)).toContainText("Couldn’t reach STEMwise");
  expect(reply.lost).toBe(true);
  await expect(asked(page)).not.toContainText("Nothing here is saved");
  await asked(page).getByRole("button", { name: "Try again" }).click();
  await expect(asked(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/new/, { timeout: 20_000 });
  await page.goto(skill);
  await page.getByRole("link", { name: /^Drafts/ }).or(page.getByRole("button", { name: /^Drafts/ })).filter({ visible: true }).click();
  await expect(page.locator("main summary").filter({ hasText: name, visible: true })).toHaveCount(1);
});

test("5. a new unit, then Try again: one unit", async ({ page }) => {
  const c = await seedNumberClass("lost-unit", { quiz: false });
  await signIn(page, c.teacherEmail);
  const title = `Lost unit ${Date.now()}`;
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: /^Unit/ }).filter({ visible: true }).click();
  await page.getByPlaceholder("e.g. Unit 3: Stoichiometry").filter({ visible: true }).fill(title);
  await loseNextReply(page);
  await page.getByRole("button", { name: "Add unit" }).filter({ visible: true }).click();
  await asked(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.getByPlaceholder("e.g. Unit 3: Stoichiometry").filter({ visible: true })).toHaveCount(0);
  await page.goto(`/classes/${c.courseId}/units`);
  await expect(page.getByRole("heading", { name: title }).filter({ visible: true })).toHaveCount(1);
});

test("6. class news posted again after its answer is lost: students get it once", async ({ page }) => {
  const title = `Lost news ${Date.now()}`;
  const c = await seedNumberClass("lost-news", { quiz: false });
  await signIn(page, c.teacherEmail);
  await page.goto("/class-news/new");
  await closeTour(page);
  const periods = page.locator("main").getByRole("checkbox").filter({ visible: true });
  if (!(await periods.first().isChecked())) await periods.first().check();
  await page.getByLabel("Title").filter({ visible: true }).fill(title);
  await page.locator('[contenteditable="true"]').filter({ visible: true }).first().click();
  await page.keyboard.type("Words here.");
  const reply = await loseNextReply(page);
  const post = page.locator("main button:visible").filter({ hasText: /^Post/ }).last();
  await post.click();
  await expect(page.getByText("That didn’t go through").filter({ visible: true })).toBeVisible();
  expect(reply.lost).toBe(true);
  await post.click();
  await expect(seen(page, "post-done")).toBeVisible();
  await page.goto("/class-news");
  await expect(page.locator("main").getByText(title).filter({ visible: true })).toHaveCount(1);
});

test("7. a draft question's points that couldn't be saved go back, and say so", async ({ page }) => {
  const c = await seedNumberClass("lost-points", { quiz: true });
  await addDraftQuestion(c, "Lost points");
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}`);
  await closeTour(page);
  const box = seen(page, "test-item").filter({ hasText: "Lost points" }).locator("input").first();
  await expect(box).toBeVisible();
  const before = await box.inputValue();
  await page.context().setOffline(true);
  await box.fill("4");
  await box.press("Tab");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t reach STEMwise" })).toBeVisible();
  await expect(box).toHaveValue(before);
  await page.context().setOffline(false);
  await box.fill("5");
  await box.press("Tab");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t reach STEMwise" })).toHaveCount(0);
  await expect(async () => {
    await page.reload();
    await expect(box).toHaveValue("5");
  }).toPass({ timeout: 20_000 });
});

test("8. a new skill, then Try again: one skill", async ({ page }) => {
  const c = await seedNumberClass("lost-skill", { quiz: false });
  await signIn(page, c.teacherEmail);
  const title = `Lost skill ${Date.now()}`;
  await page.goto(`/classes/${c.courseId}/skills/new`);
  await closeTour(page);
  await page.getByLabel("Title").filter({ visible: true }).fill(title);
  const reply = await loseNextReply(page);
  await page.locator('main button[type="submit"]').filter({ hasText: /^(Create|Add)/, visible: true }).click();
  await asked(page).getByRole("button", { name: "Try again" }).click();
  expect(reply.lost).toBe(true);
  await expect(page).not.toHaveURL(/\/new/, { timeout: 20_000 });
  await page.goto(`/classes/${c.courseId}/materials`);
  await expect(page.locator("main").getByRole("link", { name: title }).filter({ visible: true })).toHaveCount(1);
});

test("9. a due date changed again after its answer got lost: the newest one is saved", async ({ page }) => {
  const c = await seedNumberClass("lost-dates", { quiz: true });
  const quiz = await scheduledQuiz(c);
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${quiz}?tab=periods`);
  await closeTour(page);
  const due = page.getByLabel(/^Due, /).filter({ visible: true });
  const day = (n: number) => new Date(Date.now() + n * 86_400_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  await expect(due).toBeEditable();
  const reply = await loseNextReply(page);
  await due.fill(`${day(9)}T15:00`);
  await seen(page, "confirm-dates").click();
  await expect(seen(page, "dates-waiting")).toContainText("Couldn't reach STEMwise");
  expect(reply.lost).toBe(true);
  await due.fill(`${day(12)}T15:00`);
  await seen(page, "confirm-dates").click();
  await expect(seen(page, "confirm-dates")).toHaveCount(0);
  await expect(page.getByTestId("dates-changed")).toHaveCount(0);
  await expect(due).toHaveValue(`${day(12)}T15:00`);
  await page.reload();
  await expect(due).toHaveValue(`${day(12)}T15:00`);
});
