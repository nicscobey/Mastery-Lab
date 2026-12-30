import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seedNumberClass } from "./number-seed";
import { dueBefore, gradePaper, quizCounts, seedScoreSoFar, type ScoreSoFar } from "./score-so-far-seed";
import { seed } from "./seed-data";

// The score so far (docs/review/score-so-far.md): while a teacher still has
// answers to grade, what the student, their observer and the teacher see, and
// the final score after. Sitting it in the browser is in e2e/82.
test.describe.configure({ mode: "serial" });

let c: ScoreSoFar;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedScoreSoFar(`s83-${browserName}`);
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
/** A picture at computer and phone width, with nothing off to the side on either. */
async function look(page: Page, name: string) {
  for (const [size, width, height] of [["phone", 375, 800], ["wide", 1280, 900]] as const) {
    await page.setViewportSize({ width, height });
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} ${size}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/so-far-${name}-${size}-${page.context().browser()!.browserType().name()}.png`, fullPage: true });
  }
}
/** The points, not a clock at 36 minutes past. */
const POINTS = /(?<![:\d])36(?!\d)/;
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const row = (page: Page, title: string) => page.getByTestId("grade-item").filter({ hasText: title });

test("1. before the scores are released: no score so far", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/tests/${c.periodTestId}`);
  await expect(page.getByTestId("test-result")).toContainText("Your teacher still has some of your answers to grade.");
  await expect(page.getByTestId("score-so-far")).toHaveCount(0);
  await expect(page.getByTestId("test-result")).not.toContainText(POINTS);
});

