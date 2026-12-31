import { expect, test, type Page } from "@playwright/test";
import { seedClassOverview, type ClassOverview } from "./class-overview-seed";
import { acceptConfirm, closeTour, settled, unit } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// How each assignment is submitted (docs/how-submitted-design.md): the
// teacher chooses on a hand-in, the word shows wherever the work is listed,
// the student's page follows it, and papers are checked in. Local only.

type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; as: (uid: string, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]> };
type Made = { item: string; given: string };
type Work = ClassOverview & { online: Made; paper: Made; either: Made; inClass: Made; past: Made };
let w: Work;

test.beforeAll(async () => {
  const c = await seedClassOverview("submit");
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = (await Session.open("e2e-submit")) as unknown as Db & { close: () => Promise<void> };
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    // In the class since before anything opened, as real students are.
    await s.owner("alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only");
    await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '9 days' where class_id = $1", [c.period2]);
    await s.owner("alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only");
    const make = async (title: string, by: string, opens: string, due: string, note = ""): Promise<Made> => {
      const one = async (sql: string, params: unknown[]) => String((await s.as(t as string, `select ${sql} as v`, params))[0].v);
      const item = await one("public.new_hand_in($1, $2, null, $3)", [c.courseId, c.unitId, title]);
      if (by !== "online") await one("public.save_hand_in($1, $2::jsonb)", [item, JSON.stringify({ submit_by: by, ...(note && { submit_note: note }) })]);
      return { item, given: await one(`public.assign_hand_in($1, $2, now() + interval '${opens}', now() + interval '${due}')`, [item, c.period2]) };
    };
    w = {
      ...c,
      online: await make("Photo homework", "online", "-1 hour", "26 hours"),
      paper: await make("Lab report", "paper", "-1 hour", "27 hours", "In the blue tray by the door"),
      either: await make("Mole worksheet", "either", "-1 hour", "28 hours"),
      inClass: await make("Element presentation", "class", "-1 hour", "29 hours"),
      past: await make("Reading notes", "paper", "-3 days", "-2 hours"),
    };
  } finally {
    await s.close();
  }
});

async function signIn(page: Page, email: string, to = "/") {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
  if (to !== "/") await page.goto(to);
  await settled(page);
}
const shots = process.env.HS_SHOTS;
const look = async (page: Page, name: string) => {
  if (!shots) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/${name}-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
};
/** The word beside a piece of work, wherever its row is. */
const word = (page: Page, title: string) =>
  page.locator("li, tr").filter({ hasText: title }).filter({ has: page.getByTestId("submit-by") }).last().getByTestId("submit-by").filter({ visible: true }).first();

test("1. a student sees how each one is submitted on Home, the class page and Unit work", async ({ page }) => {
  await signIn(page, w.student.email);
  await expect(word(page, "Lab report")).toContainText(/on paper/i);
  await look(page, "student-home");
  await page.getByRole("button", { name: "Calendar", exact: true }).or(page.getByRole("link", { name: "Calendar", exact: true })).or(page.getByRole("radio", { name: "Calendar" })).first().click();
  await expect(page.getByText("On paper").filter({ visible: true }).first()).toBeVisible();
  await look(page, "student-calendar");
  await page.goto(`/classes/${w.courseId}`);
  await settled(page);
  await look(page, "student-class");
  await page.goto(`/classes/${w.courseId}/work`);
  await settled(page);
  for (const [title, says] of [["Photo homework", /online/i], ["Lab report", /on paper/i], ["Mole worksheet", /online or on paper/i], ["Element presentation", /in class/i]] as const) {
    await expect(word(page, title)).toContainText(says);
  }
  await expect(page.locator("li, tr").filter({ hasText: "Reading notes" }).last()).not.toContainText("Missing");
  await look(page, "student-work");
});

