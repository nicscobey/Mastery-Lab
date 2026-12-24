import { expect, test, type Page } from "@playwright/test";
import { closeTour, saveChanges } from "./helpers";
import { gradeInDb, seedGraderClass, seedObserver, type GraderClass } from "./grader-seed";
import { seed } from "./seed-data";

// Full rubrics (docs/rubrics-design.md; docs/review/rubrics.md): made from a
// ready-made one, changed, put on a hand-in, scored with a click a row, shown
// to the student row by row and to the teacher for the whole class; changed
// after grading without touching a score; from a spreadsheet, shared, printed.
// Its own class of 3 students who each handed in 1 page (e2e/grader-seed.ts).

test.describe.configure({ mode: "serial" });

let g: GraderClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  g = await seedGraderClass({ students: 3, pages: 1, label: `r83-${browserName}` });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
// The app keeps the page before this one, hidden.
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png`, fullPage: true });
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const row = (page: Page, title: string) => seen(page, "score-row").filter({ hasText: title });
const saved = (page: Page) => expect(seen(page, "grader-save")).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
/** Opens the grader on a student; it takes keys and clicks once their page is drawn. */
const grade = async (page: Page, student: number) => {
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}/grade?period=${g.periodId}&student=${g.students[student].id}`);
  await expect(seen(page, "grader-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
};

test("1. a rubric from a ready-made one: levels fill in, each row has its own number, and changes save", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto(`/classes/${g.courseId}/rubrics`);
  await expect(page.getByText("No rubrics yet.")).toBeVisible();
  await page.getByRole("link", { name: "New rubric" }).click();
  await page.getByRole("button", { name: "Lab report" }).click();
  await expect(page.getByRole("textbox", { name: "Rubric name" })).toHaveValue("Lab report");
  const data = seen(page, "new-rubric-row").nth(1);
  await expect(data.getByLabel("Data table, level 2 points")).toHaveValue("2");
  await data.getByRole("button", { name: "One more level in Data table" }).click();
  await expect(data.getByLabel("Data table, level 4 points")).toHaveValue("0");
  await shot(page, "rubric-new");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways(page);
  await shot(page, "rubric-new-phone");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Create rubric" }).click();

  await expect(seen(page, "rubric-editor")).toBeVisible();
  await expect(seen(page, "rubric-row")).toHaveCount(5);
  await page.getByRole("textbox", { name: "Rubric name" }).fill("Lab write-up");
  await page.getByRole("textbox", { name: "Row 5 name" }).fill("Safety");
  await expect(seen(page, "save-status")).toContainText("Saved");
  await shot(page, "rubric-edit");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways(page);
  await shot(page, "rubric-edit-phone");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Rubric name" })).toHaveValue("Lab write-up");
  await expect(page.getByRole("textbox", { name: "Row 5 name" })).toHaveValue("Safety");
});

