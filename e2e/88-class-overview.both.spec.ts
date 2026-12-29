import { expect, test, type Page } from "@playwright/test";
import { seedClassOverview, type ClassOverview } from "./class-overview-seed";
import { closeTour, settled } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";
import { withTriggersOff } from "./triggers-off.mjs";

// The class's Overview (docs/class-overview-design.md): the teacher fills in
// their contact details and a date for each period on their Overview tab; the
// student's first page in the class shows them with the current unit, its key
// dates, what's next and its skills; a linked observer sees the same, read-only.
test.describe.configure({ mode: "serial" });

let c: ClassOverview;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  c = await seedClassOverview(`o88-${browserName}`);
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
/** Period 2's quiz, or its lab, on another day. The app refuses some of these. */
async function moveWork(table: "assessment_assignments" | "lab_assignments", set: string, to: Date) {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-88-move-work");
  try {
    await withTriggersOff(s, [table], () => s.query(`update public.${table} set ${set} where class_id = $1`, [c.period2, to.toISOString()]));
  } finally {
    await s.close();
  }
}
const short = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
async function fits(page: Page) {
  for (const [width, height] of [[375, 800], [812, 375]]) {
    await page.setViewportSize({ width, height });
    await settled(page);
    await noSideways(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("1. the teacher's tab: Dashboard first, then Overview with the unit, its dates and skills filled in", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}`);
  const tabs = page.getByRole("navigation", { name: "Class" });
  await expect(tabs.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/overview$`));
  await expect(page.getByTestId("current-unit")).toContainText("Unit 4: Moles");
  await expect(page.getByTestId("unit-overview")).toHaveText("We count atoms by weighing them.");
  const quiz = page.getByTestId("date-row").filter({ hasText: "Molar mass quiz" });
  await expect(quiz.getByTestId("period-days")).toHaveText(/^Period 2: \w{3}, \w{3} \d+ · Period 3: \w{3}, \w{3} \d+$/);
  await expect(page.getByTestId("objectives").getByRole("listitem")).toHaveText(["Counting moles", "Molar mass"]);
  await expect(page.getByTestId("study")).toContainText("Learning check 4.1");
  await expect(page.getByTestId("class-resources")).toContainText("Course syllabus");
  await fits(page);
});

