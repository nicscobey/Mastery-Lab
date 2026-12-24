import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { chooseKind, closeTour, writeNew } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { closeNumberQuiz, seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";
import { png } from "./test-files";

// Matching, put in order, sort into groups and click the picture
// (docs/review/question-types.md, part 7): the teacher writes one of each, a
// student answers them in a quiz (one partly right) and in practice, on a
// computer and a phone, and the teacher sees the paper and a printed copy.
// Chromium (quizzes and practice run full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
let periodDraftId = "";
let practiceId = "";
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("w82p", { quiz: true });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const map = { name: "table.png", mimeType: "image/png", buffer: png(800, 400, [214, 226, 240]) };

/** From one place on a picture to another, in percent. */
async function drag(page: Page, on: Locator, [x1, y1]: number[], [x2, y2]: number[]) {
  await on.scrollIntoViewIfNeeded();
  const b = (await on.boundingBox())!;
  await page.mouse.move(b.x + (b.width * x1) / 100, b.y + (b.height * y1) / 100);
  await page.mouse.down();
  await page.mouse.move(b.x + (b.width * x2) / 100, b.y + (b.height * y2) / 100, { steps: 4 });
  await page.mouse.up();
}
async function clickAt(on: Locator, [x, y]: number[]) {
  await on.scrollIntoViewIfNeeded();
  const b = (await on.boundingBox())!;
  await on.click({ position: { x: (b.width * x) / 100, y: (b.height * y) / 100 } });
}

const write = {
  async match(f: Locator) {
    for (const [i, [a, b]] of [["Na", "Sodium"], ["K", "Potassium"], ["Fe", "Iron"]].entries()) {
      await f.getByLabel(`Item ${i + 1}`, { exact: true }).fill(a);
      await f.getByLabel(`Match for item ${i + 1}`).fill(b);
    }
    await f.getByRole("button", { name: "Add a wrong answer" }).click();
    await f.getByLabel("Extra wrong answer 1", { exact: true }).fill("Tin");
  },
  async order(f: Locator) {
    for (const [i, x] of ["Solid", "Liquid", "Gas"].entries()) await f.getByLabel(`Step ${i + 1}`, { exact: true }).fill(x);
    await f.getByLabel("Label at the top").fill("Coldest");
  },
  async sort(f: Locator) {
    for (const [n, [name, ...items]] of [["Metals", "Copper", "Zinc"], ["Nonmetals", "Neon", "Sulfur"]].entries()) {
      await f.getByLabel(`Name of group ${n + 1}`).fill(name);
      for (const [i, x] of items.entries()) await f.getByLabel(`Item ${i + 1} in group ${n + 1}`).fill(x);
    }
  },
  async click(f: Locator, page: Page) {
    await f.getByTestId("click-picture-input").setInputFiles(map);
    const picture = f.getByTestId("click-picture");
    await expect(picture.locator("img")).toBeVisible();
    await expect(f.getByText("Uploading…")).toHaveCount(0);
    await drag(page, picture, [60, 20], [80, 60]);
    await f.getByLabel("Label for area 1").fill("Halogens");
  },
};
const PROMPTS = { match: "Match each symbol to its name.", order: "Put the states in order.", sort: "Sort these elements.", click: "Click the halogens." };
type Kind = keyof typeof PROMPTS;
const KINDS = Object.keys(PROMPTS) as Kind[];

test("1. the teacher writes one of each for a quiz", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}?tab=questions`);
  await closeTour(page);
  const form = page.getByTestId("write-question");
  for (const kind of KINDS) {
    await writeNew(page, kind);
    await form.getByLabel("Question", { exact: true }).fill(PROMPTS[kind]);
    const add = form.getByRole("button", { name: /^Add to (quiz|test)$/ });
    if (kind === "match") {
      await add.click();
      await expect(form.getByRole("alert")).toHaveText("Add at least 2 pairs.");
    }
    await write[kind](form.getByTestId(`${kind}-fields`), page);
    await form.getByLabel("Points", { exact: true }).fill("3");
    await form.getByTestId(`${kind}-fields`).screenshot({ path: `test-results/write-${kind}.png` });
    // As a student: what's written so far, to try, with no key.
    await form.getByRole("button", { name: "See as a student" }).click();
    const draft = page.getByTestId("draft-as-student");
    await expect(draft).toContainText(PROMPTS[kind]);
    await expect(draft).not.toContainText("Halogens");
    await answer(kind, draft.getByTestId("test-question"), true);
    if (kind === "match") await page.screenshot({ path: "test-results/draft-as-student.png" });
    await draft.getByRole("button", { name: "Close" }).click();
    await add.click();
    await expect(page.getByTestId("test-item").filter({ hasText: PROMPTS[kind] })).toBeVisible();
  }

  // What was set is there again; a second area asks how many are needed.
  await page.getByTestId("test-item").filter({ hasText: PROMPTS.click }).getByRole("link", { name: /^Edit/ }).click();
  const fields = page.getByTestId("click-fields").filter({ visible: true });
  await expect(fields.getByLabel("Label for area 1")).toHaveValue("Halogens");
  await expect(fields.getByText("Every area, one pin each")).toHaveCount(0);
  await fields.getByRole("button", { name: "Outline" }).click();
  const picture = fields.getByTestId("click-picture");
  for (const p of [[10, 60], [30, 60], [20, 90]]) await clickAt(picture, p);
  await fields.getByRole("button", { name: "Finish outline" }).click();
  await expect(fields.getByTestId("right-area")).toHaveCount(2);
  await expect(fields.getByText("Every area, one pin each")).toBeVisible();
  await fields.getByRole("button", { name: "Remove area 2" }).click();
  await expect(fields.getByTestId("right-area")).toHaveCount(1);
});

test("2. the same kinds on a skill's page, where the row shows the answers", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.teacherEmail);
  for (const kind of KINDS) {
    await page.goto(`/classes/${c.courseId}/skills/${c.otherSkillId}/questions/new`);
    if (kind === "match") await closeTour(page);
    await page.getByLabel("Question", { exact: true }).fill(PROMPTS[kind]);
    await chooseKind(page, kind);
    await write[kind](page.getByTestId(`${kind}-fields`), page);
    if (kind === "sort") await page.getByTestId("partial-points-switch").uncheck();
    await page.getByLabel("Explanation (optional)", { exact: true }).fill("That's how it goes.");
    await page.getByRole("button", { name: "Save and activate" }).click();
    await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
    const row = page.locator("li", { hasText: PROMPTS[kind] }).filter({ visible: true }).first();
    await row.locator("summary").first().click();
    await expect(row.getByTestId("placed-key")).toContainText({ match: "K = Potassium", order: "Liquid", sort: "Metals: Copper, Zinc", click: "Halogens" }[kind]);
    await expect(row.getByTestId("no-partial-points")).toHaveCount(kind === "sort" ? 1 : 0);
  }
  await page.screenshot({ path: "test-results/placed-row.png" });

  // For the next tests: the quiz is assigned, and a practice of these questions and two copies of each.
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAssignment, createPublishedReview } = (await import("../supabase/tests/lib/fixtures.mjs")) as unknown as Record<"createAssignment" | "createPublishedReview", (...args: unknown[]) => Promise<string>>;
  const s = await Session.open(`e2e-placed-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ teacher }] = await s.owner("select teacher_id as teacher from public.learning_objectives where id = $1", [c.otherSkillId]);
    await s.as(teacher, "select public.publish_test($1)", [c.draftQuizId]);
    [{ id: periodDraftId }] = await s.as(teacher, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [c.draftQuizId, c.periodId]);
    for (const { id } of await s.owner("select id from public.questions where objective_id = $1 and status = 'active'", [c.otherSkillId]))
      for (let i = 0; i < 2; i += 1) {
        const [{ copy }] = await s.as(teacher, "select public.duplicate_question($1) as copy", [id]);
        await s.as(teacher, "select public.activate_question($1)", [copy]);
      }
    const reviewId = await createPublishedReview(s, teacher, [c.otherSkillId], "Elements practice", c.courseId);
    practiceId = await createAssignment(s, teacher, { reviewId, classId: c.periodId! });
  } finally {
    await s.close();
  }
});