test("2. on a hand-in: it sets the points, and students can score themselves", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=settings`);
  await closeTour(page);
  const settings = seen(page, "hand-in-rubric");
  await expect(settings.getByTestId("rubric-card")).toContainText("10 points");
  await settings.getByRole("button", { name: "Use another" }).click();
  const pick = seen(page, "pick-rubric");
  await pick.getByRole("radio", { name: /Lab write-up/ }).check();
  await expect(pick).toContainText("Points will change from 10 to 20, to match this rubric.");
  await shot(page, "rubric-pick");
  await pick.getByRole("button", { name: "Use this rubric" }).click();
  await expect(settings.getByTestId("rubric-card")).toContainText("Lab write-up");
  await page.getByLabel("Score themselves after they hand in").check();
  await settings.scrollIntoViewIfNeeded();
  await shot(page, "rubric-on-hand-in");
  await saveChanges(page);
  await page.goto(`/classes/${g.courseId}/rubrics`);
  await expect(seen(page, "rubric-line")).toContainText("Cell diagram");
  await shot(page, "rubric-list");
});

test("3. a student reads the rubric and scores themselves", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, g.students[0].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  const own = seen(page, "self-score");
  await expect(own.getByTestId("self-score-row")).toHaveCount(5);
  await own.getByRole("group", { name: "Calculations" }).getByRole("button", { name: /Partly/ }).click();
  await own.getByRole("group", { name: "Safety" }).getByRole("button", { name: /Complete/ }).click();
  await expect(own).toContainText("You’ve scored 2 of 5 rows.");
  await noSideways(page);
  await shot(page, "rubric-self-score-phone");
  await own.getByRole("button", { name: "Send to your teacher" }).click();
  await expect(own.getByText("Sent", { exact: true })).toBeVisible();
});

test("4. grading: a click or a key a row, a comment on one, and what the student thought", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await grade(page, 0);
  await expect(seen(page, "score-row")).toHaveCount(5);
  await page.locator("body").press("1");
  await page.locator("body").press("1");
  await row(page, "Calculations").getByRole("button", { name: "Partly, 3 points" }).click();
  await expect(seen(page, "rows-left")).toHaveText("2 rows left");
  await saved(page);
  await expect(seen(page, "grader-graded")).toHaveText("Not graded yet");
  await page.getByRole("button", { name: /^Show .*own scores$/ }).click();
  await row(page, "Calculations").getByRole("button", { name: /Comment on/ }).click();
  await row(page, "Calculations").getByRole("textbox", { name: "Comment on Calculations" }).fill("Check the units.");
  await page.getByRole("button", { name: "Show descriptions" }).click();
  await shot(page, "rubric-grader");
  await page.getByRole("button", { name: "Hide descriptions" }).click();
  await row(page, "Conclusion").getByRole("button", { name: "Complete, 5 points" }).click();
  await row(page, "Safety").getByRole("button", { name: "Complete, 2 points" }).click();
  await expect(seen(page, "grader-rows-total")).toHaveText("17 of 20");
  await expect(seen(page, "rows-left")).toContainText("Every row scored");
  await expect(seen(page, "grader-graded")).toHaveText("✓ Graded");
  await saved(page);
  await shot(page, "rubric-grader-done");

  await grade(page, 1);
  await page.getByRole("button", { name: "Full points" }).click();
  await expect(seen(page, "grader-rows-total")).toHaveText("20 of 20");
  await saved(page);

  // Before the page's scripts arrive the rows take no scores, so none can vanish unsaved.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  // Safari keeps the rows hidden until the scripts are here, so by what's in the page.
  const early = page.getByTestId("score-row").filter({ hasText: "Calculations" });
  const typedPoints = early.getByLabel(/^Calculations points/);
  await expect(typedPoints).toHaveValue("6");
  await expect(typedPoints).toBeDisabled();
  await expect(early.getByLabel("Partly, 3 points")).toBeDisabled();
  release();
  await expect(typedPoints).toBeEnabled();
  await page.unroute(/\/_next\/static\/.*\.js/);

  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=results`);
  const results = seen(page, "row-results");
  await expect(results).toContainText("2 of 3 students graded.");
  const calc = results.getByTestId("row-result").filter({ hasText: "Calculations" });
  await expect(calc).toContainText("75%");
  await expect(calc).toContainText("Lowest row");
  await calc.getByRole("button", { name: "Partly: 1" }).click();
  await expect(calc.getByRole("link", { name: g.students[0].name })).toBeVisible();
  await shot(page, "rubric-class-results");
});

test("5. the student sees each row, the level reached and what full points takes", async ({ page }) => {
  await signIn(page, g.students[0].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await expect(seen(page, "receipt-score")).toContainText("17 of 20 points · 85%");
  const calc = seen(page, "rubric-result-row").filter({ hasText: "Calculations" });
  await expect(calc).toContainText("3 of 6");
  await expect(calc).toContainText("Check the units.");
  await expect(calc).toContainText("Every step shown, with units and sig figs.");
  await shot(page, "rubric-student");
  await page.getByRole("button", { name: "Show every level" }).click();
  await expect(calc).toContainText("No work shown.");

  // On Grades, inside the opened score.
  await page.goto(`/classes/${g.courseId}/grades`);
  await page.locator("summary, button").filter({ hasText: "Cell diagram" }).first().click();
  await expect(seen(page, "rubric-result-row")).toHaveCount(5);
  await shot(page, "rubric-my-grades");
});

test("5b. an observer sees the same rows in the opened score", async ({ page }) => {
  const observer = await seedObserver(g.students[0].id);
  await signIn(page, observer.email);
  await page.goto(`/family/${g.students[0].id}/classes/${g.courseId}/grades`);
  await page.locator("summary, button").filter({ hasText: "Cell diagram" }).first().click();
  await expect(seen(page, "rubric-result-row")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: `How ${g.students[0].name.split(" ")[0]} did on each row` })).toBeVisible();
  await shot(page, "rubric-observer");
});

