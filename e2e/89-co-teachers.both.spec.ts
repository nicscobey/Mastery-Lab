import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { seedCoClass, type CoClass } from "./co-teachers-seed";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// Co-teachers, helpers and private notes (docs/co-teachers-design.md;
// docs/review/co-teachers.md), as each person: the main teacher adds the
// others, each sees what's theirs, two people grade at once, and notes stay
// private. Its own class (e2e/co-teachers-seed.ts).

test.describe.configure({ mode: "serial" });

let c: CoClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedCoClass(`co89-${browserName}`);
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
/** Someone signed in on their own computer, which is closed when the test ends: left open they pile up and slow WebKit down. */
const open: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(open.splice(0).map((context) => context.close()));
});
async function as(browser: Browser, email: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  open.push(context);
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}
// The app keeps the page before this one, hidden.
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png`, fullPage: true });
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const url = (rest = "") => `/classes/${c.courseId}${rest}`;
const grader = (student: number) => url(`/hand-ins/${c.handInId}/grade?period=${c.periodId}&student=${c.students[student].id}`);

async function addTeacher(page: Page, name: string, choose: (box: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.getByRole("button", { name: "Add a teacher" }).click();
  const box = page.getByRole("dialog");
  await box.getByRole("textbox").fill(name.split(" ")[1]);
  await box.getByRole("button", { name, exact: true }).click();
  await choose(box);
  await shot(page, `co-add-${name.split(" ")[1].toLowerCase()}`);
  await box.getByRole("button", { name: /^Add/ }).click();
  await expect(box).toBeHidden();
  await expect(seen(page, "class-teachers")).toContainText(name);
}

test("0. two teachers with one name show their emails, to pick the right one", async ({ browser }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-co-names");
  const name = (id: string, to: string) => s.owner("update public.profiles set display_name = $2 where id = $1", [id, to]);
  try {
    await name(c.adeyemi.id, c.lindqvist.name);
    const page = await as(browser, c.teacherEmail);
    await page.goto(url("/settings"));
    await page.getByRole("button", { name: "Add a teacher" }).click();
    const box = page.getByRole("dialog");
    await box.getByRole("textbox").fill("lindqvist");
    const rows = box.getByRole("button", { name: new RegExp(c.lindqvist.name) });
    await expect(rows.filter({ hasText: c.lindqvist.email })).toHaveCount(1);
    await shot(page, "co-same-name");
    await rows.filter({ hasText: c.adeyemi.email }).click();
    await expect(box).toContainText(c.adeyemi.email);
    await box.getByRole("button", { name: "Pick someone else" }).click();
    await box.getByRole("textbox").fill("osei");
    await expect(box.getByRole("button", { name: "Mr. Osei" }).first()).toBeVisible();
    await expect(box).not.toContainText(c.osei.email);
  } finally {
    await name(c.adeyemi.id, c.adeyemi.name);
    await s.close();
  }
});

test("1. the main teacher adds a co-teacher, and a helper for one period", async ({ browser }) => {
  const page = await as(browser, c.teacherEmail);
  await page.goto(url("/settings"));
  await addTeacher(page, "Mr. Osei", async () => {});
  await addTeacher(page, "Ms. Lindqvist", async (box) => {
    await box.getByRole("radio", { name: /^Helper/ }).check();
    await box.getByRole("checkbox", { name: "Period 6" }).uncheck();
  });
  const rows = seen(page, "class-teachers").getByRole("row");
  await expect(rows.filter({ hasText: "Mr. Osei" })).toContainText("Co-teacher");
  await expect(rows.filter({ hasText: "Ms. Lindqvist" })).toContainText("Period 4");
  await page.getByRole("button", { name: "What each role can do" }).click();
  await seen(page, "class-teachers").scrollIntoViewIfNeeded();
  await shot(page, "co-settings");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways(page);
});

test("2. a co-teacher is told, and has the whole class but its teachers and archive", async ({ browser }) => {
  const page = await as(browser, c.osei.email);
  await page.goto("/classes");
  await expect(seen(page, "added-notice")).toContainText(`Mr. Okafor added you to ${c.courseName} as a co-teacher for every period`);
  await shot(page, "co-my-classes");
  await seen(page, "added-notice").getByRole("link", { name: "Open the class" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Class", exact: true });
  for (const tab of ["Dashboard", "Overview", "Units", "Materials", "Students", "Grades", "Settings"]) await expect(tabs.getByRole("link", { name: new RegExp(`^${tab}`) })).toBeVisible();
  await expect(seen(page, "helper-note")).toHaveCount(0);
  await page.goto(url("/settings"));
  await expect(seen(page, "class-teachers")).toContainText("Mr. Okafor");
  await expect(page.getByRole("button", { name: "Add a teacher" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Leave this class" })).toBeVisible();
  // Makes work like anyone.
  await page.goto(url(`/hand-ins/${c.handInId}?tab=settings`));
  await expect(page.getByRole("tab", { name: /Settings/ }).or(page.getByRole("button", { name: /Settings/ })).first()).toBeVisible();
  await page.goto("/classes");
  await expect(seen(page, "added-notice")).toHaveCount(0);
  await expect(seen(page, "shared-class")).toContainText("Co-teacher with Mr. Okafor");
});

test("3. a helper has four tabs, every page opens, and nothing on them changes the class", async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await as(browser, c.lindqvist.email);
  await page.goto(url());
  const tabs = page.getByRole("navigation", { name: "Class", exact: true }).getByRole("link");
  await expect(tabs).toHaveText([/^Dashboard/, /^Units/, /^Students/, /^Grades/]);
  await expect(seen(page, "helper-note")).toContainText("You’re a helper in Period 4. You can see students’ work and grade it. Mr. Okafor makes the work, sets the dates and shows scores to students.");
  await shot(page, "co-helper-dashboard");
  const pages = {
    units: url("/units"),
    students: url("/students"),
    groups: url("/students?view=groups"),
    student: url(`/students/${c.students[0].id}`),
    grades: url("/grades"),
    quiz: url(`/tests/${c.quizId}`),
    "quiz-results": url(`/tests/${c.quizId}/periods/${c.periodId}`),
    "quiz-grade": url(`/tests/${c.quizId}/periods/${c.periodId}/grade`),
    "quiz-preview": url(`/tests/${c.quizId}/preview`),
    "hand-in": url(`/hand-ins/${c.handInId}`),
    practice: url(`/practice/${c.practiceId}`),
    "practice-period": url(`/practice/${c.practiceId}/periods/${c.periodId}`),
    video: url(`/videos/${c.videoId}`),
    lab: url(`/labs/${c.labId}`),
    resource: url(`/resources/${c.resourceId}`),
  };
  for (const [name, path] of Object.entries(pages)) {
    const answer = await page.goto(path);
    expect(answer!.status(), name).toBeLessThan(400);
    const main = page.getByRole("main").filter({ visible: true });
    await expect(main.getByRole("heading", { level: 1 }).first(), name).toBeVisible();
    await expect(main.getByText(/couldn.t load|something went wrong|not found/i), name).toHaveCount(0);
    // Together: one after another they take WebKit 12 seconds a page.
    const words = [/^Archive/, /^Remove(?! this)/, /^Assign/, /^Unassign/, /^\+? ?Add(?! a comment| note)/, /^\+ /, /^New /, /^Give it/, /^Take it away/, /^Move/, /^Select$/, /in Settings/, /^Edit/, /^Rename/, /^Delete/, /^Show scores/, /^Release/, /^Extend/, /See as a student/];
    await Promise.all(
      words.flatMap((word) =>
        (["button", "link"] as const).map((role) => expect(main.getByRole(role, { name: word }).filter({ visible: true }), `${name}: ${word}`).toHaveCount(0)),
      ),
    );
    await shot(page, `co-helper-${name}`);
  }
  // Student groups: to look at, for their period.
  await page.goto(url("/students"));
  await page.getByRole("link", { name: "Groups", exact: true }).filter({ visible: true }).click();
  const table = page.getByRole("region", { name: "Window table" });
  await expect(table).toContainText(c.students[0].name);
  await expect(table.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Not in a group" })).toContainText(c.students[2].name);
  await expect(page.getByRole("link", { name: "Print a seating list" })).toBeVisible();
  await page.getByRole("link", { name: /^Extra help/ }).click();
  await expect(page.getByText("Only the class's teachers see this list.")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Add a student" })).toHaveCount(0);
  await shot(page, "co-helper-list");
  // Pages for changing the class send them back to it.
  for (const path of [url("/settings"), url("/overview"), url("/skills/new"), url("/rubrics"), url("/periods")]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new RegExp(`${url()}/?$`));
  }
  // Period 6 isn't theirs.
  await page.goto(url("/students"));
  await expect(page.getByRole("main").filter({ visible: true })).not.toContainText("Period 6");
});

test("4. two people grade at once: who has which student, who gave each score, and every change", async ({ browser }) => {
  test.setTimeout(120_000);
  const osei = await as(browser, c.osei.email);
  const helper = await as(browser, c.lindqvist.email);
  await osei.goto(grader(1));
  await expect(seen(osei, "grader-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await helper.goto(grader(0));
  await expect(seen(helper, "grader-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  // The one in between is taken, so Next is the one after.
  await expect(seen(helper, "grader-next-student")).toContainText(c.students[2].name);
  await helper.goto(grader(1));
  await expect(seen(helper, "grading-now")).toContainText("Mr. Osei is grading this now");
  await shot(helper, "co-grading-now");
  await helper.goto(url(`/hand-ins/${c.handInId}`));
  const row = seen(helper, "hand-in-result-row").filter({ hasText: c.students[1].name });
  await expect(row).toContainText("Mr. Osei is grading this now");
  await expect(row.getByRole("link", { name: "Open anyway" })).toBeVisible();
  await shot(helper, "co-results");

  const score = async (page: Page, value: string) => {
    await page.getByTestId("grader-total").fill(value);
    await page.keyboard.press("Tab");
    await expect(seen(page, "grader-save")).toHaveAttribute("data-state", "saved", { timeout: 15_000 });
  };
  // 8.2 times 100 isn't quite 820 to a computer: once refused as more than 2 decimals.
  await score(osei, "8.2");
  await osei.goto(url());
  await helper.goto(grader(1));
  await expect(seen(helper, "grader-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await expect(seen(helper, "grading-now")).toHaveCount(0);
  await score(helper, "8");
  await helper.getByText("Every change, and who made it").click();
  await expect(seen(helper, "score-history").getByRole("listitem")).toContainText([/You changed 8.2 to 8/, /Mr. Osei gave 8.2 of 10/, /handed it in/]);
  await shot(helper, "co-history");
  await osei.goto(url(`/hand-ins/${c.handInId}?tab=results`));
  await expect(seen(osei, "hand-in-result-row").filter({ hasText: c.students[1].name })).toContainText("8 / 10 · Ms. Lindqvist");

  // A quiz's answers say who graded them too.
  await helper.goto(url(`/tests/${c.quizId}/periods/${c.periodId}/grade`));
  const card = seen(helper, "grading-card").first();
  await card.getByRole("button", { name: /^4 of 5/ }).click();
  await expect(card.getByTestId("scored-by")).toHaveText("Graded by you");
  await osei.goto(url(`/tests/${c.quizId}/periods/${c.periodId}/grade`));
  await expect(seen(osei, "scored-by").first()).toHaveText("Graded by Ms. Lindqvist");
  // And change with whoever gave the points last, on a page left and come back to.
  await seen(osei, "grading-card").first().getByRole("button", { name: /^3 of 5/ }).click();
  await expect(seen(osei, "scored-by").first()).toHaveText("Graded by you");
  await expect(seen(osei, "saved-check").first()).toHaveAttribute("data-visible", "true");
  await seen(helper, "page-top").getByRole("link").first().click();
  await expect(helper).not.toHaveURL(/\/grade$/);
  await helper.goBack();
  await expect(card.getByRole("button", { name: /^3 of 5/ })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByTestId("scored-by")).toHaveText("Graded by Mr. Osei");
});

test("5. private notes: mine, or the teachers'; beside the work when I ask; never the student's", async ({ browser }) => {
  const page = await as(browser, c.teacherEmail);
  const kid = c.students[0];
  await page.goto(url(`/students/${kid.id}`));
  const notes = seen(page, "student-notes");
  await expect(notes).toContainText("Never shown to Andi or observers");
  await notes.getByRole("textbox").fill("Read the directions aloud.");
  await notes.getByRole("button", { name: "Add note" }).click();
  await expect(seen(page, "student-note")).toContainText(["Only you"]);
  await notes.getByRole("textbox").fill("Moved to table 2.");
  await notes.getByLabel("Who sees it").selectOption("Teachers in this class");
  await expect(notes).toContainText("Mr. Osei and Ms. Lindqvist will see it. A family can ask the school to show them shared notes about their child.");
  await notes.getByRole("button", { name: "Add note" }).click();
  await expect(seen(page, "student-note")).toHaveCount(2);
  const mine = seen(page, "student-note").filter({ hasText: "Read the directions" });
  await mine.getByRole("button", { name: "Show while I grade" }).click();
  await expect(mine).toContainText("Shows while you grade");
  await shot(page, "co-notes");
  // Deleted, and put back as it was.
  await mine.getByRole("button", { name: "Delete" }).click();
  await expect(seen(page, "student-note")).toHaveCount(1);
  await notes.getByRole("button", { name: "Undo" }).click();
  await expect(seen(page, "student-note")).toHaveCount(2);
  await expect(mine).toContainText("Shows while you grade");
  await page.goto(url("/students"));
  await expect(seen(page, "note-count").filter({ hasText: "2 notes" })).toHaveCount(1);
  await shot(page, "co-roster");
  await page.goto(grader(0));
  await expect(seen(page, "notes-while-grading")).toContainText("Your note about Andi");
  await shot(page, "co-note-in-grader");
  await seen(page, "notes-while-grading").getByRole("button", { name: "Stop showing it here" }).click();
  await expect(seen(page, "notes-while-grading")).toHaveCount(0);

  const osei = await as(browser, c.osei.email);
  await osei.goto(url(`/students/${kid.id}`));
  await expect(seen(osei, "student-note")).toHaveCount(1);
  await expect(seen(osei, "student-note")).toContainText("Moved to table 2.");
  await expect(seen(osei, "student-note")).toContainText("Mr. Okafor");
  await expect(seen(osei, "student-note").getByRole("button", { name: "Delete" })).toHaveCount(0);

  const student = await as(browser, kid.email);
  for (const path of [url(), url("/work"), url("/grades")]) {
    await student.goto(path);
    await expect(student.getByRole("main").filter({ visible: true }).getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await student.content()).not.toMatch(/table 2|directions aloud/);
  }
});

test("6. students see who teaches them, and how to write to the teachers", async ({ browser }) => {
  const page = await as(browser, c.students[0].email);
  await page.goto(url());
  await expect(page.getByRole("heading", { name: "Your teachers" })).toBeVisible();
  await expect(seen(page, "teacher-contact")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Email Mr. Osei" })).toBeVisible();
  await expect(seen(page, "teacher-helper")).toContainText("Helps in Period 4");
  await expect(page.getByText(c.lindqvist.email)).toHaveCount(0);
  await shot(page, "co-your-teachers");
  await page.goto("/classes");
  await expect(seen(page, "student-class-link")).toContainText("Mr. Okafor");
});

test("7. handing the class over, and removing someone", async ({ browser }) => {
  const page = await as(browser, c.teacherEmail);
  await page.goto(url("/settings"));
  await page.getByRole("button", { name: "Change Ms. Lindqvist" }).click();
  let box = page.getByRole("dialog");
  await box.getByRole("button", { name: /^Remove/ }).first().click();
  await box.getByRole("group", { name: "Remove from this class" }).getByRole("button", { name: /^Remove/ }).click();
  await expect(seen(page, "class-teachers")).not.toContainText("Ms. Lindqvist");
  await page.getByRole("button", { name: "Change Mr. Osei" }).click();
  box = page.getByRole("dialog");
  await box.getByRole("button", { name: /main teacher/ }).first().click();
  await shot(page, "co-hand-over");
  await box.getByRole("group", { name: "Hand over the class" }).getByRole("button").first().click();
  await expect(seen(page, "class-teachers").getByRole("row").filter({ hasText: "Mr. Osei" })).toContainText("Main teacher");
  await expect(page.getByRole("button", { name: "Add a teacher" })).toHaveCount(0);
  // The work, scores and students are where they were.
  await page.goto(url("/grades"));
  await expect(page.getByText(c.students[1].name).filter({ visible: true }).first()).toBeVisible();

  const helper = await as(browser, c.lindqvist.email);
  await helper.goto(url());
  await expect(helper.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
  const student = await as(browser, c.students[0].email);
  await student.goto("/classes");
  await expect(seen(student, "student-class-link")).toContainText("Mr. Osei");
});

test("8. a closed class with several teachers: each can look, and only one who has all of it can copy it", async ({ browser }) => {
  test.setTimeout(150_000);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createCourse } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open("e2e-co-closed");
  let mine = "";
  try {
    // Handed to Mr. Osei in test 7, and now its year has closed, with Ms. Lindqvist back as a helper.
    await s.as(c.osei.id, "select public.add_class_teacher($1, $2, 'helper', null, null, true)", [c.courseId, c.lindqvist.id]);
    mine = (await createCourse(s, c.osei.id, `Osei ${c.courseName}`, ["Period 1"])).courseId as string;
    await s.owner("select private.close_course($1)", [c.courseId]);
  } finally {
    await s.close();
  }

  const osei = await as(browser, c.osei.email);
  await osei.goto("/classes");
  await expect(seen(osei, "classes-past")).toContainText(c.courseName);
  await expect(osei.getByRole("heading", { name: "Classes you share" })).toHaveCount(0);
  await osei.goto(url());
  await expect(seen(osei, "closed-class-note")).toContainText("Nothing here can change");
  await shot(osei, "co-closed-main");
  for (const tab of ["/units", "/students", "/grades", "/settings"]) {
    await osei.goto(url(tab));
    await expect(seen(osei, "closed-class-note")).toBeVisible();
  }
  await osei.goto(url("/units"));
  await osei.getByRole("button", { name: /^Copy .*Cell notes.* into another class/ }).click();
  const into = osei.getByTestId("copy-into");
  await into.getByRole("radio", { name: new RegExp(`Osei ${c.courseName}`) }).check();
  await into.getByRole("button", { name: "Copy it" }).click();
  await expect(osei.getByTestId("copied-note")).toBeVisible();
  await expect(osei).toHaveURL(new RegExp(mine));
  await expect(osei.getByText("Cell notes").filter({ visible: true }).first()).toBeVisible();

  const helper = await as(browser, c.lindqvist.email);
  await helper.goto(url("/units"));
  await expect(seen(helper, "closed-class-note")).toBeVisible();
  await expect(helper.getByRole("button", { name: /^Copy/ })).toHaveCount(0);
  await expect(helper.getByRole("link", { name: "Settings" }).filter({ visible: true })).toHaveCount(0);
  await helper.goto(url("/grades"));
  await expect(helper.getByRole("button", { name: "Ask to change a grade" })).toHaveCount(0);
  await expect(helper.getByText(c.students[1].name).filter({ visible: true }).first()).toBeVisible();
  await shot(helper, "co-closed-helper");
});
