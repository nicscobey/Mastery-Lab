import { expect, test, type Browser, type Page } from "@playwright/test";
import { seedFamily, type Family } from "./family-seed";
import { closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// Admin › Classes (docs/admin-pages-design.md §7): the office gives a class to
// another teacher, who gets everything in it. The old teacher can't open it
// any more, students see the new name, and Undo puts it back.

test.describe.configure({ mode: "serial" });

let f: Family;
let osei: Family;
let oseiName = "";
let courseId = "";
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedFamily(`c86-${browserName}`);
  oseiName = `Mr. Osei-${Math.random().toString(36).slice(2, 7)}`;
  osei = await seedFamily(`o86-${browserName}`, false, oseiName);
  courseId = (await database(async (s) => (await s.owner("select id from public.courses where name = $1", [f.courseName]))[0].id)) as string;
});

type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, string>[]>; as: (who: string, sql: string, params?: unknown[]) => Promise<Record<string, string>[]> };
async function database<T>(run: (s: Db) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-admin-classes");
  try {
    return await run(s as unknown as Db);
  } finally {
    await s.close();
  }
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
async function another(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  return page;
}
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/admin-classes-${name}.png` });
async function atPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 375, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, name);
  await page.setViewportSize({ width: 1280, height: 720 });
}
async function findClass(page: Page) {
  await page.goto("/admin/classes");
  await page.getByRole("searchbox", { name: "Find a class" }).fill(f.courseName);
  await expect(page.getByTestId("classes-count")).toHaveText("1 class");
}
async function chooseTeacher(page: Page) {
  const box = page.getByTestId("move-classes");
  await expect(box.getByRole("button", { name: "Pick a teacher" })).toBeDisabled();
  await box.getByRole("searchbox", { name: "Find a teacher" }).fill(oseiName);
  await box.getByRole("radio", { name: new RegExp(oseiName) }).check();
  return box;
}

test("1. finds a class by its name or its teacher", async ({ page }) => {
  await signIn(page, f.admin.email);
  await closeTour(page);
  await findClass(page);
  const list = page.getByTestId("admin-classes");
  await expect(list).toContainText("Ms. Rivera");
  await page.getByRole("searchbox", { name: "Find a class" }).fill("");
  await expect(page.getByTestId("classes-count")).not.toHaveText("1 class");
  await shot(page, "list");
  await atPhone(page, "list-phone");
  await page.getByRole("searchbox", { name: "Find a class" }).fill(oseiName);
  await expect(list).toContainText(osei.courseName);
  await expect(list).not.toContainText(f.courseName);
  await page.getByRole("searchbox", { name: "Find a class" }).fill("");
  await page.getByLabel("Teacher", { exact: true }).selectOption({ label: oseiName });
  await expect(page.getByTestId("classes-count")).toHaveText("1 class");
  // In the address, once the list has caught up: a reload keeps it.
  await expect(page).toHaveURL(/[?&]teacher=/);
  await page.reload();
  await expect(list).toContainText(osei.courseName);
  await page.getByRole("searchbox", { name: "Find a class" }).fill("nothing like this");
  await page.getByTestId("no-class").getByRole("button", { name: "Show all classes" }).click();
  await expect(page.getByLabel("Teacher", { exact: true })).toHaveValue("");
});

test("1b. what a class's row opens waits for the search, so a choice in it is never lost", async ({ page }) => {
  await signIn(page, f.admin.email);
  await page.goto("/admin/classes");
  const change = page.getByRole("button", { name: `Change when ${f.courseName} meets` });
  // A slow connection: the list changes a while after the typing.
  await page.route(/\/admin\/classes\?q=/, async (route) => {
    await new Promise((go) => setTimeout(go, 1_500));
    await route.continue().catch(() => {});
  });
  const find = page.getByRole("searchbox", { name: "Find a class" });
  await find.fill(f.courseName);
  await expect(page.getByTestId("classes-count")).toHaveText("1 class");
  await expect(change).toBeEnabled();

  // Its row is still there, and about to go.
  await find.fill("nothing like this");
  await expect(change).toBeDisabled();
  await expect(page.getByTestId("no-class")).toBeVisible();
  await find.fill(f.courseName);
  await change.click();
  const meets = page.getByTestId("meets");
  await meets.getByRole("radio", { name: /^Semester 1 only/ }).check();
  await expect(page).toHaveURL(new RegExp(`q=${f.courseName.split(" ")[0]}`));
  await expect(meets.getByRole("radio", { name: /^Semester 1 only/ })).toBeChecked();
  await meets.getByRole("button", { name: "Cancel" }).click();
});

test("2. not while a period is taking a test", async ({ page }) => {
  await database(async (s) => {
    const [{ teacher }] = await s.owner("select teacher_id as teacher from public.courses where id = $1", [courseId]);
    const [{ unit }] = await s.as(teacher, "select public.create_unit($1, 'Unit 5') as unit", [courseId]);
    const [{ quiz }] = await s.as(teacher, "select public.create_test($1, $2, 'Unit 5 test', 'test') as quiz", [courseId, unit]);
    const [{ question }] = await s.as(teacher, "select public.create_test_question($1, null, 'Is it?', array['Yes', 'No'], 1, null, 1) as question", [quiz]);
    await s.as(teacher, "select public.set_test_items($1, $2::jsonb)", [quiz, JSON.stringify([{ kind: "question", question_id: question, points: 1 }])]);
    await s.as(teacher, "select public.publish_test($1)", [quiz]);
    const [{ given }] = await s.as(teacher,
      "select public.assign_test($1, (select id from public.classes where course_id = $2), now() - interval '1 hour', now() + interval '1 day', true, '{}', 'after_close', false) as given", [quiz, courseId]);
    await s.as(f.student.id, "select public.start_assessment_attempt($1)", [given]);
  });
  await signIn(page, f.admin.email);
  await findClass(page);
  await page.getByRole("checkbox", { name: `Select ${f.courseName}` }).check();
  // Chosen classes stay while you look for another.
  await page.getByRole("searchbox", { name: "Find a class" }).fill(osei.courseName);
  await page.getByRole("checkbox", { name: `Select ${osei.courseName}` }).check();
  await expect(page.getByTestId("chosen-classes")).toContainText("2 classes selected");
  await page.getByTestId("chosen-classes").getByRole("button", { name: "Choose a teacher" }).click();
  const box = page.getByTestId("move-classes");
  await expect(box).toContainText(`${f.courseName} can’t move right now.`);
  await expect(box).toContainText("Period 2 is taking Unit 5 test, which closes");
  await shot(page, "not-now");
  await atPhone(page, "not-now-phone");
  await box.getByRole("button", { name: `Move only ${osei.courseName}` }).click();
  await expect(box.getByRole("heading", { name: `Move ${osei.courseName}` })).toBeVisible();
  await box.getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("chosen-classes").getByRole("button", { name: "Clear" }).click();
  await expect(page.getByTestId("chosen-classes")).toHaveCount(0);
  await database((s) => s.as(f.student.id, "select public.submit_assessment_attempt((select id from public.assessment_attempts where student_id = auth.uid()))"));
});

test("3. moving a class: Undo, then for good, and everyone sees it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const rivera = await another(browser, f.teacherEmail);
  await rivera.goto(`/classes/${courseId}`);
  await expect(rivera.getByTestId("class-strip").filter({ visible: true })).toContainText(f.courseName);

  await signIn(page, f.admin.email);
  await findClass(page);
  const move = async () => {
    await page.getByRole("checkbox", { name: `Select ${f.courseName}` }).check();
    await page.getByTestId("chosen-classes").getByRole("button", { name: "Choose a teacher" }).click();
    const box = await chooseTeacher(page);
    await expect(box).toContainText("Period 2 · 1 student · with Ms. Rivera now");
    await expect(box).toContainText("Ms. Rivera can’t open this class any more, and keeps a copy");
    await shot(page, "move");
    await atPhone(page, "move-phone");
    await box.getByRole("button", { name: `Move to ${oseiName}` }).click();
    await expect(page.getByTestId("classes-moved")).toContainText(`${f.courseName} is now ${oseiName}’s.`);
    await expect(page.getByTestId("admin-classes")).toContainText(oseiName);
  };
  await move();
  await page.getByTestId("classes-moved").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("classes-moved")).toHaveCount(0);
  await expect(page.getByTestId("admin-classes")).toContainText("Ms. Rivera");
  await move();
  await shot(page, "moved");

  // The old teacher, already signed in.
  await rivera.goto(`/classes/${courseId}`);
  await expect(rivera.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
  // News, closed in the menu, says whose class it is now (below).
  await expect(rivera.getByText(f.courseName).filter({ visible: true })).toHaveCount(0);
  await rivera.goto("/classes");
  await expect(rivera.getByTestId("classes-archived")).toContainText(`${f.courseName} (copy)`);
  await expect(rivera.getByRole("link", { name: f.courseName, exact: true })).toHaveCount(0);
  await shot(rivera, "old-teacher");
  await rivera.getByRole("button", { name: /^News/ }).first().click();
  await expect(rivera.getByTestId("news-list").filter({ visible: true })).toContainText(`${f.courseName} is now ${oseiName}’s`);
  await rivera.context().close();

  // The new one: told on Home, with everything there.
  const him = await another(browser, osei.teacherEmail);
  await closeTour(him);
  const panel = him.getByTestId("moved-to-you");
  await expect(panel).toContainText(`${f.courseName} is now yours`);
  await expect(panel).toContainText("Dr. Admin moved this from Ms. Rivera.");
  await shot(him, "home");
  await panel.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(panel).toHaveCount(0);
  await him.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await panel.getByRole("link", { name: `Open ${f.courseName}` }).click();
  await expect(him.getByTestId("class-strip").filter({ visible: true })).toContainText(f.courseName);
  await him.goto(`/classes/${courseId}/grades`);
  await expect(him.getByText("Kim Park").first()).toBeVisible();
  await him.context().close();

  // The student: the same class, with the new name.
  const kim = await another(browser, f.student.email);
  await kim.goto("/classes");
  await expect(kim.locator("main").first()).toContainText(oseiName);
  await expect(kim.locator("main").first()).not.toContainText("Ms. Rivera");
  await kim.context().close();
});

test("4. a teacher whose sign-in is off: their classes need a teacher", async ({ page }) => {
  await signIn(page, f.admin.email);
  await page.goto("/admin");
  await page.getByRole("searchbox", { name: "Find a person" }).fill(osei.teacherEmail);
  // At once, before the search has gone into the address: their page still opens.
  await page.getByTestId("people").getByRole("link", { name: oseiName }).click();
  await expect(page).toHaveURL(/\/admin\/people\//);
  await page.getByLabel(/^More for /).click();
  await page.getByRole("button", { name: "Turn off sign-in" }).click();
  const ask = page.getByTestId("turn-off");
  await expect(ask.getByRole("link", { name: "Move the classes first" })).toBeVisible();
  await ask.getByRole("button", { name: "Turn off anyway" }).click();
  await expect(page.getByTestId("sign-in-status")).toContainText("sign-in is off");
  await page.getByRole("link", { name: "Move classes" }).click();
  await expect(page.getByTestId("admin-classes")).toContainText(osei.courseName);
  await expect(page.getByTestId("admin-classes")).toContainText("Sign-in is off");
  await expect(page.getByTestId("needs-teacher")).toContainText("need a teacher.");
  await shot(page, "needs-teacher");
  await page.getByTestId("needs-teacher").getByRole("button", { name: "Choose a teacher" }).click();
  await expect(page.getByTestId("move-classes")).toContainText(osei.courseName);
});
