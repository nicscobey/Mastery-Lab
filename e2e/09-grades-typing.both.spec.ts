import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seed } from "./seed-data";

// Typing grades and statuses in the gradebook (docs/gradebook-typing-design.md),
// on its own class (e2e/grade-fixture.mjs): Ana has practice 100%, a shared
// quiz 3 / 4, a quiz not shared yet and a Missing "Extra practice" that's in no
// category; Ben did nothing. Her class grade is 100×.4 + 75×.6 = 85.
test.describe.configure({ mode: "serial" });

type Made = { teacher: string; student: string; courseId: string };
let made: Made;
test.beforeAll(() => {
  test.setTimeout(90_000);
  made = JSON.parse(execFileSync("node", ["e2e/grade-fixture.mjs", seed.password], { encoding: "utf8" }));
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}
async function openGrades(page: Page) {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/grades?unit=all`);
  await closeTour(page);
  await settled(page);
}
const row = (page: Page, name = "Ana Ortiz") => page.getByTestId("grades-row").filter({ hasText: name });
/** "Ben" is Ben-1a2b on the page. */
const cell = (page: Page, title: string, name = "Ana Ortiz") => row(page, name).getByRole("gridcell", { name: new RegExp(`^${name}[^,]*, ${title}:`) });
const text = (page: Page, title: string, name?: string) => cell(page, title, name).getByTestId("grades-cell-text");
const grade = (page: Page) => row(page).getByTestId("class-grade");
const saved = (page: Page) => expect(page.getByTestId("grades-saved")).toHaveText("✓ Saved");
const panel = (page: Page) => page.getByTestId("grade-panel");

test("type a score: it saves, counts, survives a reload, and Delete goes back to the student's own", async ({ page }) => {
  await openGrades(page);
  await expect(grade(page)).toContainText("85%");
  await cell(page, "Shared quiz").click();
  await page.keyboard.type("4");
  await expect(page.getByTestId("grade-choices")).toContainText("Points out of 4, or a percent like 80%");
  await page.keyboard.press("Enter");
  await expect(text(page, "Shared quiz")).toHaveText("4 / 4");
  await expect(cell(page, "Shared quiz")).toHaveAccessibleName(/entered by you/);
  await expect(page.getByTestId("toast")).toContainText("Ana Ortiz, Shared quiz: 4 / 4");
  // Enter goes down a student.
  await expect(cell(page, "Shared quiz", "Ben")).toBeFocused();
  await expect(grade(page)).toContainText("100%");
  await saved(page);
  await page.reload();
  await settled(page);
  await expect(text(page, "Shared quiz")).toHaveText("4 / 4");
  await cell(page, "Shared quiz").click();
  await page.keyboard.press("Delete");
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
  await expect(grade(page)).toContainText("85%");
});

test("what can't be used says so and saves nothing; Esc, a second click, percents and the arrows", async ({ page }) => {
  await openGrades(page);
  const quiz = cell(page, "Shared quiz");
  await quiz.click();
  await page.keyboard.type("9");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "more than twice the 4 points" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
  await expect(quiz).toBeFocused();
  // Clicking the selected cell opens it with its score, all of it selected.
  await quiz.click();
  await expect(quiz.getByRole("textbox")).toHaveValue("3");
  await page.keyboard.type("50%");
  await page.keyboard.press("Tab");
  await expect(text(page, "Shared quiz")).toHaveText("2 / 4");
  await page.keyboard.press("Shift+Tab");
  await expect(quiz).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(cell(page, "Shared quiz", "Ben")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  // Clicking away saves too.
  await page.keyboard.type("1");
  await page.getByTestId("class-grade-rule").click();
  await expect(text(page, "Shared quiz")).toHaveText("1 / 4");
  await saved(page);
  // Each Undo takes back one change.
  const undo = page.getByRole("button", { name: "Undo", exact: true }).first();
  await undo.click();
  await expect(text(page, "Shared quiz")).toHaveText("2 / 4");
  await undo.click();
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
  await expect(undo).toBeDisabled();
  await saved(page);
  await page.reload();
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
});

test("statuses color the cell and keep the score; excused shows only Excused", async ({ page }) => {
  await openGrades(page);
  const quiz = cell(page, "Shared quiz");
  await expect(cell(page, "Extra practice")).toHaveAttribute("data-status", "missing");
  await expect(cell(page, "Extra practice")).toHaveCSS("background-color", "rgb(250, 207, 201)");
  await quiz.click();
  await page.keyboard.type("mi");
  await page.keyboard.press("Enter");
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4Missing");
  await expect(quiz).toHaveCSS("background-color", "rgb(250, 207, 201)");
  await saved(page);
  await expect(grade(page), "only a label: the score counts").toContainText("85%");
  // The list under the cell does the same as typing.
  await quiz.click();
  await page.keyboard.press("Enter");
  await page.getByTestId("grade-choices").getByRole("button", { name: "Late" }).click();
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4Late");
  await expect(quiz).toHaveCSS("background-color", "rgb(203, 226, 247)");
  await page.keyboard.type("ex");
  await page.keyboard.press("Enter");
  await expect(text(page, "Shared quiz")).toHaveText("Excused");
  await expect(quiz).toHaveCSS("background-color", "rgb(251, 232, 166)");
  await expect(grade(page)).toContainText("100%");
  await quiz.click();
  await page.keyboard.press("Delete");
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
  await expect(grade(page)).toContainText("85%");
});

test("the details: score, status, a note, history and moving between students; the student sees the grade and the note", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await openGrades(page);
  await cell(page, "Shared quiz").click();
  await page.keyboard.press("Space");
  const details = panel(page);
  await expect(details.getByRole("heading", { name: /^Ana Ortiz/ })).toBeVisible();
  await expect(details.getByRole("link", { name: "Open Ana’s work" })).toHaveAttribute("href", /\/tests\/|\/assessments\//);
  await details.getByLabel("Grade", { exact: true }).fill("2");
  // Straight to a status: the score is saved on the way.
  await details.getByRole("radio", { name: "Late" }).check();
  await expect(text(page, "Shared quiz")).toHaveText("2 / 4Late");
  await expect(details).toContainText("Typed in. Ana’s own: 3 / 4.");
  await saved(page);
  await expect(details.getByTestId("grade-history")).toContainText("Grade entered: 2 / 4");
  await expect(details.getByTestId("grade-history")).toContainText("Marked Late, nothing off");
  await details.getByRole("button", { name: "Add a note to Ana" }).click();
  await details.getByRole("textbox", { name: "Note to Ana" }).fill("Come see me about question 3.");
  await details.getByRole("button", { name: "Save note" }).click();
  await expect(details.getByTestId("grade-note")).toContainText("Come see me about question 3.");
  await saved(page);
  await details.getByRole("button", { name: "Next student" }).click();
  await expect(details.getByRole("heading", { name: /^Ben/ })).toBeVisible();
  await expect(details).not.toContainText("Come see me");

  const student = await (await browser.newContext()).newPage();
  await signIn(student, made.student);
  await student.goto(`/classes/${made.courseId}/grades`);
  await settled(student);
  const quiz = student.getByTestId("grade-item").filter({ hasText: "Shared quiz" });
  await expect(quiz).toContainText("50%");
  await expect(quiz).toContainText("Entered by your teacher. Late");
  await expect(quiz.getByTestId("grade-item-note")).toContainText("Come see me about question 3.");
  await expect(student.getByTestId("class-grade-number")).toHaveText("70%");
  await student.context().close();

  await details.getByRole("button", { name: "Previous student" }).click();
  await details.getByRole("button", { name: "Go back to it" }).click();
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
  await details.getByRole("button", { name: "Close details" }).click();
  await expect(details).toHaveCount(0);
  await expect(cell(page, "Shared quiz")).toBeFocused();
  await saved(page);
});

test("paste a column from a spreadsheet; one Undo takes it all back", async ({ page }) => {
  await openGrades(page);
  await cell(page, "Extra practice").click();
  const paste = (value: string) =>
    cell(page, "Extra practice").evaluate((el, v) => {
      const data = new DataTransfer();
      data.setData("text/plain", v);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, value);
  await paste("90%\nabc\n");
  await expect(page.getByTestId("toast")).toContainText('Nothing pasted. Line 2, "abc": Use EX, MI or LA for a status.');
  await paste("90%\r\nEX\r\n");
  await expect(page.getByTestId("toast")).toContainText("Pasted 2 grades.");
  await expect(text(page, "Extra practice")).toHaveText("90%");
  await expect(text(page, "Extra practice", "Ben")).toHaveText("Excused");
  await saved(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text(page, "Extra practice")).toHaveText("0%Missing");
  await expect(text(page, "Extra practice", "Ben")).toHaveText("0%Missing");
  await saved(page);
  await page.reload();
  await expect(text(page, "Extra practice")).toHaveText("0%Missing");
});

test("a phone: the details are a sheet from the bottom, and nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGrades(page);
  await cell(page, "Shared quiz").scrollIntoViewIfNeeded();
  await cell(page, "Shared quiz").click();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  const box = (await panel(page).boundingBox())!;
  expect(Math.round(box.x)).toBe(0);
  expect(Math.round(box.y + box.height)).toBe(844);
  await panel(page).getByLabel("Grade", { exact: true }).fill("4");
  await panel(page).getByLabel("Grade", { exact: true }).press("Enter");
  await expect(text(page, "Shared quiz")).toHaveText("4 / 4");
  await panel(page).getByRole("button", { name: "Go back to it" }).click();
  await expect(text(page, "Shared quiz")).toHaveText("3 / 4");
  await saved(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("Fill in empty scores leaves a score typed on missing work, and so does its Undo", async ({ page }) => {
  await openGrades(page);
  await cell(page, "Extra practice").click();
  await page.keyboard.type("70%");
  await page.keyboard.press("Enter");
  await expect(text(page, "Extra practice")).toContainText("70%");
  await saved(page);
  const choose = async (name: string) => {
    await page.getByRole("button", { name: "Options for Extra practice" }).click();
    await page.getByTestId("column-menu").getByRole("menuitem", { name }).click();
  };
  await choose("Fill in empty scores…");
  const box = page.getByTestId("change-scores");
  await expect(box).toContainText("So are scores you typed.");
  await box.getByRole("combobox", { name: "Points or percent" }).selectOption("percent");
  await box.getByRole("textbox", { name: "Score" }).fill("20");
  for (const who of ["Everyone with no score, due or not", "Students who are missing it"]) {
    await box.getByRole("radio", { name: who }).check();
    await expect(box.getByTestId("score-preview").locator("tbody tr")).toHaveCount(1);
    await expect(box.getByTestId("score-preview")).toContainText("Ben");
  }
  await box.getByRole("button", { name: "Apply to 1 score" }).click();
  await expect(text(page, "Extra practice", "Ben")).toContainText("20%");
  await expect(text(page, "Extra practice")).toContainText("70%");
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(text(page, "Extra practice", "Ben")).toHaveText("0%Missing");
  await expect(text(page, "Extra practice")).toContainText("70%");
  // Filled in again, and taken back from the menu.
  await choose("Fill in empty scores…");
  await box.getByRole("button", { name: "Apply to 1 score" }).click();
  await expect(box).toHaveCount(0);
  await choose("Undo filled-in scores");
  await expect(page.getByTestId("toast")).toContainText("Took back the filled-in scores");
  await expect(text(page, "Extra practice", "Ben")).toHaveText("0%Missing");
  await page.reload();
  await settled(page);
  await expect(text(page, "Extra practice")).toContainText("70%");
  await cell(page, "Extra practice").click();
  await page.keyboard.press("Delete");
  await expect(text(page, "Extra practice")).toHaveText("0%Missing");
  await saved(page);
});
