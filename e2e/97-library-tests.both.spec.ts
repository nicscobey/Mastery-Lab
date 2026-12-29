import { expect, test, type Browser, type Page, type Route } from "@playwright/test";
import { unit } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedMaterialsClass, type MaterialsClass } from "./materials-seed";
import { seed } from "./seed-data";
import { withTriggersOff } from "./triggers-off.mjs";

// Test drafts from the library (docs/library-design.md §8; docs/review/library.md):
// found by "test", added as a draft or into one the teacher has started, then
// read, swapped and said yes to before it can be assigned. Made-up questions.
test.describe.configure({ mode: "serial", timeout: 150_000 });

const TEST = "Test: Balancing equations";
let c: MaterialsClass;
let page: Page;
test.beforeAll(async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  c = await seedMaterialsClass(`m97t-${browserName}`);
  page = await as(browser, c.teacherEmail);
});

async function as(browser: Browser, email: string) {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto("/login");
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(seed.password);
  await p.locator('form button[type="submit"]').click();
  await expect(p).not.toHaveURL(/\/login/);
  return p;
}
// The app keeps the page before this one, hidden.
const see = (testId: string, p: Page = page) => p.getByTestId(testId).filter({ visible: true });
const button = (name: string | RegExp, p: Page = page) => p.getByRole("button", { name, exact: true }).filter({ visible: true });
const shot = (name: string, whole = true) => page.screenshot({ path: `test-results/${name}.png`, fullPage: whole });
const skill = (name: string, p: Page = page) => see("picked-skill", p).filter({ has: p.getByRole("heading", { name, exact: true }) });
const questions = (p: Page = page) => see("picked-question", p);
const words = async (p: Page = page) => (await questions(p).allTextContents()).map((t) => /held back \d+/.exec(t)?.[0] ?? "own words");
const noSideways = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const plainWords = async () => expect(page.locator("main").filter({ visible: true })).not.toContainText(/master|assignment/i);
/** Loses the next save: before it gets there, or only its answer. */
async function loseNext(p: Page, how: "never arrived" | "answer lost") {
  let left = 1;
  const lose = async (route: Route) => {
    const r = route.request();
    if (left === 0 || r.method() !== "POST" || !r.headers()["next-action"]) return route.fallback();
    left = 0;
    if (how === "answer lost") await route.fetch();
    return route.abort();
  };
  await p.route("**/*", lose);
  return () => p.unroute("**/*", lose);
}
let href = "";

