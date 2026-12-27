import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, chooseKind, closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Found on the live site (docs/review/live-site-fixes-2.md): a new question
// asks before it's lost, changing its answer type and back keeps the answers,
// and hiding work that one period can't hide says which.

let c: NumberClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`second85-${browserName}`, { morePeriods: ["Period 3"] });
});
test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
});

const skill = () => `/classes/${c.courseId}/skills/${c.skillId}`;
const prompt = (page: Page) => page.getByTestId("question-prompt-box").filter({ visible: true });
async function newQuestion(page: Page) {
  await page.goto(`${skill()}/questions/new`);
  await closeTour(page);
  await expect(prompt(page)).toBeEditable();
}

test("1. a new question: the back link asks first, and Leave means it's gone", async ({ page }) => {
  await page.goto(skill());
  await newQuestion(page);
  await prompt(page).click();
  await page.keyboard.type("What is a mole?");
  const cancel = page.getByRole("link", { name: "Cancel" }).filter({ visible: true });
  await cancel.click();
  const ask = page.getByTestId("confirm");
  await expect(ask).toContainText("What you wrote is lost.");
  await ask.getByRole("button", { name: "Keep writing" }).click();
  await expect(prompt(page)).toContainText("What is a mole?");
  // The browser's Back asks too.
  await page.goBack();
  await expect(ask).toContainText("Leave without adding this question?");
  await ask.getByRole("button", { name: "Keep writing" }).click();
  await expect(prompt(page)).toContainText("What is a mole?");
  await cancel.click();
  await acceptConfirm(page, /^Leave without adding this question\?/);
  await expect(page).toHaveURL(new RegExp(`${skill()}$`));
});

test("2. changing the answer type and back keeps the answers, and only the one chosen is saved", async ({ page }) => {
  await newQuestion(page);
  await prompt(page).click();
  await page.keyboard.type("Match each symbol to its element.");
  await chooseKind(page, "match");
  const match = page.getByTestId("match-fields");
  for (const [i, [a, b]] of [["Na", "Sodium"], ["K", "Potassium"], ["Fe", "Iron"]].entries()) {
    await match.getByLabel(`Item ${i + 1}`, { exact: true }).fill(a);
    await match.getByLabel(`Match for item ${i + 1}`).fill(b);
  }
  await chooseKind(page, "order");
  await expect(match).toBeHidden();
  await page.getByTestId("order-fields").getByLabel("Step 1", { exact: true }).fill("Solid");
  await chooseKind(page, "number");
  await chooseKind(page, "match");
  await expect(match.getByLabel("Item 2", { exact: true })).toHaveValue("K");
  await expect(match.getByLabel("Match for item 3")).toHaveValue("Iron");
  await page.getByRole("button", { name: "Save as draft" }).click();
  // Saved: it goes to the skill, and nothing asks.
  await expect(page).toHaveURL(new RegExp(`${skill()}(#.*)?$`));
  await page.goto(`${skill()}?status=draft`);
  await expect(page.getByText("Match each symbol to its element.").first()).toBeVisible();
});

test("3. a new sort question's groups don't look named already", async ({ page }) => {
  await newQuestion(page);
  await chooseKind(page, "sort");
  const name = page.getByTestId("sort-fields").getByLabel("Name of group 1");
  await expect(name).toHaveValue("");
  await expect(name).toHaveAttribute("placeholder", "Name this group");
});