test("2. the teacher: the setting, the results, and releasing before the grading is done", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.testId}?tab=settings`);
  await expect(seen(page, "so-far-setting")).toHaveText("You grade 2 of these questions. Until you finish a student’s, they see a score so far for the other 18.");
  await expect(page.getByRole("main")).toContainText("Once a student’s final score is in, they can practice the skills that cost them points, with new questions.");
  await look(page, "setting");

  await page.goto(`/classes/${c.courseId}/tests/${c.testId}/periods/${c.periodId}`);
  const kim = seen(page, "test-result-row").filter({ hasText: "Kim Park" });
  await expect(kim.getByTestId("result-so-far")).toHaveText("36 of 40 so far");
  await expect(kim.getByTestId("result-to-grade")).toHaveText("2 answers to grade, 10 points");
  await expect(seen(page, "test-result-row").filter({ hasText: "Priya Nair" }).getByTestId("result-score")).toContainText("49 / 50");
  await expect(page.getByTestId("test-summary")).toContainText("Average of final scores");
  await expect(page.getByTestId("see-so-far")).toHaveCount(0);

  await page.getByRole("button", { name: "Release results" }).click();
  const ask = page.getByTestId("confirm");
  await expect(ask).toContainText("Release results in Period 2?");
  await expect(ask).toContainText("1 student sees their final score and the answers now. 2 still have answers for you to grade: they see a score so far, and their final score as soon as you finish.");
  await page.screenshot({ path: "test-results/so-far-release.png" });
  await ask.getByRole("button", { name: "Release results" }).click();
  await expect(page.getByTestId("see-so-far")).toHaveText("2 students see a score so far. Each one’s final score shows as soon as you finish grading that student.");
  await look(page, "results");
});

test("3. the student: Home says part of it is ready, never the score; the test shows the points so far", async ({ page }) => {
  await signIn(page, c.student.email);
  const news = page.getByTestId("new-result").filter({ hasText: "Unit 3 Test" });
  await expect(news).toContainText("Part of your score is ready. Ms. Rivera is still grading the rest.");
  await expect(news).not.toContainText(POINTS);
  // Not "final" while the second attempt could still change it.
  const quiz = page.getByTestId("new-result").filter({ hasText: "Unit 4 Quiz" });
  await expect(quiz).toContainText("Your score now, from attempt 1, is ready. Attempt 2 is still being graded.");
  await expect(quiz).not.toContainText("final");
  await look(page, "home");
  await news.getByRole("link", { name: "Unit 3 Test" }).click();
  const soFar = page.getByTestId("score-so-far");
  await expect(soFar.getByRole("heading")).toHaveText("Your score so far");
  await expect(soFar.getByTestId("so-far-points")).toHaveText("36 of 40 points");
  await expect(soFar).toContainText("18 questions scored: 36 of 40 points");
  await expect(soFar).toContainText("2 questions still being graded (19 and 20): 10 points");
  await expect(soFar).toContainText("This isn’t your final score. Ms. Rivera is grading the rest, and the test counts in your class grade after that.");
  await expect(soFar.getByRole("img", { name: "36 of 40 points so far, and 10 points still being graded" })).toBeVisible();
  await expect(page.getByTestId("test-result")).not.toContainText("%");
  await expect(page.getByTestId("answers-heading")).toHaveCount(0);
  await expect(page.getByTestId("missed-skill-row")).toHaveCount(0);
  await look(page, "result");
});

test("4. one of the two answers graded: nothing about it reaches the student", async ({ page }) => {
  await gradePaper(c, c.attempts.kim, [5, null]);
  await signIn(page, c.student.email);
  await page.goto(`/tests/${c.periodTestId}`);
  await expect(page.getByTestId("so-far-points")).toHaveText("36 of 40 points");
  await expect(page.getByTestId("score-so-far")).toContainText("2 questions still being graded (19 and 20): 10 points");
  const html = await page.content();
  for (const secret of ["Secret comment", "Secret: polar", "Unit 3 Test question 1"]) expect(html).not.toContain(secret);
});

test("5. Grades: being graded, the points so far, and not in the grade", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/classes/${c.courseId}/grades`);
  const waiting = page.getByTestId("waiting-items");
  const item = waiting.getByTestId("grade-item").filter({ hasText: "Unit 3 Test" });
  await expect(item.getByTestId("grade-item-score")).toHaveText("Being graded");
  await expect(item).toContainText("36 of 40 so far");
  await expect(item).toContainText("2 questions still being graded");
  await expect(page.getByTestId("my-class-grade")).toContainText("Unit 3 Test isn’t in your grade yet.");
  // 17 of 20 on the quiz's first attempt is all that counts.
  await expect(row(page, "Unit 4 Quiz").getByTestId("grade-item-score")).toHaveText("85%");
  await item.getByRole("button", { name: /Unit 3 Test/ }).click();
  await expect(item.getByTestId("score-so-far")).toContainText("Your score so far");
  await expect(item.getByRole("link", { name: "Open the test" })).toBeVisible();
  await look(page, "grades");
});

test("6. an observer sees the same, said about the student, with nothing to open", async ({ page }) => {
  await signIn(page, c.parent.email);
  await page.goto(`/family/${c.student.id}/classes/${c.courseId}/grades`);
  const item = page.getByTestId("waiting-items").getByTestId("grade-item").filter({ hasText: "Unit 3 Test" });
  await expect(item).toContainText("36 of 40 so far");
  await item.getByRole("button", { name: /Unit 3 Test/ }).click();
  const soFar = item.getByTestId("score-so-far");
  await expect(soFar).toContainText("Kim’s score so far");
  await expect(soFar).toContainText("This isn’t Kim’s final score. Ms. Rivera is grading the rest, and the test counts in Kim’s class grade after that.");
  await expect(item.getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("my-class-grade")).toContainText("Unit 3 Test isn’t in Kim’s grade yet.");
  await look(page, "observer");
});

