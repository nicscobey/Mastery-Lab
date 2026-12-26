import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seedClassOverview } from "./class-overview-seed";
import { localSupabase } from "./local-supabase.mjs";
import { check } from "./look";
import { seed } from "./seed-data";

// School years (docs/school-years-design.md), from the admin making a class to
// a student and their observer looking back at one that has ended, on accounts
// of its own (e2e/school-years-fixture.mjs). Only LAST year is closed: every
// other spec's classes are this year's.
// Most of these sign in two or three times, which alone can pass the usual
// minute on a busy Mac.
test.describe.configure({ mode: "serial", timeout: 120_000 });

type Who = "admin" | "teacher" | "student" | "observer";
type Made = Record<Who, string> & { anaId: string; teacherName: string; className: string; year: string; last: string; oldId: string; newId: string; quizId: string; quizGiven: string; handInId: string };
let made: Made;
test.beforeAll(({ browserName }) => {
  test.setTimeout(120_000);
  made = JSON.parse(execFileSync("node", ["e2e/school-years-fixture.mjs", seed.password, browserName === "webkit" ? "W" : "C"], { encoding: "utf8" }));
});

// While a page loads, what's still arriving is in it twice for a moment, once hidden.
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const shown = (year: string) => year.replace("-", "–");
async function signIn(page: Page, who: Who, email = made[who]) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}

test("the admin makes classes for a teacher, and one with no teacher yet", async ({ page }) => {
  await signIn(page, "admin");
  await page.goto("/admin/classes");
  await page.getByRole("link", { name: "+ New classes" }).click();
  const field = (label: RegExp) => seen(page, "new-classes").getByLabel(label);
  await field(/^Class name, line 1/).fill(`Astronomy ${made.className}`);
  await field(/^Teacher of/).first().selectOption({ label: made.teacherName });
  await field(/^Periods of/).first().fill("6");
  await field(/^Class name, line 2/).fill(`Creative Writing ${made.className}`);
  await field(/^Periods of/).nth(1).fill("7");
  await field(/^Class name, line 3/).fill(`Geology ${made.className}`);
  await field(/^Teacher of/).nth(2).selectOption({ label: made.teacherName });
  await field(/^Periods of/).nth(2).fill("8");
  await page.getByRole("button", { name: "Make 3 classes" }).click();
  await expect(page).toHaveURL(/\/admin\/classes/);
  await expect(seen(page, "planned-class").filter({ hasText: `Creative Writing ${made.className}` })).toBeVisible();
});