test("2. the student's page follows the teacher's choice", async ({ page }) => {
  await signIn(page, w.student.email, `/hand-ins/${w.paper.given}`);
  await expect(page.getByTestId("submit-how")).toContainText("Give your teacher the paper. There’s nothing to upload.");
  await expect(page.getByTestId("submit-note")).toContainText("In the blue tray by the door");
  await expect(page.getByTestId("hand-in-draft")).toHaveCount(0);
  await look(page, "hand-in-paper");
  await page.goto(`/hand-ins/${w.inClass.given}`);
  await expect(page.getByTestId("submit-how")).toContainText("nothing to submit here");
  await expect(page.getByTestId("hand-in-draft")).toHaveCount(0);
  await look(page, "hand-in-class");
  await page.goto(`/hand-ins/${w.either.given}`);
  await expect(page.getByTestId("submit-how")).toContainText("Add photos or files below, or give your teacher the paper.");
  await expect(page.getByTestId("hand-in-draft")).toBeVisible();
  await look(page, "hand-in-either");
  await page.goto(`/hand-ins/${w.online.given}`);
  await expect(page.getByTestId("hand-in-draft")).toBeVisible();
  await expect(page.getByTestId("submit-how")).toHaveCount(0);
  // Past due, and the paper may be with the teacher: not called past due.
  await page.goto(`/hand-ins/${w.past.given}`);
  await expect(page.getByTestId("hand-in-due")).not.toContainText("past due");
});