test("6. changing the rubric after grading keeps the scores, or grades again", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=settings`);
  await closeTour(page);
  await seen(page, "hand-in-rubric").getByRole("button", { name: "Change it" }).click();
  const change = seen(page, "change-rubric");
  await change.getByLabel("Safety points", { exact: true }).fill("4");
  await change.getByRole("button", { name: "Use these changes" }).click();
  const ask = seen(page, "already-scored");
  await expect(ask).toContainText("You changed Safety from 2 points to 4.");
  await shot(page, "rubric-already-scored");
  await ask.getByRole("button", { name: "Keep those 2 scores" }).click();
  await saveChanges(page);

  await grade(page, 0);
  await expect(seen(page, "kept-rubric")).toContainText("out of 20");
  await expect(seen(page, "grader-rows-total")).toHaveText("17 of 20");
  await seen(page, "kept-rubric").getByRole("button", { name: "Use the new rubric" }).click();
  await expect(seen(page, "grading-again")).toContainText("the earlier score stands: 17 of 20");
  await expect(seen(page, "rows-left")).toHaveText("1 row left");
  await row(page, "Safety").getByRole("button", { name: "Complete, 4 points" }).click();
  await saved(page);
  await expect(seen(page, "grader-rows-total")).toHaveText("19 of 22");
  // The third student is graded with the new one.
  await grade(page, 2);
  await expect(seen(page, "grader-rows-total")).toHaveText("– of 22");
});

test("7. from a spreadsheet, shared, printed, put away", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto(`/classes/${g.courseId}/rubrics`);
  await page.getByRole("button", { name: "Add from a spreadsheet" }).click();
  const box = seen(page, "rubric-spreadsheet");
  await box.getByLabel("Spreadsheet file").setInputFiles({
    name: "talk.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Rubric Name,Criteria Name,Criteria Description,Criteria Enable Range,Rating Name,Rating Description,Rating Points,Rating Name,Rating Description,Rating Points\nTalk,Voice,,false,Clear,Everyone hears.,4,Quiet,,1\nTalk,Slides,,false,Clear,,2,None,,0\n"),
  });
  await expect(box).toContainText("Voice");
  await shot(page, "rubric-spreadsheet");
  await box.getByRole("button", { name: "Add rubric" }).click();
  const talk = seen(page, "rubric-line").filter({ hasText: "Talk" });
  await expect(talk).toContainText("6");

  await talk.getByRole("link", { name: "Talk" }).click();
  await page.getByRole("button", { name: "Share or copy" }).click();
  await page.getByRole("radio", { name: /Every teacher at my school/ }).check();
  await shot(page, "rubric-share");
  // The page refreshes once it's shared; leaving during that would bring Safari back to it.
  const here = new URL(page.url()).pathname;
  const refreshed = page.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname === here);
  await seen(page, "share-rubric").getByRole("button", { name: "Share", exact: true }).click();
  await expect(seen(page, "share-rubric")).toHaveCount(0);
  await (await refreshed).finished();
  const id = here.split("/").pop();
  await page.goto(`/print/rubrics/${id}`);
  await expect(page.getByText("Everyone hears.").filter({ visible: true }).first()).toBeVisible();
  await shot(page, "rubric-print");

  await page.goto(`/classes/${g.courseId}/rubrics`);
  await expect(talk).toContainText("Everyone at school");
  await talk.locator("summary").click();
  await talk.getByRole("button", { name: "Put away" }).click();
  await expect(talk).toHaveCount(0);
  await page.getByRole("button", { name: "Put away (1)" }).click();
  await expect(talk).toBeVisible();
});

test("8. work scored before rubrics had levels opens as it was", async ({ page }) => {
  await gradeInDb(g, g.students[2].id, { rubric: [3, 4, 6, 5, 4], total: 21, note: "", marks: [] });
  await signIn(page, g.teacherEmail);
  await grade(page, 2);
  await expect(seen(page, "grader-rows-total")).toHaveText("21 of 22");
  await expect(seen(page, "own-score")).toContainText("The rubric gives 22 of 22.");
  await seen(page, "own-score").getByRole("button", { name: "Use the rubric’s score" }).click();
  await expect(seen(page, "grader-rows-total")).toHaveText("22 of 22");
  await saved(page);
});

test("9. the teacher overrides the rubric's score: it needs every row, and can be taken back", async ({ page }) => {
  const name = g.students[2].name;
  await signIn(page, g.teacherEmail);
  await grade(page, 0);
  // A row still to score: nothing to override yet.
  await row(page, "Safety").getByLabel(/^Safety points/).fill("");
  await expect(seen(page, "rows-left")).toHaveText("1 row left");
  await expect(seen(page, "override-score")).toHaveCount(0);
  await row(page, "Safety").getByRole("button", { name: "Complete, 4 points" }).click();
  await saved(page);

  await grade(page, 2);
  await row(page, "Calculations").getByRole("button", { name: "Partly, 3 points" }).click();
  await expect(seen(page, "grader-rows-total")).toHaveText("19 of 22");
  await seen(page, "override-score").click();
  const own = seen(page, "own-score");
  const box = own.getByRole("textbox", { name: `${name.split(" ")[0]}’s final score, out of 22` });
  await expect(box).toBeFocused();
  await box.fill("23");
  await expect(own.getByRole("alert")).toHaveText("Type a score from 0 to 22.");
  await box.fill("21");
  await expect(own).toContainText("The rubric gives 19 of 22. The final score counts. Students and observers see both.");
  await expect(seen(page, "grader-rows-total")).toHaveText("21 of 22");
  await expect(seen(page, "grader-graded")).toHaveText("✓ Graded");
  await saved(page);
  await shot(page, "override-grader");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways(page);
  await own.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/override-grader-phone.png" });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Without every row the final score waits.
  await row(page, "Safety").getByLabel(/^Safety points/).fill("");
  await expect(own).toContainText("Score every row to make this count.");
  await expect(seen(page, "grader-rows-total")).toHaveText("15 of 22");
  await expect(seen(page, "grader-graded")).toHaveText("Not graded yet");
  await saved(page);
  await grade(page, 2);
  await expect(box).toHaveValue("21");
  await expect(seen(page, "grader-graded")).toHaveText("Not graded yet");
  await row(page, "Safety").getByRole("button", { name: "Complete, 4 points" }).click();
  await expect(seen(page, "grader-rows-total")).toHaveText("21 of 22");
  await saved(page);

  // Taken back, then given again.
  await own.getByRole("button", { name: "Use the rubric’s score" }).click();
  await expect(seen(page, "grader-rows-total")).toHaveText("19 of 22");
  await saved(page);
  await seen(page, "override-score").click();
  await box.fill("21");
  await saved(page);

  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=results`);
  await expect(seen(page, "hand-in-score").filter({ hasText: "21 / 22" })).toContainText("Rubric gave 19");
  await shot(page, "override-results");
});

test("10. the student and an observer see what the rubric gives and the score that counts", async ({ page }) => {
  const both = "The rubric gives 19 of 22. The teacher changed the score to 21 of 22.";
  await signIn(page, g.students[2].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await expect(seen(page, "receipt-score")).toContainText("21 of 22 points");
  await expect(seen(page, "rubric-override")).toHaveText(both);
  await shot(page, "override-student");
  await page.context().clearCookies();
  const observer = await seedObserver(g.students[2].id);
  await signIn(page, observer.email);
  await page.goto(`/family/${g.students[2].id}/classes/${g.courseId}/grades`);
  await page.locator("summary, button").filter({ hasText: "Cell diagram" }).first().click();
  await expect(seen(page, "rubric-override")).toHaveText(both);
  await shot(page, "override-observer");
});