test("2. contact details save with the button, say so, and refuse what can't be an email or a link", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/overview`);
  const form = page.getByTestId("contact-form");
  await settled(page);
  await expect(form.getByLabel("Email")).toHaveValue(c.teacherEmail);
  await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();
  await form.getByLabel("Room").fill("Room 12");
  await expect(page.getByTestId("contact-state")).toHaveText("Not saved yet");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form.getByLabel("Room")).toHaveValue("");

  await form.getByLabel("Room").fill("Room 12");
  await form.getByLabel("Office hours").fill("Tuesdays at lunch");
  await form.getByLabel("Link to book a time").fill("javascript:alert(1)");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Link to book a time").fill("https://example.com/book");
  await form.getByLabel("Email").fill("not an email");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("isn't an email address");
  await form.getByLabel("Email").fill("rivera@school.example");
  await form.getByTestId("contact-note-box").click();
  await page.keyboard.type("Email is the fastest way to reach me.");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("contact-state")).toContainText("Saved");
  await page.reload();
  await expect(form.getByLabel("Email")).toHaveValue("rivera@school.example");
  await expect(form.getByTestId("contact-note-box")).toContainText("fastest way");
});

test("3. a date for each period: the second is filled in from the school calendar; edit it and delete it", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/overview`);
  await settled(page);
  await page.getByRole("button", { name: "Add a date" }).click();
  const box = page.getByTestId("course-date");
  await box.getByLabel(/What.s happening/).fill("Balloon demo");
  await box.getByLabel(/A short note/).fill("Wear closed-toe shoes");
  await expect(box).toContainText("Period 2 · Day A");
  await box.getByLabel(/^Period 2/).fill(c.dayA);
  await expect(box.getByLabel(/^Period 3/)).toHaveValue(c.dayB);
  await expect(box).toContainText("Filled in: the next day Period 3 meets");
  await box.getByRole("button", { name: "Add to 2 periods" }).click();
  await expect(box).toHaveCount(0);
  const row = page.getByTestId("date-row").filter({ hasText: "Balloon demo" });
  await expect(row).toContainText("Wear closed-toe shoes");
  await expect(row.getByTestId("period-days")).toContainText(short(c.dayB));

  await page.getByRole("button", { name: "Add a date" }).click();
  await box.getByLabel(/What.s happening/).fill("Field trip");
  await box.getByLabel(/^Period 3/).fill(c.dayB);
  await expect(box.getByLabel(/^Period 2/)).not.toHaveValue("");
  await box.getByLabel(/^Period 2/).fill("");
  await box.getByRole("button", { name: "Add to 1 period" }).click();
  await expect(page.getByTestId("date-row").filter({ hasText: "Field trip" }).getByTestId("period-days")).toHaveText(/^Period 3: /);

  await page.getByRole("button", { name: "Edit Balloon demo" }).click();
  await expect(box.getByLabel(/^Period 2/)).toHaveValue(c.dayA);
  await box.getByLabel(/What.s happening/).fill("Hydrogen demo");
  await box.getByRole("button", { name: "Save for 2 periods" }).click();
  await expect(page.getByTestId("date-row").filter({ hasText: "Hydrogen demo" })).toBeVisible();
  await page.getByRole("button", { name: "Add a date" }).click();
  await box.getByLabel(/What.s happening/).fill("Mistake");
  await box.getByLabel(/^Period 2/).fill(c.dayA);
  await box.getByRole("button", { name: /^Add to/ }).click();
  await page.getByRole("button", { name: "Edit Mistake" }).click();
  await box.getByRole("button", { name: "Delete…" }).click();
  await box.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("date-row").filter({ hasText: "Mistake" })).toHaveCount(0);
});