test("1. found by “test”; its page says what it asks, never the questions it holds back", async () => {
  await page.goto("/library?q=balancing+equations");
  await expect(see("library-item").filter({ hasText: TEST })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search the library" }).filter({ visible: true }).fill("balancing test");
  await expect(page.getByText("We read that as: Tests, about “balancing”.")).toBeVisible();
  await expect(see("library-count")).toHaveText("1 result");
  const row = see("library-item");
  await expect(row).toContainText("Test draft · 10 questions");
  await shot("library-test-search");
  await row.getByRole("link", { name: `See what it asks: ${TEST}` }).click();
  const asks = see("test-inside");
  await expect(asks.getByRole("listitem")).toHaveCount(5);
  await expect(asks).toContainText("Like this one from practice: Like count atoms?");
  await expect(asks).toContainText("2 questions, picked from 8");
  await expect(page.locator("main").filter({ visible: true })).not.toContainText("held back");
  await plainWords();
  await noSideways();
  await shot("library-test-item");
});

test("2. added as a draft: hidden, its unit says there are questions to check, and it can't be assigned", async () => {
  await see("library-add").click();
  const row = see("library-add-class").filter({ hasText: c.courseName });
  if (!(await row.getByRole("checkbox").isChecked())) await row.getByRole("checkbox").check();
  await see("library-add-go").click();
  await expect(see("toast")).toContainText(`Added “${TEST}” to Unit 5: Chemical Reactions in ${c.courseName}. Students can’t see it yet.`);
  // Opened in another tab, then taken back: it leaves Recent there too.
  const inRecent = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("stemwise-recent:")).flatMap((k) => (JSON.parse(localStorage.getItem(k)!) as { href: string }[]).map((r) => r.href)));
  const made = (await see("toast").getByRole("link", { name: "See it" }).getAttribute("href"))!;
  const other = await page.context().newPage();
  await other.goto(made);
  await expect.poll(inRecent).toContain(made);
  await see("toast").getByRole("button", { name: "Undo" }).click();
  await expect(see("toast")).toContainText("Undone.");
  expect(await inRecent()).not.toContain(made);
  await other.close();
  await see("library-add").click();
  if (!(await row.getByRole("checkbox").isChecked())) await row.getByRole("checkbox").check();
  await see("library-add-go").click();
  await expect(see("library-in-classes")).toContainText(`${c.courseName}, Unit 5: Chemical Reactions`);

  await page.goto(`/classes/${c.courseId}/units`);
  const five = unit(page, "Unit 5: Chemical Reactions");
  const last = five.getByTestId("unit-row").last();
  await expect(async () => {
    if ((await five.getByTestId("unit-row").count()) === 0) await five.locator('button[aria-expanded="false"]').first().click({ timeout: 1_000 });
    await expect(last).toContainText("Balancing equations test", { timeout: 1_000 });
  }).toPass();
  await expect(last).toContainText("Hidden from students · 30 min · 10 questions to check");
  await shot("library-test-unit");
  await last.getByRole("link", { name: "Balancing equations test" }).click();
  await expect(see("tab-questions-status")).toHaveText("10 to check");
  await expect(see("header-assign")).toBeDisabled();
  await expect(questions()).toHaveCount(10);
  await expect(see("picked-bar-top")).toContainText(`We picked these 10 for ${c.courseName}.`);
  await plainWords();
  await noSideways();
  await shot("library-test-draft");
  href = page.url().split("?")[0];
  await see("tab-periods").click();
  await expect(see("blockers")).toContainText("Read the questions we picked first.");
  await see("blockers").getByRole("button", { name: "Go to Questions" }).click();
  await expect(questions()).toHaveCount(10);
});

test("3. swap, one fewer and one more, each with a way back", async () => {
  const start = await words();
  const atoms = skill("Count atoms");
  await button("Swap question 1").click();
  await expect(see("toast")).toContainText("Swapped for another question.");
  await expect(button("Swap question 1")).toBeFocused();
  await expect(async () => expect(start.slice(0, 2)).not.toContain((await words())[0])).toPass();
  const swapped = await words();
  expect(swapped.slice(1)).toEqual(start.slice(1));
  await see("toast").getByRole("button", { name: "Undo" }).click();
  await expect(see("toast")).toContainText("Undone.");
  await expect(async () => expect(await words()).toEqual(start)).toPass();

  await atoms.getByRole("button", { name: "One fewer: Count atoms" }).click();
  await expect(atoms.getByTestId("picked-count")).toHaveText("1");
  await expect(see("tab-questions-status")).toHaveText("9 to check");
  await atoms.getByRole("button", { name: "One more: Count atoms" }).click();
  await expect(atoms.getByTestId("picked-count")).toHaveText("2");
  await expect(see("tab-questions-status")).toHaveText("10 to check");

  // All six of a skill: nothing left to swap for, or add.
  const never = skill("Change coefficients, never subscripts");
  for (let n = 2; n <= 6; n += 1) {
    await never.getByRole("button", { name: /^One more/ }).click();
    await expect(never.getByTestId("picked-count")).toHaveText(String(n));
  }
  await expect(never.getByRole("button", { name: /^One more/ })).toBeDisabled();
  await expect(never.getByRole("button", { name: /^Swap/ }).first()).toBeDisabled();
  for (let n = 5; n >= 1; n -= 1) {
    await never.getByRole("button", { name: /^One fewer/ }).click();
    await expect(never.getByTestId("picked-count")).toHaveText(String(n));
  }
  await expect(see("tab-questions-status")).toHaveText("10 to check");
});