test("7. several attempts: the finished score stays on top, and the new one has its own", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/tests/${c.periodQuizId}`);
  await expect(page.getByTestId("test-score-title")).toHaveText("Your score now, from attempt 1");
  await expect(page.getByTestId("test-score")).toHaveText("17 / 20 points · 85%");
  const soFar = page.getByTestId("score-so-far");
  await expect(soFar.getByRole("heading")).toHaveText("Attempt 2 so far");
  await expect(soFar).toContainText("1 question still being graded (4): 5 points");
  await expect(soFar.getByTestId("so-far-points")).toHaveText("10 of 15 points");
  await expect(soFar).toContainText("Ms. Rivera is grading the rest, and then the higher of the two scores counts.");
  await expect(page.getByTestId("start-next-attempt")).toHaveText("Start attempt 3 of 3");
  // What cost points is attempt 1's, and says so.
  await expect(page.getByTestId("about-attempt")).toHaveText("About attempt 1");
  await look(page, "attempts");
});

test("8. when the average counts, the finished attempt stays in view while the new one is graded", async ({ page }) => {
  await quizCounts(c, "average");
  await signIn(page, c.student.email);
  await page.goto(`/tests/${c.periodQuizId}`);
  await expect(page.getByTestId("finished-attempt")).toHaveText("Attempt 117 / 20 points · 85%");
  const soFar = page.getByTestId("score-so-far");
  await expect(soFar.getByRole("heading")).toHaveText("Attempt 2 so far");
  await expect(soFar).toContainText("Ms. Rivera is grading the rest, and then the average of your attempts counts.");
  await expect(page.getByTestId("start-next-attempt")).toHaveText("Start attempt 3 of 3");
  await look(page, "average");
  await quizCounts(c, "highest");
});

test("9. finished: the news, the final score in its two parts, and it counts", async ({ page }) => {
  await gradePaper(c, c.attempts.kim, [null, 4]);
  await signIn(page, c.student.email);
  const news = page.getByTestId("new-result").filter({ hasText: "Unit 3 Test" });
  await expect(news).toContainText("Your final score is ready.");
  await expect(news).not.toContainText("45");
  await page.goto(`/tests/${c.periodTestId}`);
  await expect(page.getByTestId("test-score-title")).toHaveText("Your final score");
  await expect(page.getByTestId("test-score")).toHaveText("45 / 50 points · 90%");
  await expect(page.getByTestId("score-parts")).toHaveText("36 of 40 on the questions scored right away, and 9 of 10 on the 2 Ms. Rivera graded.");
  await expect(page.getByTestId("score-so-far")).toHaveCount(0);
  await look(page, "final");
  await page.goto(`/classes/${c.courseId}/grades`);
  await expect(row(page, "Unit 3 Test").getByTestId("grade-item-score")).toHaveText("90%");
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("10. every attempt graded: the score that counts is the same on the quiz page, in Grades and for the observer", async ({ page, browser }) => {
  await gradePaper(c, c.attempts.quiz, [2]);
  const observer = await (await browser.newContext()).newPage();
  await signIn(observer, c.parent.email);
  await signIn(page, c.student.email);
  // A third attempt is still offered: nothing calls it final.
  await quizCounts(c, "average");
  await page.goto(`/tests/${c.periodQuizId}`);
  await expect(page.getByTestId("start-next-attempt")).toHaveText("Start attempt 3 of 3");
  await expect(page.getByTestId("test-score-title")).toHaveText("Your score");
  await page.goto("/");
  await expect(page.getByTestId("new-result").filter({ hasText: "Unit 4 Quiz" })).toContainText("Ms. Rivera finished grading and left you a note. Your score is ready.");
  // No attempts left. Attempt 1 is 17 of 20, attempt 2 is 12 of 20.
  for (const [counts, points, percent] of [["average", "14.5", "72.5%"], ["latest", "12", "60%"], ["highest", "17", "85%"]] as const) {
    await quizCounts(c, counts, 2);
    await page.goto(`/tests/${c.periodQuizId}`);
    await expect(page.getByTestId("test-score-title")).toHaveText("Your final score");
    await expect(page.getByTestId("test-score")).toHaveText(`${points} / 20 points · ${percent}`);
    const made = page.getByTestId("averaged-attempts");
    if (counts === "average") {
      await expect(made).toContainText("The average of your 2 attempts:");
      await expect(made.getByRole("listitem")).toHaveText(["Attempt 2: 12 / 20 points · 60%", "Attempt 1: 17 / 20 points · 85%"]);
      // The two parts are one attempt's, not the average's.
      await expect(page.getByTestId("score-parts")).toHaveCount(0);
      await expect(page.getByTestId("about-attempt")).toHaveText("About attempt 2");
      await look(page, "averaged");
    } else await expect(made).toHaveCount(0);
    for (const [who, path] of [[page, `/classes/${c.courseId}/grades`], [observer, `/family/${c.student.id}/classes/${c.courseId}/grades`]] as const) {
      await who.goto(path);
      await expect(row(who, "Unit 4 Quiz").getByTestId("grade-item-score")).toHaveText(percent);
    }
    await page.goto("/");
    const news = page.getByTestId("new-result").filter({ hasText: "Unit 4 Quiz" });
    await expect(news).toContainText("Your final score is ready.");
    await expect(news).not.toContainText("%");
  }
  await observer.context().close();
});

test("11. handed in late: the big score is after the deduction whichever attempt counts, and matches Grades; what it was before is under it", async ({ page, browser }) => {
  await dueBefore(c);
  const observer = await (await browser.newContext()).newPage();
  await signIn(observer, c.parent.email);
  await signIn(page, c.student.email);
  // 17 of 20, then 12 of 20, each a day late.
  for (const [counts, points, percent, before] of [["average", "12.5", "62.5%", null], ["latest", "10", "50%", "12 / 20 points · 60%"], ["highest", "15", "75%", "17 / 20 points · 85%"]] as const) {
    await quizCounts(c, counts, 2);
    await page.goto(`/tests/${c.periodQuizId}`);
    const result = page.getByTestId("test-result");
    await expect(result.getByTestId("test-score")).toHaveText(`${points} / 20 points · ${percent}`);
    if (before) await expect(result.getByTestId("test-late")).toHaveText(`Handed in late: 10% off. Before that, it was ${before}.`);
    else {
      await expect(result.getByTestId("averaged-attempts").getByRole("listitem")).toHaveText([
        "Attempt 2: 10 / 20 points · 50% (60% before 10% off for being late)",
        "Attempt 1: 15 / 20 points · 75% (85% before 10% off for being late)",
      ]);
      await expect(result.getByTestId("test-late")).toHaveCount(0);
    }
    await expect(result).not.toContainText("points off");
    await look(page, `late-${counts}`);
    for (const [who, path] of [[page, `/classes/${c.courseId}/grades`], [observer, `/family/${c.student.id}/classes/${c.courseId}/grades`]] as const) {
      await who.goto(path);
      const item = row(who, "Unit 4 Quiz");
      await expect(item.getByTestId("grade-item-score")).toHaveText(percent);
      await expect(item).toContainText("Late: 10% off");
    }
  }
  await observer.context().close();
});

test("12. handed in late just now: the page after Submit says the same as the quiz's own page", async ({ page }) => {
  const n = await seedNumberClass(`late83-${page.context().browser()!.browserType().name()}`, { quiz: true });
  await dueBefore({ courseId: n.courseId, teacherEmail: n.teacherEmail, periodQuizId: n.periodQuizId! });
  await signIn(page, n.studentEmail);
  await page.goto(`/tests/${n.periodQuizId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  await main.getByTestId("test-question").filter({ hasText: "Which unit is molarity measured in?" }).locator("label", { hasText: "mol/L" }).getByRole("radio").check();
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 1 of 2 answered");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
  for (const again of [false, true]) {
    if (again) await page.goto(`/tests/${n.periodQuizId}`);
    await expect(main.getByTestId("test-score")).toHaveText("0.7 / 3 points · 23.3%");
    await expect(main.getByTestId("test-late")).toHaveText("Handed in late: 10% off. Before that, it was 1 / 3 points · 33.3%.");
  }
});
