import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { localSupabase } from "./local-supabase.mjs";
import { closeTour } from "./helpers";
import { seedObserverSchool, type ObserverSchool } from "./observer-seed";
import { makeLogin } from "./grader-seed";
import { seed } from "./seed-data";

// Attendance and conduct (docs/attendance-conduct-design.md): two boxes on
// Home for a parent or guardian and for the student; attendance alone, with no
// reasons, for a tutor; nothing at all for a student without records. The
// records are made up, by the database's own private.make_up_records.

test.describe.configure({ mode: "serial" });

let f: ObserverSchool;
const people = { guardian: "", tutor: "" };
let tutorId = "";

async function onDatabase<T>(work: (s: { owner: (sql: string, params?: unknown[]) => Promise<Record<string, string>[]>; as: (uid: string, sql: string, params?: unknown[]) => Promise<Record<string, string>[]> }) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-record-${f.tag}`);
  try {
    return await work(s as never);
  } finally {
    await s.close();
  }
}

test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedObserverSchool(`r87-${browserName}`);
  await onDatabase(async (s) => {
    const { createCourse, linkObserver } = await import("../supabase/tests/lib/fixtures.mjs");
    // Two more classes for Kim.
    const [{ teacher_id: teacher, school_year: year }] = await s.owner("select teacher_id, school_year from public.courses where id = $1", [f.courseId]);
    for (const [name, period] of [["World History", "Period 4"], ["Algebra 2", "Period 6"]]) {
      const course = await createCourse(s as never, teacher, name, [period], year);
      await s.as(f.student.id, "select public.join_class($1)", [course.periods[0].code]);
    }
    for (const who of ["guardian", "tutor"] as const) {
      const made = await makeLogin(s as never, `${who}-${f.tag}@mail.test`);
      await s.owner("update public.profiles set display_name = $2 where id = $1", [made.id, who === "guardian" ? "Dana Park" : "Lee Moss"]);
      for (const student of who === "guardian" ? [f.student.id, f.leo.id] : [f.student.id]) {
        await linkObserver(s as never, made.id, student);
        await s.owner("update public.parent_links set relation = $3 where parent_id = $1 and student_id = $2", [made.id, student, who]);
      }
      people[who] = made.email;
      if (who === "tutor") tutorId = made.id;
    }
    // Only a student with "Test" in the name can have made-up records.
    await s.owner("update public.profiles set display_name = 'Kim Test' where id = $1", [f.student.id]);
    await s.owner("select private.make_up_records($1, 'Kim Test')", [f.student.id]);
    await s.owner("update public.profiles set display_name = 'Kim Park' where id = $1", [f.student.id]);
  });
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const box = (page: Page, id: "attendance" | "conduct") => page.getByTestId(id).filter({ visible: true });
const dates = (page: Page) => page.getByTestId("attendance-date").filter({ visible: true });
const reports = (page: Page) => page.getByTestId("conduct-date").filter({ visible: true });
const notFound = (page: Page) => expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
/** Pictures to look at by hand: RECORD_SHOTS=folder. Nothing runs off the side on a phone. */
async function look(page: Page, name: string) {
  const dir = process.env.RECORD_SHOTS;
  const shot = async (n: string) => {
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${n}.png`), fullPage: true });
  };
  await shot(name);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(`${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("1. a parent or guardian: two boxes, each with its own totals, classes and switch", async ({ page }) => {
  await signIn(page, people.guardian);
  const attendance = box(page, "attendance");
  await expect(attendance.getByRole("list", { name: "Totals" }).getByRole("listitem")).toHaveText([/^Absent4 classeson 2 days1 unexcused$/, /^Tardy4 timesLast on /, /^Left class7 times5 bathroom, 1 locker, 1 nurse$/]);
  await expect(attendance.getByRole("row")).toHaveCount(4);
  await expect(attendance).toContainText("Attendance through");
  await expect(attendance).toContainText("These are made-up records, for testing.");
  const conduct = box(page, "conduct");
  await expect(conduct).toContainText("2 reports");
  await expect(conduct.getByRole("row", { name: /Outside class/ })).toContainText("1");
  await expect(conduct).toContainText("None in Kim’s other classes.");
  // Each switch is its own.
  await conduct.getByRole("button", { name: "This week" }).click();
  await expect(conduct.getByRole("button", { name: "This week" })).toHaveAttribute("aria-pressed", "true");
  await expect(attendance.getByRole("button", { name: "This week" })).toHaveAttribute("aria-pressed", "false");
  await expect(attendance).toContainText("5 bathroom, 1 locker, 1 nurse");
  await conduct.getByRole("button", { name: /^This (semester|school year)$/ }).click();

  // Needs a look: the unexcused absence and the new report, never a tardy or a trip.
  const need = page.getByTestId("needs-a-look").filter({ visible: true });
  await expect(need).toContainText("If you know why, tell the school office.");
  await expect(need).toContainText("Conduct report: phone use");
  await expect(need).toContainText("Consequence: Lunch detention");
  await expect(need).not.toContainText(/tardy|bathroom|nurse/i);
  await look(page, "home");
  await need.getByRole("button", { name: /Dismiss Absent from/ }).click();
  await expect(need.getByText("Dismissed (1)")).toBeVisible();
  await need.getByText("Dismissed (1)").click();
  await need.getByRole("button", { name: /Put Absent from .* back/ }).click();
  await expect(page.getByTestId("dismissed-looks")).toHaveCount(0);

  // Leo has no records, so there's no box, not a box of zeros. Kim's strip says the absence, not the conduct.
  const strip = page.getByTestId("student-strip").filter({ visible: true });
  await strip.getByRole("link", { name: /Leo Park/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Leo Park" }).filter({ visible: true })).toBeVisible();
  await expect(box(page, "attendance")).toHaveCount(0);
  await expect(box(page, "conduct")).toHaveCount(0);
  await expect(strip.getByRole("link", { name: /Kim Park/ })).toContainText("1 missing, 1 absence");
  for (const p of ["attendance", "conduct"]) {
    await page.goto(`/family/${f.leo.id}/${p}`);
    await notFound(page);
  }
});

test("2. every date: by kind, by class, with what was missed", async ({ page }) => {
  await signIn(page, people.guardian);
  await box(page, "attendance").getByRole("link", { name: "See every date" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kim’s attendance" })).toBeVisible();
  await expect(dates(page)).toHaveCount(13);
  await expect(dates(page).filter({ hasText: "Absent all day" })).toContainText("Excused: ill");
  await expect(dates(page).filter({ hasText: "Left class: nurse" })).toHaveCount(1);
  await expect(dates(page).filter({ hasText: "Absent all day" }).getByTestId("missed")).toContainText("What Kim missed");
  await look(page, "attendance");
  const show = page.getByRole("group", { name: "Show" }).filter({ visible: true });
  for (const [name, n] of [["Absent", 2], ["Tardy", 4], ["Left", 7], ["All", 13]] as const) {
    await show.getByRole("button", { name, exact: true }).click();
    await expect(dates(page)).toHaveCount(n);
  }
  await page.getByRole("combobox", { name: "Class" }).filter({ visible: true }).selectOption({ label: "World History" });
  await expect(dates(page).first()).toContainText("World History");
  expect(await dates(page).count()).toBeLessThan(13);

  // From a class's row, that class is already picked.
  await page.getByRole("link", { name: "← Kim Park" }).click();
  await box(page, "attendance").getByRole("link", { name: "Algebra 2" }).click();
  await expect(page.getByRole("combobox", { name: "Class" }).filter({ visible: true }).locator("option:checked")).toHaveText("Algebra 2");
  await page.goto("/");
  await box(page, "conduct").getByRole("link", { name: "See every report" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kim’s conduct reports" })).toBeVisible();
  await expect(reports(page)).toHaveCount(2);
  await look(page, "conduct");
  await page.getByRole("combobox", { name: "Class" }).filter({ visible: true }).selectOption({ label: "Outside class" });
  await expect(reports(page)).toHaveText([/Running in the hallway/]);
});

test("2b. the strip never leads to a page that isn't there: that student's Home instead", async ({ page }) => {
  const strip = page.getByTestId("student-strip").filter({ visible: true });
  const choose = async (from: string, name: "Kim" | "Leo", to: string) => {
    await page.goto(from);
    await strip.getByRole("link", { name: new RegExp(`${name} Park`) }).click();
    await expect(page).toHaveURL(new RegExp(`${to}$`));
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toContainText(name);
    await expect(strip).toBeVisible();
  };
  const [kim, leo] = [`/family/${f.student.id}`, `/family/${f.leo.id}`];
  await signIn(page, people.guardian);
  // Leo has no records.
  for (const p of ["attendance", "conduct"]) await choose(`${kim}/${p}`, "Leo", leo);
  // Now Leo has records, and this person is his tutor: attendance, but no conduct page.
  const asLeo = (relation: string) => onDatabase((s) => s.owner("update public.parent_links set relation = $2 where student_id = $1", [f.leo.id, relation]));
  await onDatabase(async (s) => {
    await s.owner("update public.profiles set display_name = 'Leo Test' where id = $1", [f.leo.id]);
    await s.owner("select private.make_up_records($1, 'Leo Test')", [f.leo.id]);
    await s.owner("update public.profiles set display_name = 'Leo Park' where id = $1", [f.leo.id]);
  });
  try {
    await asLeo("tutor");
    await choose(`${kim}/attendance`, "Leo", `${leo}/attendance`);
    await choose(`${leo}/attendance`, "Kim", `${kim}/attendance`);
    await choose(`${kim}/conduct`, "Leo", leo);
    await page.goto(`${leo}/conduct`);
    await notFound(page);
    await asLeo("guardian");
    await choose(`${kim}/conduct`, "Leo", `${leo}/conduct`);
  } finally {
    await asLeo("guardian");
    await onDatabase((s) => s.owner("delete from public.student_records where student_id = $1", [f.leo.id]));
  }
});

test("3. a tutor: attendance to help with, no reasons, and conduct isn't there", async ({ page }) => {
  await signIn(page, people.tutor);
  const attendance = box(page, "attendance");
  await expect(attendance.getByRole("list", { name: "Totals" }).getByRole("listitem").last()).toHaveText(/^Left class7 timesLast on /);
  await expect(box(page, "conduct")).toHaveCount(0);
  await expect(page.getByTestId("needs-a-look").filter({ visible: true })).toContainText("See what the class did that day.");
  await look(page, "tutor-home");
  await attendance.getByRole("link", { name: "See every date" }).click();
  await expect(dates(page)).toHaveCount(13);
  await expect(dates(page).filter({ hasText: "Absent all day" })).toContainText("What Kim missed");
  await look(page, "tutor-attendance");
  expect(await page.locator("main").filter({ visible: true }).innerText()).not.toMatch(/ill\b|nurse|bathroom|locker|doctor|conduct/i);
  // What arrives, not only what shows.
  for (const p of ["/", `/family/${f.student.id}`, `/family/${f.student.id}/attendance`]) {
    const sent = await (await page.request.get(p)).text();
    expect(sent).toContain("Left class");
    expect(sent).not.toMatch(/Phone use|hallway|Lunch detention|Doctor’s|nurse|bathroom/i);
  }
  await page.goto(`/family/${f.student.id}/conduct`);
  await notFound(page);

  // The office says they're a guardian after all: now it's there. And back.
  for (const [relation, n] of [["guardian", 1], ["tutor", 0]] as const) {
    await onDatabase((s) => s.owner("update public.parent_links set relation = $2 where parent_id = $1", [tutorId, relation]));
    await page.goto("/");
    await expect(attendance).toBeVisible();
    await expect(box(page, "conduct")).toHaveCount(n);
  }
});

test("4. the student sees the same boxes; someone else sees nothing", async ({ page }) => {
  await signIn(page, f.student.email);
  await expect(box(page, "attendance")).toContainText("5 bathroom, 1 locker, 1 nurse");
  await expect(box(page, "conduct")).toContainText("None in your other classes.");
  await look(page, "student-home");
  await box(page, "attendance").getByRole("link", { name: "See every date" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My attendance" })).toBeVisible();
  await expect(dates(page).filter({ hasText: "Absent all day" })).toContainText("What you missed");
  await look(page, "student-attendance");
  await page.goto("/conduct");
  await expect(reports(page)).toHaveCount(2);

  await signIn(page, f.leo.email);
  await expect(page.getByRole("heading", { level: 1, name: /Leo/ })).toBeVisible();
  await expect(box(page, "attendance")).toHaveCount(0);
  await page.goto("/attendance");
  await notFound(page);
  for (const email of [f.stranger.email, f.teacherEmail, f.admin.email]) {
    await signIn(page, email);
    for (const p of [`/family/${f.student.id}/attendance`, `/family/${f.student.id}/conduct`, "/attendance"]) {
      await page.goto(p);
      await notFound(page);
    }
  }
});
