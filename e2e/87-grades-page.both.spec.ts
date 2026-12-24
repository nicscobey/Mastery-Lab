import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seed } from "./seed-data";

// The Grades page (docs/grades-page-design.md), on its own class
// (e2e/grades-page-fixture.mjs): what to do next, "What if?", how the class
// did, and the same page for observers of one student and of two.
test.describe.configure({ mode: "serial" });

type Made = { teacher: string; kim: string; jo: string; lee: string; kimId: string; samId: string; courseId: string; periodId: string; unit3: string };
let made: Made;
test.beforeAll(() => {
  test.setTimeout(90_000);
  made = JSON.parse(execFileSync("node", ["e2e/grades-page-fixture.mjs", seed.password], { encoding: "utf8" }));
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}
const item = (page: Page, title: string) => page.getByTestId("grade-item").filter({ hasText: title });
const open = (page: Page, title: string) => item(page, title).getByRole("button", { name: new RegExp(title) }).click();
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a student: what to do next, a goal, pretend scores that aren't kept", async ({ page }) => {
  await signIn(page, made.kim);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  const real = await page.getByTestId("class-grade-number").innerText();
  await expect(page.getByTestId("week-change")).toContainText("since last week");
  const steps = page.getByTestId("next-step");
  await expect(steps.nth(0)).toContainText("Hand in Molar mass problem set");
  await expect(steps.nth(0)).toContainText("At 90%, the most it can earn now");
  await expect(steps.nth(0).getByRole("link", { name: /Hand in/ })).toHaveAttribute("href", /^\/hand-ins\//);
  await expect(steps.nth(1)).toContainText("Finish Mole conversions practice");

  // The four groups, and a category picks its own.
  await expect(page.getByTestId("all-scores").getByRole("heading", { level: 3 })).toHaveText(["Missing (1)", "Scored (4)", "Still to come (2)"]);
  await page.getByTestId("grade-category").filter({ hasText: "Homework" }).getByRole("button").click();
  await expect(page.getByTestId("grade-item")).toHaveCount(3);
  await page.getByLabel("Show category").selectOption({ label: "All categories" });
  await expect(page.getByTestId("grade-item")).toHaveCount(7);

  // On paper: whose grades they are, and no buttons.
  await expect(page.getByTestId("printed-for")).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("printed-for")).toContainText("Kim Park · Grades on");
  await expect(page.getByTestId("print-page")).toBeHidden();
  await page.emulateMedia({ media: null });

  // A goal, put in the list: the pretend grade reaches it.
  await page.getByLabel("I want to finish with").selectOption({ label: "B (83%)" });
  await expect(page.getByTestId("what-it-takes")).toContainText(/You would need about \d+% on everything still to come/);
  await page.getByRole("button", { name: "Put these in the list" }).click();
  await expect(page.getByTestId("pretend-grade")).toHaveText(/ B$/);
  await expect(page.getByTestId("pretend-strip")).toContainText(`Your real grade is ${real}`);
  const reached = await page.getByTestId("pretend-grade").innerText();
  // Your own number; more than it's worth becomes what it's worth.
  const box = page.getByLabel("Pretend score for Unit 4 test, out of 100");
  await box.fill("250");
  await expect(box).toHaveValue("100");
  await expect(page.getByTestId("pretend-grade")).not.toHaveText(reached);
  await expect(page.getByTestId("class-grade-number")).toHaveText(real);
  await page.getByRole("button", { name: "Clear scores" }).click();
  await expect(box).toHaveValue("");
  await expect(page.getByTestId("pretend-strip")).toContainText("Type a pretend score beside any work below.");
  await box.fill("50");
  await page.reload();
  await settled(page);
  await expect(page.getByTestId("pretend-strip")).toHaveCount(0);
  await expect(page.getByTestId("class-grade-number")).toHaveText(real);
  await expect(page.locator("main")).not.toContainText(/master/i);
});