test("4. a save that's lost, two windows, and a question reworded", async () => {
  const atoms = skill("Count atoms");
  const before = await words();
  let after = await loseNext(page, "never arrived");
  await button("Swap question 1").click();
  await expect(see("picked-questions").getByRole("alert").first()).toContainText("Couldn’t reach STEMwise");
  expect(await words()).toEqual(before);
  await after();
  // Its answer lost: it was added, and pressing again adds no second one.
  after = await loseNext(page, "answer lost");
  await atoms.getByRole("button", { name: /^One more/ }).click();
  await expect(see("picked-questions").getByRole("alert").first()).toContainText("Couldn’t reach STEMwise");
  await after();
  await atoms.getByRole("button", { name: /^One more/ }).click();
  await expect(atoms.getByTestId("picked-count")).toHaveText("3");
  await atoms.getByRole("button", { name: /^One fewer/ }).click();
  await expect(atoms.getByTestId("picked-count")).toHaveText("2");

  // Another window adds one: this one can't say yes to a question it hasn't shown.
  const other = await page.context().newPage();
  await other.goto(href);
  await skill("Count atoms", other).getByRole("button", { name: /^One more/ }).click();
  await expect(skill("Count atoms", other).getByTestId("picked-count")).toHaveText("3");
  await other.close();
  await see("picked-good").first().click();
  await expect(see("picked-questions").getByRole("alert").first()).toContainText("Another window added questions here.");
  await expect(atoms.getByTestId("picked-count")).toHaveText("3");
  await atoms.getByRole("button", { name: /^One fewer/ }).click();
  await expect(atoms.getByTestId("picked-count")).toHaveText("2");

  // Edited: it comes back here, in its place.
  const plain = questions().filter({ hasText: "the right one" }).first();
  const at = await questions().evaluateAll((list) => list.findIndex((x) => x.textContent!.includes("the right one")));
  await plain.getByRole("link", { name: /^Edit question/ }).click();
  await expect(page).toHaveURL(/edit/);
  const prompt = page.getByRole("textbox", { name: /question/i }).filter({ visible: true }).first();
  await prompt.click();
  await prompt.fill("My own words for it");
  await button(/^Save/).first().click();
  await expect(page).toHaveURL(/\/tests\//);
  await expect(questions().nth(at)).toContainText("My own words for it");
  await expect(see("tab-questions-status")).toHaveText("10 to check");
});

test("5. “The questions look good”: the ordinary page from then on, and it can be assigned", async () => {
  await see("picked-good").last().click();
  await expect(see("toast")).toContainText("ready to assign");
  await expect(see("test-item")).toHaveCount(10);
  await expect(see("tab-questions-status")).toHaveText("10 questions · 10 points");
  await shot("library-test-ready");
  await see("header-assign").click();
  await expect(see("assign-planner")).toBeVisible();
  await expect(see("blockers")).toHaveCount(0);
  await page.goto(`/library/test-balancing-equations?class=${c.courseId}`);
  await expect(button("In this class")).toBeDisabled();
});

test("6. into a test the teacher has started: theirs stay as they were, and it can be done without ours", async () => {
  await page.goto(`/library/test-mole-ratios?class=${c.courseId}`);
  await see("library-add").click();
  const into = see("library-into-draft");
  const mine = into.locator("option").filter({ hasText: "your draft" });
  await expect(mine.first()).toBeAttached();
  const name = (await mine.first().textContent())!.split(" (your draft")[0].trim();
  await into.selectOption((await mine.first().getAttribute("value"))!);
  await expect(see("library-add-class")).toContainText("Your own questions don’t change.");
  await shot("library-test-into", false);
  await see("library-add-go").click();
  await expect(see("toast")).toContainText(`Put its questions in “${name}” in ${c.courseName}.`);
  await see("toast").getByRole("link", { name: "See it" }).click();
  await expect(questions()).toHaveCount(10);
  await expect(page.getByRole("heading", { name: "Your questions" }).filter({ visible: true })).toBeVisible();
  await expect(button("Swap question 1")).toHaveCount(0);
  await shot("library-test-into-draft");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways();
  await shot("library-test-draft-phone");
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const s of await see("picked-skill").all()) {
    const fewer = s.getByRole("button", { name: /^One fewer/ });
    for (let n = Number(await s.getByTestId("picked-count").textContent()); n > 0; n -= 1) {
      await fewer.click();
      await expect(s.getByTestId("picked-count")).toHaveText(String(n - 1));
    }
  }
  await expect(see("header-assign")).toBeEnabled();
  await see("picked-good").first().click();
  await expect(see("picked-questions")).toHaveCount(0);
  await expect(see("test-item").first()).toBeVisible();
});