test("the teacher finds the new class on Home, copies last year's in, undoes it, and copies one unit", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "teacher");
  const card = seen(page, "new-classes-card");
  await expect(card).toContainText(`You have 3 new classes for ${shown(made.year)}`);
  await card.getByRole("link", { name: `Open ${made.className}`, exact: true }).click();
  await expect(seen(page, "empty-class")).toBeVisible();
  await closeTour(page);
  await seen(page, "empty-class").getByRole("link", { name: "Copy in a past class" }).click();
  await expect(seen(page, "copy-in")).toContainText("Your latest one with this name");
  await page.getByRole("button", { name: "Copy the whole class" }).click();
  const note = seen(page, "copied-note");
  await expect(note).toContainText(`Copied from ${made.className}, ${shown(made.last)}.`);
  await expect(page.getByText("Atoms quiz").first()).toBeVisible();

  await note.getByRole("button", { name: "Undo the copy" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Undo the copy" }).click();
  await expect(seen(page, "empty-class")).toBeVisible();

  await page.goto(`/classes/${made.newId}/copy`);
  await page.getByRole("radio", { name: /Only some units/ }).check();
  await seen(page, "pick-units").getByRole("checkbox", { name: /Unit 1: Atoms/ }).check();
  await page.getByRole("button", { name: "Copy 1 unit" }).click();
  await expect(seen(page, "copied-note")).toBeVisible();
  await expect(page.getByRole("region", { name: "Unit 1: Atoms", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Unit 2: Moles", exact: true })).toHaveCount(0);
});

test("My Classes has every year, and finds a class from any of them", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto("/classes");
  await expect(seen(page, "classes-now")).toContainText(made.className);
  await expect(seen(page, "classes-past")).toContainText(shown(made.last));
  const find = page.getByLabel("Find a class from any year");
  await settled(page);
  await find.fill(made.last.slice(0, 4));
  await expect(seen(page, "classes-past")).toContainText(made.className);
  await find.fill("zzzz");
  await expect(page.getByText("We looked in this year and every past year.")).toBeVisible();
});

test("last year closes: its semesters' grades first, then the year", async ({ page }) => {
  test.setTimeout(120_000);
  const [from, to] = [Number(made.last.slice(0, 4)), Number(made.last.slice(0, 4)) + 1];
  await signIn(page, "admin");
  await page.goto(`/admin/years/dates?year=${made.last}`);
  await expect(seen(page, "admin-semesters")).toBeVisible();
  await settled(page);
  // The other browser's run may have set them.
  const form = seen(page, "admin-semesters");
  if (await form.getByRole("button", { name: "Use these dates" }).isVisible()) {
    for (const [label, day] of [["Semester 1 starts", `${from}-08-20`], ["Semester 1 ends", `${from}-12-19`], ["Semester 2 starts", `${to}-01-05`], ["Semester 2 ends", `${to}-06-12`]] as const) await form.getByLabel(label).first().fill(day);
    await form.getByRole("button", { name: "Use these dates" }).click();
  }
  await expect(seen(page, "semester-status").first()).toContainText("In use.");

  await signIn(page, "teacher");
  for (const semester of [1, 2]) {
    await page.goto(`/classes/${made.oldId}/grades?semester=${semester}`);
    await page.getByRole("button", { name: "My grades are ready" }).click();
    await expect(page.getByText(`You said your Semester ${semester} grades are ready.`)).toBeVisible();
  }

  await signIn(page, "admin");
  await page.goto("/admin/years");
  const year = seen(page, `year-${made.last}`);
  for (const term of ["Semester 1", "Semester 2"]) {
    await year.getByRole("button", { name: `Close ${term}` }).click();
    await seen(page, "close-term").getByRole("button", { name: /^Close \d/ }).click();
    await expect(page.getByTestId("close-term")).toHaveCount(0);
  }
  await year.getByRole("button", { name: `Close ${shown(made.last)}` }).click();
  await seen(page, "close-year").getByRole("button", { name: `Close ${shown(made.last)}` }).click();
  await expect(page.getByTestId("close-year")).toHaveCount(0);
  await expect(seen(page, `past-${made.last}`)).toContainText("Closed");
});

test("the teacher looks at the closed class, copies one thing from it, and asks to change a grade", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`/classes/${made.oldId}`);
  await expect(seen(page, "closed-class-note")).toContainText("Nothing here can change");
  await expect(page.getByRole("button", { name: /^\+ New/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Copy .*Lab report.* into another class/ }).click();
  const into = seen(page, "copy-into");
  await into.getByRole("radio", { name: new RegExp(`^Astronomy ${made.className}`) }).check();
  await into.getByRole("button", { name: "Copy it" }).click();
  await expect(seen(page, "copied-note")).toBeVisible();
  await expect(page.getByText("Lab report").first()).toBeVisible();

  await page.goto(`/classes/${made.oldId}/grades?semester=2`);
  await settled(page);
  await page.getByRole("button", { name: "Ask to change a grade" }).click();
  const ask = seen(page, "ask-to-change");
  await ask.getByLabel("Student").selectOption({ label: "Ana Ortiz" });
  await ask.getByLabel("What should it be?").fill("92");
  await ask.getByLabel("Why?").fill("The lab report was on paper.");
  await ask.getByRole("button", { name: "Ask your admin" }).click();
  await expect(seen(page, "asked-changes")).toContainText("Ana Ortiz");

  await signIn(page, "admin");
  await page.goto("/admin/years");
  const request = seen(page, "update-request").filter({ hasText: made.className });
  await expect(request).toContainText("The lab report was on paper.");
  await request.getByRole("button", { name: "Change the grade" }).click();
  await expect(request).toHaveCount(0);
});

test("the student looks back: scores and grades, no questions until the teacher shows them", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/classes");
  const past = seen(page, "past-class");
  await expect(past).toContainText("Semester 2: 92%");
  await past.getByRole("link").click();
  await expect(seen(page, "class-ended")).toContainText("You can’t hand in or retake anything.");
  await expect(seen(page, "your-grades")).toContainText("Semester 2: 92%");
  await expect(page.locator("body")).not.toContainText("on paper");
  await page.getByRole("link", { name: "Atoms quiz" }).click();
  await expect(seen(page, "questions-put-away")).toBeVisible();
  await expect(page.getByText(/Atoms question \d/)).toHaveCount(0);
  await expect(seen(page, "item-ended")).toContainText("This class has ended.");
  await seen(page, "item-next").click();
  await expect(seen(page, "late-closed")).toContainText("You can’t hand this in any more.");
  await page.goto("/");
  await expect(page.getByText("Lab report")).toHaveCount(0);

  await signIn(page, "teacher");
  await page.goto(`/classes/${made.oldId}/settings`);
  await settled(page);
  await seen(page, "after-close").getByRole("radio", { name: /^Yes/ }).check();
  await expect(seen(page, "after-close")).toContainText("✓ Saved");
  await signIn(page, "student");
  await page.goto(`/tests/${made.quizGiven}`);
  await expect(page.getByText(/Atoms question \d/).first()).toBeVisible();
});