/** Answers one question; `right` false makes a mistake. */
async function answer(kind: Kind, q: Locator, right: boolean) {
  const box = q.getByTestId(`placed-${kind}`);
  if (kind === "match") {
    // The next empty box is picked for them.
    for (const x of right ? ["Sodium", "Potassium", "Iron"] : ["Sodium", "Iron", "Potassium"]) await box.getByTestId("match-answers").getByRole("button", { name: x }).click();
  } else if (kind === "order") {
    const want = right ? ["Solid", "Liquid", "Gas"] : ["Solid", "Gas", "Liquid"];
    for (const [i, x] of want.entries()) {
      for (let tries = 0; tries < 3; tries += 1) {
        const at = ((await box.getByTestId("order-step").allTextContents()) as string[]).findIndex((t) => t.includes(x));
        if (at === i) break;
        await box.getByRole("button", { name: `Move ${x} up` }).click();
      }
    }
    // It may have started that way: moved there and back, it's an answer.
    if (!right) {
      await box.getByRole("button", { name: "Move Solid down" }).click();
      await box.getByRole("button", { name: "Move Solid up" }).click();
    }
    await expect(box.getByTestId("order-step")).toContainText(want);
  } else if (kind === "sort") {
    for (const [x, group] of [["Copper", "Metals"], ["Zinc", "Metals"], ["Neon", "Nonmetals"], ["Sulfur", right ? "Nonmetals" : "Metals"]]) {
      await box.getByTestId("sort-item").filter({ hasText: x }).click();
      await box.getByRole("button", { name: `Put ${x} in ${group}` }).click();
    }
  } else {
    await clickAt(box.getByTestId("picture-target"), right ? [70, 40] : [30, 70]);
    await expect(box.getByTestId("picture-pin")).toHaveCount(1);
  }
}

