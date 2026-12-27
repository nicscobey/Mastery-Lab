import { expect, test, type Locator, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { openLists, seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Lists on work students can open, in two tabs (docs/review/live-site-fixes-4.md):
// the second to save is told, and "Everything else stays" is true of what the
// first one added. A quiz's questions, a practice's skills, and what a
// resource is shown with.

let c: NumberClass;
let resourceId: string;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedNumberClass(`lists85-${browserName}`, { quiz: true });
  resourceId = await openLists(c);
});
test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
});

/** The page in two tabs, both as it was. */
async function twoTabs(page: Page, url: string, ready: (p: Page) => Locator) {
  await page.goto(url);
  await closeTour(page);
  const second = await page.context().newPage();
  await second.goto(url);
  for (const p of [page, second]) await expect(ready(p)).toBeVisible();
  return second;
}
async function save(page: Page) {
  await page.getByTestId("save-changes").click();
  await expect(page.getByTestId("saved-bar")).toBeVisible();
}
async function saveOver(page: Page) {
  await page.getByTestId("save-changes").click();
  const newer = page.getByTestId("newer-dialog");
  await expect(newer).toContainText("Everything else stays");
  await newer.getByTestId("save-anyway").click();
  await expect(page.getByTestId("saved-bar")).toBeVisible();
}

const items = (p: Page) => p.getByTestId("test-item").filter({ visible: true });
const from = async (p: Page, way: string, skill: string) => {
  await p.getByTestId("add-question").click();
  await p.getByRole("button", { name: way }).click();
  await p.getByLabel("Skill", { exact: true }).selectOption({ label: skill });
};
const pick = async (p: Page, question: string) => {
  await from(p, "Pick from a skill", "Moles");
  await p.getByTestId("pick-questions").getByRole("listitem").filter({ hasText: question }).getByRole("checkbox").check();
  await p.getByRole("button", { name: /^Add \d+ question/ }).click();
  await expect(items(p).filter({ hasText: question })).toHaveCount(1);
};

test("1. an open quiz: both tabs' questions stay, also after a reload with changes waiting", async ({ page }) => {
  const second = await twoTabs(page, `/classes/${c.courseId}/tests/${c.quizId}?tab=questions`, (p) => p.getByTestId("add-question"));
  await pick(page, "Moles question 2");
  await from(page, "Random from a skill", "Gases");
  await page.getByLabel("How many").fill("2");
  await page.getByRole("button", { name: "Add random block" }).click();
  await save(page);

  const kept = second.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes('"lines"'));
  await pick(second, "Moles question 4");
  await kept;
  await second.reload();
  await pick(second, "Moles question 6");
  await expect(second.getByTestId("unsaved-count")).toHaveText(/^2 unsaved changes/);
  await saveOver(second);
  const all = [/Which unit/, /0\.500 mol of NaCl/, /Moles question 2/, /Gases/, /Moles question 4/, /Moles question 6/];
  await expect(items(second)).toHaveText(all);

  // One taken off here goes, and nothing else does. The first tab still has its older list.
  await page.getByRole("button", { name: "Remove Moles question 2" }).click();
  await saveOver(page);
  const left = all.filter((_, i) => i !== 2);
  await expect(items(page)).toHaveText(left);
  await second.reload();
  await expect(items(second)).toHaveText(left);
});

test("2. an open practice: both tabs' skills stay", async ({ page }) => {
  const chosen = (p: Page) => p.getByTestId("chosen-skills").getByRole("listitem");
  const second = await twoTabs(page, `/classes/${c.courseId}/practice/${c.reviewId}?tab=skills`, (p) => p.getByTestId("add-skills"));
  const add = async (p: Page, skill: string) => {
    await p.getByRole("button", { name: `Add ${skill}` }).click();
    await expect(chosen(p).filter({ hasText: skill })).toHaveCount(1);
  };
  await add(page, "Moles");
  await save(page);
  await add(second, "Gases");
  await saveOver(second);
  await expect(chosen(second)).toHaveText([/Molarity/, /Moles/, /Gases/]);
  await page.reload();
  await expect(chosen(page)).toHaveText([/Molarity/, /Moles/, /Gases/]);
});

test("3. a resource: both tabs' ticks stay, shown to students or still a draft", async ({ page }) => {
  const tick = (p: Page, title: string) => p.getByTestId("show-with").getByRole("listitem").filter({ hasText: title }).getByRole("checkbox");
  const second = await twoTabs(page, `/classes/${c.courseId}/resources/${resourceId}`, (p) => p.getByTestId("show-with"));
  await tick(page, "Molarity quiz").check();
  await save(page);
  await tick(second, "Molarity practice").check();
  await saveOver(second);
  await expect(tick(second, "Molarity quiz")).toBeChecked();

  // A draft saves by itself: the first tab's list is from before.
  await second.getByTestId("resource-visible").click();
  await expect(second.getByTestId("resource-status")).toContainText("Draft");
  await page.reload();
  await expect(tick(page, "Molarity practice")).toBeChecked();
  await tick(second, "Draft quiz").check();
  await expect(second.getByTestId("save-status").filter({ visible: true })).toHaveAttribute("data-state", "saved");
  await tick(page, "Molarity practice").uncheck();
  await expect(page.getByTestId("save-status").filter({ visible: true })).toHaveAttribute("data-state", "saved");
  await second.reload();
  await expect(tick(second, "Molarity quiz")).toBeChecked();
  await expect(tick(second, "Draft quiz")).toBeChecked();
  await expect(tick(second, "Molarity practice")).not.toBeChecked();
});
