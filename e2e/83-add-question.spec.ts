import { expect, test, type Page } from "@playwright/test";
import { closeTour, writeNew } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// The way to add a question (docs/review/question-types.md, part 4): in a
// quiz, "+ Add question", its kind, the editor, and back to the list with the
// question highlighted and Undo; a practice does the same from a skill's row.

test.describe.configure({ mode: "serial" });

let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("f55", { quiz: true });
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const row = (page: Page, text: string) => page.getByTestId("test-item").filter({ hasText: text });

test("1. a quiz: true or false, write another, Undo, Edit and Set all points", async ({ page }) => {
  await signIn(page);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}?tab=questions`);
  await closeTour(page);
  await writeNew(page, "truefalse");
  const form = page.getByTestId("write-question");
  await expect(form.getByTestId("answer-type")).toHaveAttribute("data-kind", "truefalse");
  await form.getByLabel("Question", { exact: true }).fill("A mole of any gas has the same mass.");
  await form.getByLabel("Points").fill("2");
  // Nothing marked right yet.
  await form.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
  await expect(form.getByRole("alert")).toHaveText("Mark the correct answer.");
  await form.getByLabel("False").check();
  await form.getByRole("button", { name: "Add and write another" }).click();

  // The next one starts empty, once its kind is chosen.
  await page.getByTestId("answer-type-choice").click();
  await expect(form.getByLabel("Question", { exact: true })).toHaveText("");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "same mass")).toContainText("Just added");
  await expect(row(page, "same mass").getByRole("spinbutton")).toHaveValue("2");

  // Undo takes a question off again.
  await writeNew(page, "truefalse");
  await form.getByLabel("Question", { exact: true }).fill("Iron is a gas.");
  await form.getByLabel("False").check();
  await form.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
  await expect(row(page, "Iron is a gas.")).toBeVisible();
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Iron is a gas.")).toHaveCount(0);

  // Leaving with something written asks first.
  await writeNew(page);
  await form.getByLabel("Question", { exact: true }).fill("Half written");
  await form.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Keep writing" }).click();
  await expect(form.getByLabel("Question", { exact: true })).toHaveText("Half written");
  await form.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Leave", exact: true }).click();

  // Edit a question kept only in this quiz, and come back to the quiz.
  await row(page, "same mass").getByRole("link", { name: /^Edit/ }).click();
  await expect(page.getByTestId("answer-type").filter({ visible: true })).toHaveAttribute("data-kind", "truefalse");
  await expect(page.getByLabel("False").filter({ visible: true })).toBeChecked();
  await page.getByLabel("Question", { exact: true }).filter({ visible: true }).fill("A mole of any gas has the same volume.");
  await page.getByRole("button", { name: /^Save (changes|and activate)$/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tests/${c.draftQuizId}\\?tab=questions`));
  await expect(row(page, "same volume").filter({ visible: true })).toBeVisible();

  await page.getByTestId("add-question").filter({ visible: true }).click();
  await page.getByTestId("answer-type-truefalse").filter({ visible: true }).click();
  await form.getByLabel("Question", { exact: true }).fill("Ice is a solid.");
  await form.getByLabel("True", { exact: true }).check();
  await form.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
  await expect(row(page, "Ice is a solid.").filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: "Set all points…" }).filter({ visible: true }).click();
  await page.getByLabel("Points for each question").fill("3");
  await page.getByRole("button", { name: "Set points" }).click();
  await expect(row(page, "same volume").filter({ visible: true }).getByRole("spinbutton")).toHaveValue("3");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("2. a practice: add from the skill's row, write another, back with Undo", async ({ page }) => {
  await signIn(page);
  await page.goto(`/classes/${c.courseId}/practice/${c.reviewId}?tab=skills`);
  await closeTour(page);
  const skill = page.getByTestId("chosen-skill").filter({ visible: true }).first();
  const before = Number(/(\d+) questions/.exec((await skill.textContent()) ?? "")?.[1]);
  await skill.getByRole("button", { name: /^Add question to/ }).click();
  await page.getByTestId("answer-type-truefalse").click();
  await expect(page).toHaveURL(/questions\/new\?type=truefalse&back=practice\./);
  const write = async (text: string, button: string) => {
    await page.getByLabel("Question", { exact: true }).filter({ visible: true }).fill(text);
    await page.getByLabel("True", { exact: true }).filter({ visible: true }).check();
    await page.getByRole("button", { name: button }).filter({ visible: true }).click();
  };
  await write("Two moles is more than one.", "Add and write another");
  await page.getByTestId("answer-type-truefalse").filter({ visible: true }).click();
  await expect(page.getByTestId("added-note").filter({ visible: true })).toBeVisible();
  await expect(page.getByLabel("Question", { exact: true }).filter({ visible: true })).toHaveText("");
  await write("Three moles is more than two.", "Add to practice");
  await expect(page).toHaveURL(new RegExp(`/practice/${c.reviewId}\\?tab=skills$`));
  await expect(skill).toContainText(`${before + 2} questions`);
  await expect(skill).toContainText("Just added");
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(skill).toContainText(`${before + 1} questions`);
});