test("7. on a phone, a wide table in a question scrolls by itself wherever it's shown", async ({ browser, browserName }) => {
  const w = await seedMaterialsClass(`m97w-${browserName}`);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`wide-tables-${browserName}`);
  const one = async (sql: string, params: unknown[]) => (await s.owner(sql, params))[0];
  const { id: t } = await one("select id from auth.users where email = $1", [w.teacherEmail]);
  const kid = await one("select u.id, u.email, e.class_id as period from public.class_enrollments e join auth.users u on u.id = e.student_id join public.classes k on k.id = e.class_id where k.course_id = $1 and e.status = 'active' and u.email like 'avery%' limit 1", [w.courseId]);
  const as_ = async (uid: string, call: string, params: unknown[]) => (await s.as(uid, `select public.${call} as r`, params))[0].r;
  const practice = await one("select review_id as id from public.activities where id = $1", [await as_(t, "add_library_practice($1, null, 'practice-mole-ratios')", [w.courseId])]);
  const quiz = await one("select assessment_id as id from public.activities where id = $1", [await as_(t, "add_library_test($1, null, 'test-mole-ratios', null)", [w.courseId])]);
  const wide = "Al₂(SO₄)₃·18H₂O";
  const row = (tag: string) => `<tr>${Array.from({ length: 4 }, () => `<${tag}><p>${wide}</p></${tag}>`).join("")}</tr>`;
  await withTriggersOff(s, ["questions"], () => s.query("update public.questions set prompt_html = $2 where teacher_id = $1 and answer_type = 'choice'", [t, `<p>Which one?</p><table><tbody>${row("th")}${row("td")}</tbody></table>`]));
  await s.owner("update public.assessment_items i set position = i.position + 1000 where i.assessment_id = $1", [quiz.id]);
  await s.owner("update public.assessment_items i set position = x.n from (select i.id, row_number() over (order by q.answer_type <> 'choice', i.position) as n from public.assessment_items i join public.questions q on q.id = i.question_id where i.assessment_id = $1) x where x.id = i.id", [quiz.id]);
  await as_(t, "confirm_library_questions($1, array(select i.question_id from public.assessment_items i where i.assessment_id = $1))", [quiz.id]);
  await as_(t, "save_assessment_settings($1, $2::jsonb)", [quiz.id, JSON.stringify({ show_answers: true })]);
  await as_(t, "publish_test($1)", [quiz.id]);
  const assigned = await as_(t, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true)", [quiz.id, kid.period]);
  const { attempt_id: attempt } = await as_(kid.id, "start_assessment_attempt($1, null)", [assigned]);
  await as_(kid.id, "submit_assessment_attempt($1)", [attempt]);
  await as_(t, "close_test_period_now($1)", [assigned]);
  await s.close();

  const scrolls = async (p: Page, where: string) => {
    const table = p.locator("table").filter({ hasText: wide, visible: true }).first();
    await expect(table, where).toBeVisible();
    const r = await table.evaluate((x) => ({ right: x.getBoundingClientRect().right, inside: x.scrollWidth > x.clientWidth, screen: innerWidth }));
    expect(r.right, `${where}: ${JSON.stringify(r)}`).toBeLessThanOrEqual(r.screen);
    expect(r.inside, where).toBe(true);
    await p.screenshot({ path: `test-results/library-wide-${where.replace(/\W+/g, "-")}.png` });
  };
  const teacher = await as(browser, w.teacherEmail);
  await teacher.setViewportSize({ width: 390, height: 844 });
  for (const [where, address] of [["test preview", `/classes/${w.courseId}/tests/${quiz.id}/preview`], ["practice preview", `/classes/${w.courseId}/practice/${practice.id}/preview`], ["student's answers", `/classes/${w.courseId}/tests/${quiz.id}/attempts/${attempt}`]]) {
    await teacher.goto(address);
    const start = button(/^Start/, teacher).first();
    const table = teacher.locator("table").filter({ hasText: wide, visible: true }).first();
    await expect(start.or(table).first()).toBeVisible();
    if (!(await table.isVisible())) await start.click();
    await scrolls(teacher, where);
  }
  await teacher.context().close();
  const student = await as(browser, kid.email);
  await student.setViewportSize({ width: 390, height: 844 });
  await student.goto(`/tests/${assigned}`);
  await scrolls(student, "student's results");
  await student.context().close();
});
