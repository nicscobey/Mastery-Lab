import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { schoolDayAfter, tomorrowHeading } from "../lib/student-home";
import { acceptConfirm, closeTour, settled } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// The student's Home as "what's due next" (docs/due-days-design.md §5), in
// Avery's Algebra period. Each run makes its own quiz (tomorrow, on a
// proficient and a developing skill), a unit test 8 school days out, two
// practices past due, one due on the next school day, and a quiz with results
// on submit that the student has handed in (e2e/home-fixture.mjs).
const { alg } = seed;
const label = `Home ${Math.random().toString(36).slice(2, 7)}`;
const QUIZ = `${label} quiz`;
const UNIT_TEST = `${label} unit test`;
const PAST_A = `${label} past due A`;
const TOMORROW = `${label} due tomorrow`;
const RESULTS_QUIZ = `${label} results quiz`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("student") });

let ids = { quiz: "", unitTest: "", pastDueA: "", pastDueB: "", tomorrow: "", resultsQuiz: "" };
test.beforeAll(() => {
  ids = JSON.parse(
    execFileSync(
      "node",
      [path.join(__dirname, "home-fixture.mjs"), alg.id, alg.period.id, label, alg.skills.solving, alg.skills.notation, alg.skills.graphing, seed.studentId],
      { encoding: "utf8" },
    ),
  );
});

const row = (page: Page, title: string) =>
  page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: title, exact: true }) });

async function home(page: Page) {
  await page.goto("/");
  await closeTour(page);
  await expect(page.getByTestId("homework")).toBeVisible();
}