test("3. a student answers them in the quiz, with part of the points", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.studentEmail);
  await page.goto(`/tests/${periodDraftId}`);
  const main = page.getByRole("main");
  await main.getByTestId("start-test").click();
  const question = (kind: Kind) => main.getByTestId("test-question").filter({ hasText: PROMPTS[kind] });
  // The key isn't on the page.
  await expect(question("click")).not.toContainText("Halogens");
  await answer("match", question("match"), false);
  await answer("order", question("order"), true);
  await answer("sort", question("sort"), false);
  await answer("click", question("click"), false);
  await expect(main.getByTestId("save-status")).toHaveText("Saved · 4 of 4 answered");
  await page.screenshot({ path: "test-results/placed-quiz.png", fullPage: true });

  // Closer, then the pin is still where it was.
  await question("click").getByRole("button", { name: "Zoom in" }).click();
  await page.reload();
  await main.getByTestId("enter-fullscreen").click();
  await expect(question("match").getByRole("button", { name: "K: Iron" })).toBeVisible();
  await expect(question("order").getByTestId("order-step")).toContainText(["Solid", "Liquid", "Gas"]);
  await expect(question("sort").getByTestId("sort-group").filter({ hasText: "Nonmetals" })).toContainText("Neon");
  await expect(question("click").getByTestId("picture-pin")).toHaveCount(1);

  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  // Matching 1 of 3, order 3, sort 3 of 4 (2.25), the picture 0.
  await expect(main.getByTestId("test-score")).toContainText("6.25 / 12 points");
  // The answers show once the quiz has closed.
  await closeNumberQuiz(periodDraftId);
  await page.goto(`/tests/${periodDraftId}`);
  const list = main.getByTestId("test-answers").locator("> li");
  const of = (kind: Kind) => list.filter({ hasText: PROMPTS[kind] });
  await expect(of("match")).toContainText("Partly right: 1 of 3 points");
  await expect(of("match")).toContainText("1 of 3 is matched right.");
  // The one that cost no points is behind "Show all" (docs/after-score-design.md).
  await expect(of("order")).toHaveCount(0);
  await main.getByTestId("show-all-answers").click();
  await expect(of("order")).toContainText("Right");
  await expect(of("sort")).toContainText("Partly right: 2.25 of 3 points");
  await expect(of("click")).toContainText("Your click");
  await expect(of("click").getByTestId("area-label")).toHaveText("Halogens");
  await page.screenshot({ path: "test-results/placed-result.png", fullPage: true });
  await expect(page.locator("body")).not.toContainText(/master/i);
});