test("4. hiding a practice one period has started: hidden from the other, and it says which", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAssignment, startAttempt } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open(`e2e-second85-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ teacher, other }] = await s.owner("select a.teacher_id as teacher, (select k.id from public.classes k where k.course_id = $2 and k.section = 'Period 3') as other from public.assignments a where a.id = $1", [c.assignmentId, c.courseId]);
    await createAssignment(s, teacher, { reviewId: c.reviewId, classId: other });
    const [{ id: student }] = await s.owner("select id from auth.users where email = $1", [c.studentEmail]);
    await startAttempt(s, student, c.assignmentId);
  } finally {
    await s.close();
  }
  await page.goto(`/classes/${c.courseId}/materials`);
  await closeTour(page);
  await page.getByLabel("More for Molarity practice", { exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Hide from students", exact: true }).click();
  await acceptConfirm(page, /^1 student has started this\./);
  const problem = page.getByRole("alert").filter({ hasText: "Hidden from Period 3. Still shown to Period 2: Students have started this graded practice" });
  await expect(problem).toBeInViewport();
  await page.getByRole("button", { name: "Close this message" }).click();
  await expect(problem).toHaveCount(0);
});

const name = (page: Page) => page.getByTestId("resource-title").filter({ visible: true });
test("5. leaving while a save can't get through: it keeps trying, and it's there afterwards", async ({ page }) => {
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByTestId("new-resource").filter({ visible: true }).click();
  await expect(name(page)).toHaveValue("Untitled resource");
  const url = page.url().replace(/\?.*$/, "");
  const text = page.getByTestId("resource-editor-box").filter({ visible: true });
  await expect(text).toBeEditable();
  // Every save fails, as when the connection drops.
  await page.route(`**${new URL(url).pathname}*`, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await text.click();
  await page.keyboard.type("Typed while the connection was down.");
  await expect(page.getByTestId("save-status").filter({ visible: true })).toHaveAttribute("data-state", "error");
  await page.getByRole("link", { name: "Home" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.unrouteAll();
  await page.waitForTimeout(22_000);
  await page.goto(url);
  await expect(text).toContainText("Typed while the connection was down.");
});

test("6. a rubric renamed just before leaving keeps its new name", async ({ page }) => {
  await page.goto(`/classes/${c.courseId}/rubrics/new`);
  await closeTour(page);
  await page.getByRole("button", { name: "Lab report" }).click();
  await page.getByRole("button", { name: "Create rubric" }).click();
  await expect(page).toHaveURL(/\/rubrics\/[0-9a-f-]{36}/);
  const url = page.url();
  await page.getByRole("textbox", { name: "Rubric name" }).filter({ visible: true }).fill("Renamed at the door");
  await page.getByRole("link", { name: "Rubrics" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/rubrics$/);
  await page.waitForTimeout(3_000);
  await page.goto(url);
  await expect(page.getByRole("textbox", { name: "Rubric name" })).toHaveValue("Renamed at the door");
});

test("7. a resource shown on Materials says so on its own page when you go back to it", async ({ page }) => {
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByTestId("new-resource").filter({ visible: true }).click();
  await expect(name(page)).toHaveValue("Untitled resource");
  await name(page).fill("Shown elsewhere");
  await expect(page.getByTestId("save-status").filter({ visible: true })).toHaveAttribute("data-state", "saved");
  const status = page.getByTestId("resource-status").filter({ visible: true });
  await expect(status).toContainText("Draft");
  await page.getByRole("link", { name: "Materials", exact: true }).filter({ visible: true }).first().click();
  await page.getByLabel("More for Shown elsewhere", { exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Show to students…" }).click();
  await expect(page.getByTestId("toast")).toContainText("Shown to students");
  await page.goBack();
  await expect(status).toContainText("Visible");
});

test("8. the connection drops on a button or a form: the page stays, with what was typed, and it goes through afterwards", async ({ page }) => {
  await page.goto(skill());
  await newQuestion(page);
  await prompt(page).click();
  await page.keyboard.type("Sent twice");
  await chooseKind(page, "match");
  const match = page.getByTestId("match-fields");
  for (const [i, [a, b]] of [["Na", "Sodium"], ["K", "Potassium"], ["Fe", "Iron"]].entries()) {
    await match.getByLabel(`Item ${i + 1}`, { exact: true }).fill(a);
    await match.getByLabel(`Match for item ${i + 1}`).fill(b);
  }
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByTestId("confirm")).toContainText("Couldn’t reach STEMwise.");
  await expect(prompt(page)).toContainText("Sent twice");
  await page.context().setOffline(false);
  await acceptConfirm(page, /^Couldn’t reach STEMwise\./);
  await expect(page).toHaveURL(new RegExp(`${skill()}(#.*)?$`));

  await page.goto(`/classes/${c.courseId}/materials`);
  const row = page.getByRole("row").filter({ hasText: "Shown elsewhere" });
  await page.getByLabel("More for Shown elsewhere", { exact: true }).filter({ visible: true }).click();
  await page.context().setOffline(true);
  await page.getByRole("menuitem", { name: "Hide from students" }).click();
  await expect(page.getByTestId("confirm")).toContainText("Couldn’t reach STEMwise.");
  await acceptConfirm(page, /^Couldn’t reach STEMwise\./);
  await page.context().setOffline(false);
  await expect(row).toContainText("Yes");
  await page.getByLabel("More for Shown elsewhere", { exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Hide from students" }).click();
  await expect(row).toContainText("Hidden");
});