test("3. Units shows the word, and what's left to check in", async ({ page }) => {
  await signIn(page, w.teacherEmail, `/classes/${w.courseId}/units`);
  const u = unit(page, "Unit 4: Moles");
  await expect(u.getByTestId("submit-by").filter({ visible: true, hasText: "On paper" }).first()).toBeVisible();
  await look(page, "units");
  // The headings stand over their columns, at each width.
  for (const width of [820, 1100, 1280, 1600]) {
    await page.setViewportSize({ width, height: 800 });
    const head = (await u.getByTestId("column-heads").getByText("Submitted").boundingBox())!;
    const cell = (await u.getByTestId("submit-by").filter({ visible: true, hasText: "On paper" }).first().boundingBox())!;
    expect(Math.abs(head.x - cell.x), `at ${width}`).toBeLessThan(6);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await u.getByTestId("row-to-check-in").first().click();
  await expect(page).toHaveURL(/check-in/);
  await expect(page.getByRole("heading", { name: "Check in papers" })).toBeVisible();
});

test("4. checking in papers: missing only when the teacher says so, and undone", async ({ page }) => {
  await signIn(page, w.teacherEmail, `/classes/${w.courseId}/hand-ins/${w.past.item}/check-in`);
  const row = page.getByTestId("check-in-row").filter({ hasText: w.student.name });
  await expect(page.getByTestId("check-in-count")).toHaveText("0 of 1 in");
  await look(page, "check-in");
  await page.getByTestId("mark-missing").click();
  await acceptConfirm(page, /Mark Kim Park missing/);
  await expect(row).toContainText("Missing");
  await expect(page.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await look(page, "check-in-missing");
  await page.reload();
  await expect(row).toContainText("Missing");
  await row.getByTestId("not-missing").click();
  await expect(row).not.toContainText("Missing");
  await row.getByRole("checkbox").check();
  await expect(page.getByTestId("check-in-count")).toHaveText("1 of 1 in");
  await expect(page.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
  await page.reload();
  await expect(row.getByRole("checkbox")).toBeChecked();
  await page.goto(`/classes/${w.courseId}/hand-ins/${w.past.item}?tab=results`);
  await expect(page.getByTestId("hand-in-result-row")).toContainText("Checked in");
  await look(page, "results");
  // It's in and has no score: Needs grading lists it, and its scores are typed in Grades.
  await page.goto("/");
  await settled(page);
  const waits = page.getByTestId("to-grade-item").filter({ hasText: "Reading notes" });
  await expect(waits).toHaveCount(1);
  await expect(waits.getByRole("link", { name: "Grade Reading notes" })).toHaveCount(0);
  await look(page, "home-needs-grading");
  await waits.getByRole("link", { name: "Type scores for Reading notes, 1 paper waiting" }).click();
  await expect(page).toHaveURL(/\/grades\?.*to_grade/);
  await expect(page.getByText("Reading notes").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Lab report").filter({ visible: true })).toHaveCount(0);
  await look(page, "grades-needs-grading");
  // Not due yet: nobody can be marked missing.
  await page.goto(`/classes/${w.courseId}/hand-ins/${w.paper.item}/check-in`);
  await expect(page.getByTestId("mark-missing")).toBeDisabled();
  // Checked in: the student sees it.
  await signIn(page, w.student.email, `/hand-ins/${w.past.given}`);
  await expect(page.getByTestId("submit-how")).toContainText("Your teacher has your paper");
  await look(page, "hand-in-checked");
});

test("5. choosing it in Settings: a draft saves by itself; open work waits for Save changes", async ({ page }) => {
  await signIn(page, w.teacherEmail, `/classes/${w.courseId}/hand-ins/${w.online.item}?tab=settings`);
  const choice = page.getByTestId("hand-in-submit-by");
  await expect(choice.getByRole("radio", { name: /^Online/ })).toBeChecked();
  await expect(page.getByTestId("hand-in-file-types")).toBeVisible();
  await choice.getByRole("radio", { name: /^On paper/ }).check();
  await expect(page.getByTestId("hand-in-file-types")).toHaveCount(0);
  await page.getByTestId("hand-in-submit-note").fill("On my desk");
  await expect(page.getByTestId("save-bar")).toBeVisible();
  await look(page, "settings");
  await page.getByTestId("save-changes").click();
  await expect(page.getByTestId("saved-bar")).toBeVisible();
  await expect(page.getByTestId("save-bar")).toHaveCount(0);
  await signIn(page, w.student.email, `/hand-ins/${w.online.given}`);
  await expect(page.getByTestId("submit-note")).toContainText("On my desk");
  await expect(page.getByTestId("hand-in-draft")).toHaveCount(0);
});

test("6. Materials: the column, the filter, and several at once with Undo", async ({ page }) => {
  await signIn(page, w.teacherEmail, `/classes/${w.courseId}/materials`);
  const row = page.locator("tr, li").filter({ hasText: "Mole worksheet" }).last();
  await expect(row).toContainText("Online or on paper");
  await look(page, "materials");
  await page.getByRole("combobox", { name: "Submitted", exact: true }).filter({ visible: true }).selectOption({ label: "In class" });
  await expect(row).toHaveCount(0);
  await expect(page.locator("tr, li").filter({ hasText: "Element presentation" }).last()).toBeVisible();
  await page.getByRole("combobox", { name: "Submitted", exact: true }).filter({ visible: true }).selectOption({ label: "Any way" });
  // Several at once, and back again.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Mole worksheet" }).click();
  await page.getByRole("checkbox", { name: "Select Lab report" }).click();
  await page.getByTestId("submit-them").getByRole("button", { name: "In class" }).click();
  await expect(page.getByTestId("toast")).toContainText("in class");
  await expect(row).toContainText("In class");
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(row).toContainText("Online or on paper");
  await expect(page.locator("tr, li").filter({ hasText: "Lab report" }).last()).toContainText("On paper");
});

test("6b. a score typed in Grades shows on the hand-in's own page; in class, nobody is told about a paper", async ({ page }) => {
  // As a teacher does: from Needs grading to the cell in Grades, then a number and Enter.
  const type = async (title: string, points: string) => {
    const cell = page.getByTestId("grades-row").filter({ hasText: w.student.name }).getByRole("gridcell", { name: new RegExp(`, ${title}:`) });
    await cell.click();
    await page.keyboard.type(points);
    await page.keyboard.press("Enter");
    await expect(cell).toHaveAccessibleName(/entered by you/);
    await expect(page.getByTestId("grades-saved")).toHaveText("✓ Saved");
  };
  // Grades reads itself again a moment after a save. In Safari, leaving by the address right then can come back once.
  const leaveFor = (url: string) => expect(async () => void (await page.goto(url))).toPass({ timeout: 20_000 });
  await signIn(page, w.teacherEmail);
  await page.getByRole("link", { name: /^Type scores for Reading notes/ }).click();
  await settled(page);
  await type("Reading notes", "8/10");
  await leaveFor(`/classes/${w.courseId}/grades`);
  await settled(page);
  await type("Element presentation", "9/10");
  await leaveFor(`/classes/${w.courseId}/hand-ins/${w.past.item}?tab=results`);
  await expect(page.getByTestId("hand-in-score").first()).toHaveText(/^8 \/ 10|^80 \/ 100/);
  await expect(page.getByTestId("hand-in-results-count")).toContainText("all graded");
  await page.goto("/");
  await settled(page);
  await expect(page.getByTestId("to-grade-item").filter({ hasText: "Reading notes" })).toHaveCount(0);
  await look(page, "results-scored");
  // The score says it's in: there's no tick to take off.
  await page.goto(`/classes/${w.courseId}/hand-ins/${w.past.item}/check-in`);
  const row = page.getByTestId("check-in-row").filter({ hasText: w.student.name });
  await expect(row).toContainText("Scored 8");
  await expect(row.getByRole("checkbox")).toBeDisabled();
  await page.goto(`/classes/${w.courseId}/hand-ins/${w.inClass.item}?tab=results`);
  await expect(page.getByTestId("hand-in-results-count")).toHaveText("1 of 1 scored");
  await expect(page.getByTestId("hand-in-result-row")).toContainText("Done in class");
  await look(page, "results-class");
  await signIn(page, w.student.email, `/hand-ins/${w.inClass.given}`);
  await expect(page.getByTestId("submit-how")).toContainText("nothing to submit here");
  await expect(page.getByTestId("submit-how")).not.toContainText("has your paper");
  await page.goto(`/classes/${w.courseId}/work`);
  await settled(page);
  await expect(page.getByText("Handed in on paper", { exact: true })).toHaveCount(1);
  const presentation = page.getByTestId("student-assignment").filter({ hasText: "Element presentation" });
  await expect(presentation).toContainText("Done");
  await expect(presentation).not.toContainText("Handed in");
});

test("6c. a student is told about a typed score, and sees it on the hand-in's page; one not shown yet stays hidden until Show scores", async ({ page }) => {
  await signIn(page, w.student.email);
  const news = page.getByTestId("new-results");
  await expect(news).toContainText("Reading notes");
  await expect(news).toContainText("Element presentation");
  await look(page, "student-new-score");
  await page.goto(`/hand-ins/${w.past.given}`);
  const score = page.getByTestId("paper-score");
  await expect(score).toContainText("80%");
  await expect(score).toContainText("Entered by your teacher");
  await expect(page.getByTestId("submit-how")).toContainText("Your teacher has your paper");
  await expect(page.getByTestId("submit-how")).not.toContainText("once your teacher shares it");
  await look(page, "student-paper-score");

  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = (await Session.open("e2e-submit-manual")) as unknown as Db & { close: () => Promise<void> };
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [w.teacherEmail]);
    await s.as(t as string, "select public.save_hand_in_results_release($1, 'manual')", [w.past.item]);
  } finally {
    await s.close();
  }
  await page.reload();
  await expect(page.getByTestId("submit-how")).toContainText("Your score shows here and in Grades once your teacher shares it.");
  await expect(score).toHaveCount(0);
  await page.goto("/");
  await settled(page);
  await expect(news).toContainText("Element presentation");
  await expect(news).not.toContainText("Reading notes");

  await signIn(page, w.teacherEmail, `/classes/${w.courseId}/hand-ins/${w.past.item}?tab=results`);
  await page.getByTestId("hand-in-show-scores").click();
  await acceptConfirm(page);
  await expect(page.getByTestId("hand-in-released")).toContainText("Scores shown");
  await signIn(page, w.student.email, `/hand-ins/${w.past.given}`);
  await expect(score).toContainText("80%");
});

test("6d. the class Dashboard and the Overview's Key dates say it too", async ({ page }) => {
  await signIn(page, w.teacherEmail, `/classes/${w.courseId}`);
  await expect(page.getByTestId("coming-up").filter({ hasText: "Lab report" })).toContainText("Submit on paper");
  await expect(page.getByTestId("coming-up").filter({ hasText: "Element presentation" })).toContainText("Done in class");
  await look(page, "teacher-dashboard");
  await page.goto(`/classes/${w.courseId}/overview`);
  await expect(page.getByTestId("key-dates").getByTestId("submit-by").first()).toBeVisible();
  await look(page, "teacher-key-dates");
});

test("7. an observer sees it too, and teacher Home says it", async ({ page }) => {
  await signIn(page, w.parent.email);
  await expect(word(page, "Lab report")).toContainText(/on paper/i);
  await expect(page.getByTestId("new-scores")).toContainText("Reading notes");
  await look(page, "observer-home");
  await signIn(page, w.teacherEmail, "/coming-up");
  await expect(page.getByTestId("coming-up-item").filter({ hasText: "Lab report" })).toContainText("Submit on paper");
  await look(page, "coming-up");
  await page.goto("/");
  await settled(page);
  await look(page, "teacher-home");
});