test("4. practice checks them, once everything is placed", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${practiceId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();
  const card = page.getByTestId("question-card");
  const check = page.getByTestId("check-answer");
  const seen = new Set<Kind>();
  for (let n = 0; n < 12 && seen.size < 4; n += 1) {
    await expect(check).toBeVisible();
    const text = await card.getByTestId("prompt").innerText();
    const kind = KINDS.find((k) => text.includes(PROMPTS[k]))!;
    await expect(check).toBeDisabled();
    const right = seen.size % 2 === 0;
    await answer(kind, card, right);
    await expect(check).toBeEnabled();
    await check.click();
    const result = page.getByTestId("answer-result");
    if (right) await expect(result).toHaveText("Correct!");
    else await expect(result).toHaveText({ match: "Not quite. 1 of 3 is matched right.", order: "Not quite. 1 of 3 is in the right place.", sort: "Not quite. 3 of 4 are in the right group.", click: "Not quite. The right area is shaded." }[kind]);
    await expect(card).toContainText("That's how it goes.");
    await expect(card.getByTestId(`placed-${kind}`)).toHaveAttribute("data-marked", right ? "right" : "wrong");
    if (!seen.has(kind)) await page.screenshot({ path: `test-results/practice-${kind}.png`, fullPage: true });
    seen.add(kind);
    await page.getByRole("button", { name: "Next card" }).click();
  }
  expect(seen.size).toBe(4);
});

test("5. the teacher sees the paper, tries the practice and prints the quiz", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}/periods/${c.periodId}`);
  await closeTour(page);
  await page.getByTestId("test-result-row").filter({ visible: true }).getByRole("link", { name: "View paper" }).click();
  const paper = page.getByTestId("paper-answers");
  await expect(paper).toContainText("Partly right: 2.25 of 3 points");
  await expect(paper.getByTestId("placed-click")).toContainText("Their click");
  await expect(paper.getByTestId("placed-order")).toHaveAttribute("data-marked", "right");
  await page.screenshot({ path: "test-results/placed-paper.png", fullPage: true });

  // Preview as student: it scores itself the same way.
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}/preview`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Start/ }).filter({ visible: true }).first().click();
  const question = (kind: Kind) => main.getByTestId("test-question").filter({ hasText: PROMPTS[kind] });
  await answer("match", question("match"), false);
  await answer("click", question("click"), true);
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("preview-score")).toContainText("Preview score: 4 / 12.");

  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}`);
  await page.getByTestId("more-menu").locator("summary").click();
  await page.getByTestId("print-button").click();
  const dialog = page.getByTestId("print-dialog");
  await dialog.getByTestId("print-make").click();
  await expect(dialog.getByTestId("print-made")).toBeVisible();
  const [copies, keys] = [await dialog.getByTestId("print-open-copies").getAttribute("href"), await dialog.getByTestId("print-open-keys").getAttribute("href")];
  await page.goto(copies!);
  for (const kind of KINDS) await expect(page.getByTestId(`print-${kind}`).first()).toBeVisible();
  await page.screenshot({ path: "test-results/placed-print.png", fullPage: true });
  await page.goto(keys!);
  await expect(page.getByTestId("print-key").filter({ visible: true })).toContainText("K = Potassium");
  await expect(page.getByTestId("print-key")).toContainText("Halogens");
  await page.screenshot({ path: "test-results/placed-print-key.png", fullPage: true });
});

test("6. on a phone, nothing is wider than the page", async ({ browser }) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ ...devices["Pixel 7"], storageState: { cookies: [], origins: [] } });
  const page = await phone.newPage();
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}/preview`);
  await closeTour(page);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Start/ }).filter({ visible: true }).first().click();
  for (const kind of KINDS) {
    const q = main.getByTestId("test-question").filter({ hasText: PROMPTS[kind] });
    await answer(kind, q, true);
    await q.screenshot({ path: `test-results/phone-${kind}.png` });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("preview-score")).toContainText("Preview score: 12 / 12.");
  await phone.close();
});