test("the observer sees the same past class", async ({ page }) => {
  await signIn(page, "observer");
  await page.goto(`/family/${made.anaId}`);
  const past = seen(page, "past-classes");
  await expect(past).toContainText("Ana’s past years");
  await past.getByRole("link", { name: made.className }).click();
  await expect(seen(page, "class-ended")).toContainText("Everything Ana did is here to look back at.");
  await expect(seen(page, "class-grade-number")).toHaveText("92%");
  // The graph of grades over time is for classes going on now.
  await expect(page.getByTestId("grades-over-time")).toHaveCount(0);
});

test("every page reads well, on a phone too", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "measured once");
  test.setTimeout(240_000);
  await signIn(page, "teacher");
  await check(page, "years-my-classes", "/classes");
  await check(page, "years-copy-in", `/classes/${made.newId}/copy`);
  await check(page, "years-closed-units", `/classes/${made.oldId}/units`);
  await check(page, "years-closed-grades", `/classes/${made.oldId}/grades`);
  await check(page, "years-closed-settings", `/classes/${made.oldId}/settings`);
  await signIn(page, "student");
  await check(page, "years-student-classes", "/classes");
  await check(page, "years-student-ended", `/classes/${made.oldId}/work`);
  await signIn(page, "observer");
  await check(page, "years-observer", `/family/${made.anaId}`);
  await signIn(page, "admin");
  await check(page, "years-admin-years", "/admin/years");
  await check(page, "years-admin-new-classes", "/admin/classes/new");
  await check(page, "years-admin-classes", "/admin/classes");
});

test("the admin reopens the year, and the class can change again", async ({ page }) => {
  await signIn(page, "admin");
  await page.goto("/admin/years");
  await seen(page, `past-${made.last}`).getByRole("button", { name: "Reopen" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^Reopen/ }).click();
  await expect(seen(page, `year-${made.last}`)).toBeVisible();
  await signIn(page, "teacher");
  await page.goto(`/classes/${made.oldId}/units`);
  await expect(page.getByRole("main").getByTestId("closed-class-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /New/ }).first()).toBeVisible();
});

test("practice, a video and a lab in a class that has ended: to look at, with nothing to start", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  const c = await seedClassOverview(`o95-${browserName}`);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-close-one");
  try {
    const [{ teacher_id: t }] = await s.owner("select teacher_id from public.courses where id = $1", [c.courseId]);
    const [{ id: video }] = await s.as(t, "select public.new_video($1, null, null, $2, $3, $4, $5, null, $6, null, null) as id", [c.courseId, "file", "https://videos.example.org/clip.mp4", null, "Weighing atoms", 120]);
    await s.as(t, "select public.assign_video($1, $2, now() - interval '1 hour', now() + interval '5 days')", [video, c.period2]);
    await s.owner("select private.close_course($1)", [c.courseId]);
  } finally {
    await s.close();
  }
  await signIn(page, "student", c.student.email);
  await page.goto(`/classes/${c.courseId}/work`);
  await expect(seen(page, "class-ended")).toBeVisible();
  await expect(seen(page, "ended-item").filter({ hasText: "Molar mass quiz" })).toContainText("Not taken");
  for (const unit of await page.locator('[data-testid="ended-unit"]:not([open]) > summary').all()) await unit.click();
  const links = page.getByTestId("ended-item").getByRole("link");
  await expect(links.filter({ hasText: "Weighing atoms" })).toHaveCount(1);
  const hrefs = await links.evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href")!))].filter((h) => h.startsWith("/")));
  expect(hrefs.length).toBeGreaterThanOrEqual(5);
  for (const href of hrefs) {
    await page.goto(href);
    // A lab's page has no "Unit work" line at the top, so its own box says it.
    const says = seen(page, href.startsWith("/labs/") ? "late-closed" : "item-ended");
    await expect(says, href).toBeVisible();
    await expect(says, href).toContainText("This class has ended.");
    await expect(page.getByRole("main").getByRole("button", { name: /^(Start|Continue|Submit|Hand in|Practice|Try|Retake|Begin|Enter)/ }), href).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: /^(Start|Continue|Practice|Try|Retake|Begin|Enter)/ }), href).toHaveCount(0);
  }
});
