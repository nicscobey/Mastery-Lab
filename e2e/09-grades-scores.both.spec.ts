import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Fill in empty scores, Curve scores and Hide scores, in an item's menu on Grades
// (docs/grade-changes-design.md). Each test takes back what it changed.
const { earth } = seed;
const { ada, gia, lee, mo } = earth.students;
const [e1] = earth.periods;
const url = `/classes/${earth.id}/grades?period=${e1.id}`;

const button = (page: Page) => page.getByRole("button", { name: "Options for Rocks practice" });
const menu = (page: Page) => page.getByTestId("column-menu");
const box = (page: Page) => page.getByTestId("change-scores");
const score = (page: Page, name: string) => page.getByTestId("grades-row").filter({ hasText: name }).getByTestId("grades-cell-text").first();
const cell = (page: Page, name: string) => page.getByTestId("grades-row").filter({ hasText: name }).getByTestId("grades-cell").first();
const preview = (page: Page) => box(page).getByTestId("score-preview").locator("tbody tr");

async function choose(page: Page, name: string | RegExp) {
  await expect(button(page)).toBeEnabled();
  await settled(page);
  await button(page).click();
  await menu(page).getByRole("menuitem", { name }).click();
}

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });
  test.describe.configure({ mode: "serial" });

  test("fill in a missing score: a preview, then the score, what it was, and Undo", async ({ page }) => {
    await page.goto(url);
    await choose(page, "Fill in empty scores…");
    await expect(box(page)).toContainText(`Rocks practice · ${e1.label}`);
    await expect(preview(page)).toHaveCount(1);
    await expect(preview(page)).toContainText(mo.name);
    await box(page).getByRole("textbox", { name: "Score" }).fill("");
    await expect(box(page)).toContainText("Type a number from 0 to 100.");
    await expect(box(page).getByRole("button", { name: "Apply" })).toBeDisabled();
    await box(page).getByRole("textbox", { name: "Score" }).fill("50");
    await expect(preview(page).getByRole("cell")).toHaveText(["0%", "50%"]);
    await expect(score(page, mo.name), "nothing is saved before Apply").toHaveText("0%Missing");
    await box(page).getByRole("button", { name: "Apply to 1 score" }).click();
    await expect(box(page)).toHaveCount(0);
    await expect(score(page, mo.name)).toContainText("50%");
    await expect(score(page, mo.name)).toHaveText("50%Missing");
    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await expect(score(page, mo.name)).toHaveText("0%Missing");
  });

  test("curve: everyone with a score, never over 100% unless allowed; taken back from the menu", async ({ page }) => {
    await page.goto(url);
    await choose(page, /^Curve scores…/);
    // Ada 85, Gia 100; Mo has none.
    const add = box(page).getByRole("textbox", { name: "Add" });
    await add.fill("10");
    await expect(preview(page).filter({ hasText: ada.name }).getByRole("cell")).toHaveText(["85%", "95%"]);
    await expect(preview(page).filter({ hasText: gia.name }).getByRole("cell")).toHaveText(["100%", "100%"]);
    await expect(preview(page).filter({ hasText: mo.name })).toHaveCount(0);
    await box(page).getByRole("checkbox", { name: "Allow more than 100%" }).check();
    await expect(preview(page).filter({ hasText: gia.name }).getByRole("cell").last()).toHaveText("110%");
    await box(page).getByRole("radio", { name: /Make the highest score 100%/ }).check();
    await expect(box(page)).toContainText("The highest score is already 100%.");
    await box(page).getByRole("radio", { name: "Add the same to every score" }).check();
    await box(page).getByRole("checkbox", { name: "Allow more than 100%" }).uncheck();
    await box(page).getByRole("button", { name: /^Apply to \d scores$/ }).click();
    await expect(box(page)).toHaveCount(0);
    await expect(cell(page, ada.name)).toContainText("Curved · was 85%");
    await expect(cell(page, lee.name)).toContainText("Curved");
    await expect(score(page, mo.name)).toHaveText("0%Missing");
    await page.reload();
    await expect(score(page, ada.name)).toContainText("95%");
    await choose(page, /^Undo curve/);
    await expect(score(page, ada.name)).toHaveText("85%");
    await expect(cell(page, ada.name)).not.toContainText("Curved");
  });
});

// Hide scores, on its own class (e2e/grade-fixture.mjs): Ana has practice 100%
// (40% of the grade) and a shared quiz, 75% (60%), so 85% with it.
test.describe("hide scores", () => {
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
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    await closeTour(page);
  }

  test("the teacher hides a shared score: the student loses it until it's undone or shared again", async ({ page: teacher, browser }) => {
    test.setTimeout(120_000);
    const student = await (await browser.newContext()).newPage();
    await Promise.all([signIn(teacher, made.teacher), signIn(student, made.student)]);
    const grade = student.getByTestId("class-grade-number");
    const quiz = student.getByTestId("grade-item").filter({ hasText: "Shared quiz" });
    /** What Ana's own Grades page says now. */
    const anaSees = async (total: string, item: string) => {
      await student.goto(`/classes/${made.courseId}/grades`);
      await settled(student);
      await expect(grade).toHaveText(total);
      await expect(quiz).toContainText(item);
    };
    const open = async (title: string) => {
      const options = teacher.getByRole("button", { name: `Options for ${title}` });
      await expect(options).toBeEnabled();
      await settled(teacher);
      await options.click();
    };
    const hideRow = menu(teacher).getByRole("menuitem", { name: "Hide scores from students…" });
    const hide = async () => {
      await open("Shared quiz");
      await hideRow.click();
      const ask = teacher.getByTestId("hide-scores");
      await expect(ask).toContainText("Hide Period 1’s scores? 1 student can see theirs now.");
      await ask.getByRole("button", { name: "Hide scores" }).click();
      await expect(ask).toHaveCount(0);
    };
    await anaSees("85%", "75% · 3 / 4");

    await teacher.goto(`/classes/${made.courseId}/grades?unit=all`);
    // Nothing to hide where nothing is shared.
    await open("Hidden quiz");
    await expect(menu(teacher).getByRole("menuitem", { name: /^Share scores/ })).toBeVisible();
    await expect(hideRow).toHaveCount(0);
    await teacher.keyboard.press("Escape");

    // The teacher still sees the score, and it can be undone (the message stays 10 seconds).
    await hide();
    await expect(teacher.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" }).getByTestId("grades-cell").filter({ hasText: "3 / 4" })).toContainText("Not shared yet");
    await teacher.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await open("Shared quiz");
    await expect(hideRow).toBeVisible();
    await teacher.keyboard.press("Escape");
    await anaSees("85%", "75% · 3 / 4");

    // Hidden again, then shared again from the quiz's results.
    await hide();
    await open("Shared quiz");
    await menu(teacher).getByRole("menuitem", { name: /^Share scores/ }).click();
    await expect(teacher.getByText("(hidden from students now)")).toBeVisible();
    await anaSees("100%", "Your teacher hasn’t shared this score yet");
    await expect(quiz).not.toContainText("%");
    await teacher.getByRole("button", { name: "Release results" }).click();
    await acceptConfirm(teacher, /^Release results in Period 1/);
    await expect(teacher.getByText("(hidden from students now)")).toHaveCount(0);
    await anaSees("85%", "75% · 3 / 4");
    await student.context().close();
  });
});