test("the header; quizzes and tests to come go with the homework, with Study N skills", async ({ page }) => {
  await home(page);
  const now = new Date();
  await expect(page.getByTestId("home-summary")).toContainText(
    now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
  );
  await expect(page.getByTestId("home-summary")).toContainText(/(\d+|nothing) due (tomorrow|Monday)/);

  await expect(page.locator("body")).not.toContainText(/master/i);

  // Home has the first few of each day; All my work has them all.
  await page.getByTestId("all-my-work").click();
  await expect(page.getByRole("heading", { level: 1, name: "My work" })).toBeVisible();
  const list = (id: string) => page.getByTestId(id).filter({ visible: true });
  await expect(list("coming-up").getByTestId("home-test").filter({ hasText: UNIT_TEST })).toHaveCount(1);
  const quiz = list("due-tomorrow").getByTestId("home-test").filter({ hasText: QUIZ });
  await expect(quiz).toContainText("Quiz");
  await expect(quiz).toContainText(alg.name);
  await expect(quiz).toContainText("20 min");
  await expect(quiz.getByTestId("home-test-skills")).toHaveText("proficient in 1 of 2 skills");

  await quiz.getByRole("link", { name: `Study 1 skill: ${QUIZ}` }).click();
  await expect(page).toHaveURL(`/classes/${alg.id}/skills?test=${ids.quiz}`);
  const study = page.getByTestId("test-study");
  await expect(page.getByRole("heading", { name: `Study for ${QUIZ}` })).toBeVisible();
  await expect(study.getByTestId("test-study-skill")).toHaveCount(2);
  await expect(study.getByTestId("test-study-skill").filter({ hasText: "Solving equations" })).toContainText("Proficient");
  const notation = study.getByTestId("test-study-skill").filter({ hasText: "Function notation" });
  await expect(notation).toContainText("Developing");
  await expect(notation.getByRole("link", { name: "Practice" })).toHaveAttribute("href", /^\/assignments\//);
});

test("past due and the next school day; Dismiss, Undo, and Put back in All my work", async ({ page }) => {
  await home(page);
  const now = new Date();
  const pastDue = page.getByTestId("past-due");
  await expect(row(page, PAST_A)).toContainText("Missing · was due");
  await expect(row(page, PAST_A).getByRole("link", { name: `Start: ${PAST_A}` })).toBeVisible();
  await expect(page.getByTestId("homework").getByRole("heading", { level: 3, name: tomorrowHeading(schoolDayAfter(now, 1), now) })).toBeVisible();
  await expect(page.getByTestId("due-tomorrow").getByRole("link", { name: TOMORROW, exact: true })).toBeVisible();

  // Undo brings it back at once.
  const toast = page.getByTestId("toast");
  await row(page, PAST_A).getByRole("button", { name: `Dismiss ${PAST_A}` }).click();
  await expect(toast).toContainText("Dismissed. Your teacher still sees it as missing.");
  await expect(pastDue.getByRole("link", { name: PAST_A, exact: true })).toHaveCount(0);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(pastDue.getByRole("link", { name: PAST_A, exact: true })).toBeVisible();

  await row(page, PAST_A).getByRole("button", { name: `Dismiss ${PAST_A}` }).click();
  await expect(pastDue.getByRole("link", { name: PAST_A, exact: true })).toHaveCount(0);
  // Saved: still off Home after a reload, and in All my work.
  await home(page);
  await expect(page.getByTestId("homework").getByRole("link", { name: PAST_A, exact: true })).toHaveCount(0);
  await page.goto("/my-work");
  const dismissed = page.getByTestId("hidden-past-due");
  await expect(dismissed.getByRole("link", { name: PAST_A, exact: true })).toBeVisible();
  await dismissed.getByRole("button", { name: `Put ${PAST_A} back` }).click();
  await expect(page.getByTestId("past-due").getByRole("link", { name: PAST_A, exact: true })).toBeVisible();
  await home(page);
  await expect(page.getByTestId("past-due").getByRole("link", { name: PAST_A, exact: true })).toBeVisible();
});

test("Add to my calendar: a private link that works signed out; Make a new link and Turn off stop the old one", async ({
  page,
  browser,
}) => {
  await home(page);
  await page.getByTestId("add-to-calendar").click();
  const dialog = page.getByTestId("calendar-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Make my calendar link|Make a new link/ }).click();
  const input = dialog.getByTestId("calendar-link");
  await expect(input).toHaveValue(/\/cal\/[A-Za-z0-9_-]{43}\.ics$/);
  const first = await input.inputValue();
  await expect(dialog.getByRole("link", { name: "Add to Apple Calendar" })).toHaveAttribute("href", /^webcal:\/\//);
  await expect(dialog.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute(
    "href",
    /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal/,
  );

  // A calendar app fetches it without signing in.
  const signedOut = await browser.newContext();
  const fetchFeed = (url: string) => signedOut.request.get(url);
  const res = await fetchFeed(first);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/calendar");
  expect(res.headers()["cache-control"]).toBe("private, max-age=900");
  const ics = await res.text();
  expect(ics).toContain(`SUMMARY:Quiz: ${QUIZ} (${alg.name})`);
  expect(ics).toContain(`UID:test-${ids.quiz}@stemwise`);
  expect(ics).toContain(`SUMMARY:Due: ${TOMORROW} (${alg.name})`);
  expect(ics).not.toMatch(/proficien|score|%/i);

  await dialog.getByRole("button", { name: "Make a new link" }).click();
  await expect(input).not.toHaveValue(first);
  const second = await input.inputValue();
  expect((await fetchFeed(first)).status()).toBe(404);
  expect((await fetchFeed(second)).status()).toBe(200);

  await dialog.getByRole("button", { name: "Turn off calendar link" }).click();
  await acceptConfirm(page, "Turn off your calendar link? Calendars using it stop getting your due dates.");
  await expect(dialog.getByRole("button", { name: "Make my calendar link" })).toBeVisible();
  expect((await fetchFeed(second)).status()).toBe(404);
  await signedOut.close();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("add-to-calendar")).toBeFocused();
});

test("a new score is on Home without the score, until it's dismissed", async ({ page }) => {
  await home(page);
  const panel = page.getByTestId("new-results");
  const item = panel.getByTestId("new-result").filter({ hasText: RESULTS_QUIZ });
  await expect(item).toContainText("Your score is ready");
  await expect(panel).not.toContainText("%");
  // A handed-in quiz isn't work to do.
  await expect(page.getByTestId("home-test").filter({ hasText: RESULTS_QUIZ })).toHaveCount(0);
  await item.getByRole("link", { name: RESULTS_QUIZ, exact: true }).click();
  await expect(page).toHaveURL(`/tests/${ids.resultsQuiz}`);
  await expect(page.getByRole("heading", { name: RESULTS_QUIZ })).toBeVisible();

  await home(page);
  await item.getByRole("button", { name: `Dismiss ${RESULTS_QUIZ}` }).click();
  await expect(item).toHaveCount(0);
  await home(page);
  await expect(item).toHaveCount(0);
});

test("class colors: each of the student's classes has its own", async ({ page }) => {
  await home(page);
  const colors = await page.getByTestId("class-color").evaluateAll((els) => els.map((e) => e.getAttribute("data-color")));
  expect(colors.length).toBeGreaterThan(1);
  expect(new Set(colors).size).toBe(Math.min(colors.length, 8));
});

test("phone width: nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await home(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await settled(page);
  await page.screenshot({ path: path.join(screenshotDir, "36-student-home-phone.png"), fullPage: true });
});

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });
  test("Edit class: the class color students see", async ({ page }) => {
    await page.goto("/classes");
    const cardFor = page.getByTestId("course-card").filter({ hasText: seed.chem.name });
    const edit = async () => {
      await cardFor.locator("summary").click();
      await cardFor.getByRole("menuitem", { name: "Edit class" }).click();
    };
    await edit();
    const form = page.locator("form").filter({ has: page.getByRole("group", { name: "Class color" }) });
    await form.getByText("Purple", { exact: true }).click();
    await form.getByRole("button", { name: "Save class" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
    await page.reload();
    await edit();
    await expect(page.getByRole("radio", { name: "Purple" })).toBeChecked();
  });
});