test("4. the student's first page in the class, with only their own period's dates", async ({ page }) => {
  await signIn(page, c.student.email);
  await page.goto(`/classes/${c.courseId}`);
  const tabs = page.getByRole("navigation", { name: "Class" });
  await expect(tabs.getByRole("link")).toHaveText(["Overview", "Unit work", "My skills", "Grades", "Syllabus"]);
  await expect(tabs.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  const unit = page.getByTestId("current-unit");
  await expect(unit).toContainText("We count atoms by weighing them.");
  await expect(unit.getByTestId("unit-standing")).toHaveText("0 of 5 done · Proficient in 0 of 2 skills");

  const dates = page.getByTestId("key-dates");
  await expect(dates.getByTestId("date-row").first()).toContainText("Hydrogen demo");
  await expect(dates.getByTestId("date-row").first().getByTestId("date-tile")).toContainText(short(c.dayA));
  await expect(dates).toContainText("Molar mass quiz");
  await expect(dates).not.toContainText("Field trip");
  await expect(dates).not.toContainText("Period");

  // What's behind comes first, and its button goes straight there.
  const next = page.getByTestId("up-next").getByTestId("date-row");
  await expect(next.first()).toContainText("Moles warm-up");
  await expect(next.first().getByTestId("row-state")).toHaveText("Missing");
  await expect(page.getByTestId("up-next")).not.toContainText("Molar mass quiz");

  await expect(page.getByTestId("objectives").getByRole("listitem")).toHaveText([/Counting moles\s*Developing/, /Molar mass\s*Not started/]);
  await expect(page.getByTestId("study").getByRole("listitem")).toHaveCount(3);
  const teacher = page.getByTestId("teacher-contact");
  await expect(teacher).toContainText("Ms. Rivera");
  await expect(teacher).toContainText("Tuesdays at lunch");
  await expect(teacher.getByRole("link", { name: "Email Ms. Rivera" })).toHaveAttribute("href", "mailto:rivera@school.example");
  await expect(teacher.getByRole("link", { name: /Book a time/ })).toHaveAttribute("href", "https://example.com/book");
  await expect(page.locator("body")).not.toContainText(/master/i);
  await fits(page);
  // All five tabs show on a small phone, with none cut off.
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => tabs.evaluate((nav) => nav.scrollWidth - nav.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole("link", { name: "Unit 4 study guide", exact: true }).click();
  await expect(page.getByTestId("resource-text")).toContainText("Know your molar masses.");
  await page.goto(`/classes/${c.courseId}`);
  await page.getByRole("link", { name: "Open Unit 4" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/work\\?unit=${c.unitId}`));
  await expect(page.getByTestId("student-unit").first()).toHaveAttribute("open", "");
  // The teacher's tab isn't theirs to open.
  await page.goto(`/classes/${c.courseId}/overview`);
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}$`));
});

test("5. a linked observer sees the same class, read-only, with its syllabus and readings", async ({ page }) => {
  await signIn(page, c.parent.email);
  await page.goto(`/family/${c.student.id}`);
  const row = page.getByTestId("family-classes").getByRole("link");
  await expect(row).toContainText("1 missing");
  await expect(row).toContainText("No grade yet");
  // Without a grade yet, a class opens on Overview (87-grades-page has one with a grade).
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/family/${c.student.id}/classes/${c.courseId}$`));
  const all = page.getByTestId("family-class-page");
  await expect(all).toContainText("What Kim sees in this class");
  await expect(page.getByRole("heading", { name: "Kim’s teacher" })).toBeVisible();
  await expect(page.getByTestId("key-dates")).toContainText("Hydrogen demo");
  await expect(page.getByTestId("key-dates")).not.toContainText("Field trip");
  const work = page.getByTestId("family-work");
  await expect(work.getByTestId("date-row").first()).toContainText("Moles warm-up");
  await expect(work.getByTestId("row-state").first()).toHaveText("Missing");
  // Nothing to start, no scores, and never the word "master".
  await expect(all.getByRole("link", { name: /^(Start|Resume|Keep going|Practice)/ })).toHaveCount(0);
  await expect(all).not.toContainText("%");
  await expect(page.locator("body")).not.toContainText(/master/i);
  await fits(page);

  await page.getByTestId("study").getByRole("link", { name: "Open: Unit 4 study guide" }).click();
  await expect(page.getByTestId("family-reading")).toContainText("Know your molar masses.");
  await page.getByTestId("way-back").filter({ visible: true }).click();
  await expect(page.getByTestId("family-work")).toBeVisible();
  await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Syllabus" }).click();
  await expect(page.getByTestId("syllabus-read")).toContainText("Bring a calculator every day.");
});

test("6. someone who isn't linked can't open any of it", async ({ page }) => {
  await signIn(page, c.stranger.email);
  for (const path of ["", "/syllabus"]) {
    await page.goto(`/family/${c.student.id}/classes/${c.courseId}${path}`);
    await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
  }
});

test.describe("in California", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  // 8:30 PM there is already the next day in UTC, which the server and the database keep.
  test("7. a quiz in the evening is on its own day for the student and the observer, not the next one", async ({ page }) => {
    const there = (at: Date, options: Intl.DateTimeFormatOptions) => at.toLocaleString("en-US", { timeZone: "America/Los_Angeles", ...options });
    const opens = new Date(Math.ceil((Date.now() + 48 * 3_600_000) / 3_600_000) * 3_600_000 + 30 * 60_000);
    while (there(opens, { hour: "numeric", hour12: false }) !== "20") opens.setTime(opens.getTime() + 3_600_000);
    const day = there(opens, { month: "short", day: "numeric" });
    expect(day).not.toBe(short(opens.toISOString().slice(0, 10)));
    await moveWork("assessment_assignments", "opens_at = $2, closes_at = $2::timestamptz + interval '50 minutes'", opens);

    for (const [email, path] of [[c.student.email, `/classes/${c.courseId}`], [c.parent.email, `/family/${c.student.id}/classes/${c.courseId}`]]) {
      await page.context().clearCookies();
      await signIn(page, email);
      await page.goto(path);
      const quiz = page.getByTestId("key-dates").getByTestId("date-row").filter({ hasText: "Molar mass quiz" });
      await expect(quiz.getByTestId("date-tile")).toContainText(there(opens, { weekday: "short" }));
      await expect(quiz.getByTestId("date-tile")).toContainText(day);
      await expect(quiz).toContainText("8:30 PM");
    }
  });
});

test.describe("the names in Key dates", () => {
  const LAB = "Acid–base titration";
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);
  const row = (page: Page, name: string) => page.getByTestId("key-dates").getByTestId("date-row").filter({ hasText: name });
  /** Every name opens its own page; the teacher's own date has none. */
  async function opens(page: Page) {
    await expect(row(page, "Hydrogen demo")).toBeVisible();
    await expect(row(page, "Hydrogen demo").getByRole("link")).toHaveCount(0);
    await row(page, "Molar mass quiz").getByRole("link", { name: "Molar mass quiz" }).click();
    await expect(page).toHaveURL(/\/tests\/[^/]+$/);
    // Weeks before it opens: when that is, and nothing of what's on it.
    await expect(page.getByTestId("test-not-open")).toContainText("This quiz opens");
    await expect(page.getByTestId("test-not-open").getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Molar mass quiz");
    await page.goBack();
    await row(page, LAB).getByRole("link", { name: LAB }).click();
    await expect(page).toHaveURL(/\/labs\/titration\?assignment=/);
    await expect(page.getByTestId("lab-assignment-banner")).toBeVisible();
    await page.goBack();
  }

  test("8. a student's open each one's page, on a phone too; an observer's are plain", async ({ page }) => {
    await moveWork("assessment_assignments", "opens_at = $2, closes_at = $2::timestamptz + interval '1 hour'", inDays(20));
    await signIn(page, c.student.email);
    await page.goto(`/classes/${c.courseId}`);
    await opens(page);

    await page.setViewportSize({ width: 375, height: 800 });
    const quiz = row(page, "Molar mass quiz").getByRole("link");
    await expect(quiz).toHaveCSS("text-decoration-line", "underline");
    await quiz.scrollIntoViewIfNeeded();
    // A finger just above the word still opens it.
    const at = (await quiz.boundingBox())!;
    await page.mouse.click(at.x + 20, at.y - 9);
    await expect(page.getByTestId("test-not-open")).toBeVisible();

    // A lab that isn't open yet has no page that would say so.
    await moveWork("lab_assignments", "opens_at = $2", inDays(5));
    await page.goto(`/classes/${c.courseId}`);
    await expect(row(page, LAB)).toBeVisible();
    await expect(row(page, LAB).getByRole("link")).toHaveCount(0);
    await moveWork("lab_assignments", "opens_at = $2", inDays(-1));

    await page.context().clearCookies();
    await signIn(page, c.parent.email);
    await page.goto(`/family/${c.student.id}/classes/${c.courseId}`);
    await expect(row(page, "Molar mass quiz")).toBeVisible();
    await expect(page.getByTestId("key-dates").getByRole("link")).toHaveCount(0);
  });

  test("9. in student view they open too", async ({ page }) => {
    await signIn(page, c.teacherEmail);
    await page.goto(`/classes/${c.courseId}/overview`);
    await closeTour(page);
    await page.getByTestId("see-as-student").click();
    await expect(page.getByTestId("student-view-bar")).toContainText("Period 2");
    await page.goto(`/classes/${c.courseId}`);
    await opens(page);
  });
});