test("a student: how the class did, the box plot, and hiding it", async ({ page }) => {
  await signIn(page, made.kim);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await open(page, "Unit 3 test");
  await expect(page.getByTestId("comparison-text")).toHaveText("You got 91%. Half the class scored between 68.8% and 90.3%.");
  await page.getByRole("button", { name: "See the box plot" }).click();
  await expect(page.getByTestId("box-plot-numbers")).toContainText("Middle77.5%");
  await expect(page.getByTestId("score-comparison").getByRole("img")).toHaveAccessibleName(/Lowest 55%.*You: 91%/);
  // Too few scores: it says so, and nothing else.
  await open(page, "Short quiz");
  await expect(page.getByTestId("score-comparison")).toHaveText("Not enough scores yet to show how the class did. It takes at least 10.");
  await open(page, "Unit 3 test");
  await page.getByRole("button", { name: "Hide class comparisons" }).click();
  await expect(page.getByTestId("score-comparison")).toContainText("Class comparisons are hidden on all your scores.");
  await expect(async () => {
    await page.reload();
    await settled(page);
    await open(page, "Unit 3 test");
    await expect(page.getByTestId("score-comparison")).toContainText("hidden", { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await page.getByRole("button", { name: "Show them" }).click();
  await expect(page.getByTestId("comparison-text")).toBeVisible();
});

test("an observer of two students: both on one page, change student, and the same grades in their words", async ({ page }) => {
  await signIn(page, made.jo);
  await page.goto("/");
  const home = page.getByTestId("parent-home").filter({ visible: true });
  await expect(home.getByRole("heading", { name: "Your students" })).toBeVisible();
  await expect(home.getByTestId("family-student")).toHaveCount(2);
  const kim = home.getByTestId("family-student").filter({ hasText: "Kim Park" });
  await expect(kim).toContainText("1 missing");
  const grade = (await kim.getByTestId("observed-grade").innerText()).split(" ")[0];
  await kim.getByTestId("family-classes").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/family/${made.kimId}/classes/${made.courseId}/grades$`));
  await settled(page);
  await expect(page.getByTestId("class-grade-number")).toHaveText(grade);
  await expect(page.getByRole("heading", { name: "What would help most" })).toBeVisible();
  await expect(page.getByLabel("For Kim to finish with")).toBeVisible();
  // Nothing of the student's to open, and no "your" or "New".
  await expect(page.getByTestId("next-step").getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("all-scores")).not.toContainText(/\byour\b|New$/);
  await open(page, "Unit 3 test");
  await expect(page.getByTestId("comparison-text")).toContainText("Kim got 91%.");
  await expect(page.getByTestId("all-scores").getByRole("link")).toHaveCount(0);

  // The page just left can still be there, hidden.
  const change = page.getByTestId("student-switch").filter({ visible: true });
  await change.locator("summary").click();
  await change.getByRole("link", { name: "Sam Park" }).click();
  await expect(page).toHaveURL(new RegExp(`/family/${made.samId}$`));
  await expect(page.getByTestId("family-student-page").getByRole("heading", { name: "Sam Park" })).toBeVisible();
  await change.locator("summary").click();
  await change.getByRole("link", { name: "All students" }).click();
  await expect(home).toBeVisible();
});

test("an observer of one student: straight to them, and never another student", async ({ page }) => {
  await signIn(page, made.lee);
  await page.goto("/");
  await expect(page).toHaveURL(new RegExp(`/family/${made.kimId}$`));
  await expect(page.getByTestId("family-student-page")).toBeVisible();
  await expect(page.getByTestId("student-switch")).toHaveCount(0);
  await page.goto(`/family/${made.kimId}/classes/${made.courseId}/grades`);
  await expect(page.getByTestId("family-grades-page")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await page.goto(`/family/${made.samId}/classes/${made.courseId}/grades`);
  await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
  await expect(page.getByTestId("class-grade-number")).toHaveCount(0);
});

test("the teacher turns the class comparison off, and students stop seeing it", async ({ page }) => {
  await signIn(page, made.teacher);
  await page.goto(`/classes/${made.courseId}/settings`);
  await settled(page);
  const setting = page.getByTestId("comparison-setting");
  const flip = setting.getByRole("switch", { name: "Show how the class did on each score" });
  await expect(flip).toBeChecked();
  await flip.click();
  await expect(setting).toContainText("Saved");
  await page.context().clearCookies();
  await signIn(page, made.kim);
  await page.goto(`/classes/${made.courseId}/grades`);
  await settled(page);
  await open(page, "Unit 3 test");
  await expect(item(page, "Unit 3 test")).toContainText("points graded so far in Tests");
  await expect(page.getByTestId("score-comparison")).toHaveCount(0);
});
