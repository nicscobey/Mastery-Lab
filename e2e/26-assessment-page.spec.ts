import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { schoolYearOf, todayIn } from "../lib/school-calendar";
import { schoolYearFeed } from "../lib/test/fixtures/school-calendar/make-feed.mjs";
import { acceptConfirm, closeTour, resultsRow } from "./helpers";
import { authFile, seed } from "./seed-data";

// The assessment page's new settings and Periods & dates with a school
// calendar (docs/one-page-builder-design.md §4.2, §5; step 3 and 4 of §16).
// 1. The main teacher (Chemistry's calendar from 23-school-calendar: Period 2
//    meets on B days, Period 3 on A days): instructions, an access code and
//    one question at a time without going back, then the student's side.
// 2. Quick fill from that calendar: In class next meeting, Take-home, each
//    period its own day.
// 3. A real school's calendar (lib/test/fixtures/school-calendar/
//    pacifica-christian.ics, 2026-27) for the one-class teacher: A/B days,
//    Day B with different bell times on Thursdays, "In class on…" a day the
//    period doesn't meet, and +1 day on the assigned row. Its week of
//    January 11–15, 2027 is moved by whole weeks to start at least 3 days
//    from today (no move until then), so the tests run any day of any year:
//    see pacificaShift.
// 4. Lock after wrong codes: the student locked out, the teacher's "Let them
//    try again" (live view, Results), the course default.
// 5. Stored instructions with a script, onerror= and a javascript: link
//    render safely; no Due: open until Close now.
// The assessments come from e2e/assessment-fixture.mjs (questions written
// in 15-test-builder); these tests change data, so they run in order.
const { chem, bio } = seed;
// The school days of Chemistry's calendar (as 23-school-calendar writes it).
const calendarStart = Number(schoolYearOf(new Date()).slice(0, 4));
const calendarDays = schoolYearFeed(calendarStart, { last: `${calendarStart + 1}-06-30` }).days;
const nextDay = (title: string) => calendarDays.find(([d, t]) => d > todayIn("America/Los_Angeles", new Date()) && t === title)?.[0] ?? null;
const [p2, p3] = chem.periods;
const cls = `/classes/${chem.id}`;
const DIR = path.join(__dirname, ".ical");
const PACIFICA = path.join(__dirname, "..", "lib", "test", "fixtures", "school-calendar", "pacifica-christian.ics");

test.describe.configure({ mode: "serial" });
test.use({ timezoneId: "America/Los_Angeles", storageState: authFile("teacher") });

function makeAssessment(
  courseId: string,
  title: string,
  questions: number,
  options: { rawInstructions?: string; assignClass?: string; accessCode?: string; codeLockAfter?: number } = {},
): { unit: string; test: string; assignment: string | null } {
  const args = [path.join(__dirname, "assessment-fixture.mjs"), courseId, title, String(questions), JSON.stringify(options)];
  return JSON.parse(execFileSync("node", args, { encoding: "utf8" }));
}

// Pacifica's week of Mon, Jan 11 to Fri, Jan 15, 2027 (Day B on Tue, Thu and
// Fri; Day A on Wed). The browser's clock alone can't be frozen for these
// tests: the server reads the calendar for the real school year, courses
// belong to it, and the database decides what has opened with its own clock.
// So the fixture moves instead, by whole weeks (weekdays and bell times stay
// as they are).
const DAY_MS = 86_400_000;
const FIXTURE_MONDAY = Date.UTC(2027, 0, 11);
/** Weeks to move the fixture (0 until early January 2027); null when this school year has no room left before June 30. */
function pacificaShift(now: Date): number | null {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  const today = Date.UTC(y, m - 1, d);
  const weeks = Math.max(0, Math.ceil((today + 3 * DAY_MS - FIXTURE_MONDAY) / (7 * DAY_MS)));
  const friday = FIXTURE_MONDAY + (weeks * 7 + 4) * DAY_MS;
  return friday <= Date.UTC(m >= 7 ? y + 1 : y, 5, 30) ? weeks : null;
}
const SHIFT = pacificaShift(new Date());
/** The fixture's day `jan` of January 2027, moved: "2027-01-14", "Thu, Jan 14", "January 2027". */
function fixtureDay(jan: number) {
  const t = new Date(Date.UTC(2027, 0, jan) + (SHIFT ?? 0) * 7 * DAY_MS);
  return {
    date: t.toISOString().slice(0, 10),
    text: t.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }),
    month: t.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" }),
  };
}
/** The calendar file with every event moved by `weeks` (not the time zone's own rules). */
function shiftedCalendar(text: string, weeks: number): string {
  if (weeks === 0) return text;
  return text.replace(/^((?:DTSTART|DTEND);TZID=[^:\r\n]*:|DTSTAMP:|LAST-MODIFIED:)(\d{4})(\d{2})(\d{2})/gm, (_all, head: string, y: string, mo: string, d: string) => {
    const t = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)) + weeks * 7 * DAY_MS);
    return `${head}${t.toISOString().slice(0, 10).replace(/-/g, "")}`;
  });
}

const tabs = (page: Page) => page.getByRole("tablist", { name: "Assessment" });
const pad = (n: number) => String(n).padStart(2, "0");
/** `days` from now at `hour`:00, for a datetime-local field. */
function local(days: number, hour: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}

/** Only these periods chosen in the planner. */
async function choose(page: Page, labels: string[]) {
  const planner = page.getByTestId("assign-planner");
  await expect(page.getByTestId("assign-button")).toBeVisible();
  await expect(async () => {
    for (const box of await planner.getByTestId("assign-period").all()) {
      const label = (await box.evaluate((el) => el.closest("label")?.textContent ?? "")).trim();
      if (labels.includes(label)) await box.check();
      else await box.uncheck();
    }
    await expect(page.getByTestId("assign-button")).toHaveText(labels.length === 1 ? `Open to ${labels[0]} now` : /^Open to Periods .+ now$/, { timeout: 1_000 });
  }).toPass();
}

async function noMasterWord(page: Page) {
  await expect(page.locator("body")).not.toContainText(/master/i);
}

let accessTest = { unit: "", test: "" };
let periodTestId = "";

test.describe("settings and the student's side", () => {
  test("Settings: instructions, an access code, one at a time without going back, the calculator; saved and kept", async ({ page }) => {
    accessTest = makeAssessment(chem.id, "Access check", 2);
    await page.goto(`${cls}/tests/${accessTest.test}?tab=settings`);
    await closeTour(page);
    const settings = page.getByTestId("assessment-settings");

    const editor = settings.getByRole("textbox", { name: "Instructions (optional)" });
    // Typing only works once the page is awake.
    await expect(editor).toBeEditable();
    await editor.click();
    await page.keyboard.type("Bring a pencil. ");
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.type("No notes.");
    await editor.blur();
    await expect(settings.getByTestId("instructions-field").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");

    await settings.getByTestId("access-code-switch").check();
    const code = settings.getByTestId("access-code");
    await expect(code).toHaveValue(/^[A-HJ-NP-Z2-9]{6}$/);
    // Letters and digits only, kept exactly as typed (the case matters).
    await code.fill("lab-42x");
    await expect(settings).toContainText("Not saved: Use letters and digits only.");
    await code.fill("Lab42x");
    await expect(code).toHaveValue("Lab42x");
    await code.blur();

    // Lock after wrong codes: off by default; 5 when turned on, 3 to 20.
    const lock = settings.getByRole("switch", { name: "Lock after wrong codes" });
    await expect(lock).not.toBeChecked();
    await lock.check();
    await expect(settings.getByTestId("code-lock-count")).toHaveValue("5");
    await settings.getByTestId("code-lock-count").fill("2");
    await expect(settings).toContainText("Not saved: Use 3 to 20.");
    await settings.getByTestId("code-lock-count").fill("8");

    await settings.getByRole("switch", { name: "Show one question at a time" }).check();
    const back = settings.getByRole("switch", { name: "Students can go back to earlier questions" });
    await expect(back).toBeChecked();
    await back.uncheck();
    await settings.getByTestId("calculator").getByLabel("Scientific").check();
    await expect(settings.getByText("Students open it from the top of the page, in its own window.")).toBeVisible();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

    await page.reload();
    await expect(settings.getByRole("textbox", { name: "Instructions (optional)" })).toContainText("Bring a pencil. No notes.");
    await expect(settings.getByRole("textbox", { name: "Instructions (optional)" }).locator("strong, b")).toHaveText("No notes.");
    await expect(settings.getByTestId("access-code")).toHaveValue("Lab42x");
    await expect(settings.getByRole("switch", { name: "Lock after wrong codes" })).toBeChecked();
    await expect(settings.getByTestId("code-lock-count")).toHaveValue("8");
    // Off again for this one: the student below tries wrong codes without a lock.
    await settings.getByRole("switch", { name: "Lock after wrong codes" }).uncheck();
    await expect(settings.getByTestId("code-lock-count")).toHaveCount(0);
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
    await expect(settings.getByRole("switch", { name: "Show one question at a time" })).toBeChecked();
    await expect(settings.getByRole("switch", { name: "Students can go back to earlier questions" })).not.toBeChecked();
    await expect(settings.getByTestId("calculator").getByLabel("Scientific")).toBeChecked();
    await expect(page.getByTestId("defaults-bar")).toContainText("3 settings here are different from your defaults.");
    await noMasterWord(page);
  });

  test("assign to Period 2 now, by hand; the live view shows the access code", async ({ page }) => {
    await page.goto(`${cls}/tests/${accessTest.test}?tab=periods`);
    await choose(page, [p2.label]);
    await page.getByTestId("assign-planner").getByLabel(`Due, ${p2.label}`, { exact: true }).fill(local(3, 15));
    await expect(page.getByTestId("missing-due")).toHaveCount(0);
    await page.getByTestId("assign-button").click();
    await acceptConfirm(page, `Open to ${p2.label} now? Students can start right away.`);
    const row = page.getByTestId("test-period-row").filter({ hasText: p2.label });
    await expect(row).toBeVisible();
    periodTestId = (await row.getAttribute("data-period-test-id")) ?? "";
    expect(periodTestId).not.toBe("");
    await expect(row.getByTestId("row-rule")).toHaveText("");

    await resultsRow(page, p2.label).getByTestId("open-live-view").click();
    await expect(page.getByTestId("live-access-code")).toContainText("Lab42x");
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("the access code to start, the teacher's instructions, then one question at a time without going back", async ({ page }) => {
    await page.goto(`/tests/${periodTestId}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("test-instructions")).toContainText("Bring a pencil. No notes.");
    await expect(main.getByTestId("test-instructions").locator("strong, b")).toHaveText("No notes.");
    await expect(main.getByTestId("one-at-a-time-rule")).toHaveText("You see one question at a time, and you can't go back to a question once you move on.");
    const code = main.getByTestId("student-access-code");
    // The case matters; a wrong code empties the box and puts the cursor back in it (no lock here, so no limit).
    await code.fill("WRONG1");
    await main.getByTestId("start-test").click();
    await expect(main.getByRole("alert")).toHaveText("That access code isn't right.");
    await expect(code).toHaveValue("");
    await expect(code).toBeFocused();
    // Within 2 seconds of a wrong code, a try is refused unchecked, and what was typed stays.
    await code.fill("lab42x");
    await main.getByTestId("start-test").click();
    await expect(main.getByRole("alert")).toHaveText("Wait a moment and try again.");
    await expect(code).toHaveValue("lab42x");
    await expect(code).toBeFocused();
    await page.waitForTimeout(2100); // the rule is about time: nothing on the page to wait for
    await main.getByTestId("start-test").click();
    await expect(main.getByRole("alert")).toHaveText("That access code isn't right.");
    await expect(code).toHaveValue("");
    await page.waitForTimeout(2100);
    await code.fill("Lab42x");
    await main.getByTestId("start-test").click();

    await expect(main.getByTestId("question-position")).toHaveText("Question 1 of 2");
    await expect(main.getByTestId("test-question")).toHaveCount(1);
    await expect(main.getByRole("button", { name: "← Previous" })).toHaveCount(0);
    await expect(main.getByTestId("one-at-a-time")).toContainText(/You can.t go back to earlier questions\./);
    await main.getByTestId("test-question").getByRole("radio").first().check();
    await expect(main.getByTestId("save-status")).toContainText("Saved · 1 of 2 answered");
    await main.getByRole("button", { name: "Next →" }).click();
    await expect(main.getByTestId("question-position")).toHaveText("Question 2 of 2");
    // The map: question 1 is behind, so it can't be opened again.
    const map = main.getByRole("navigation", { name: "Questions" });
    await expect(map.getByRole("button", { name: "Question 1, answered" })).toBeDisabled();
    await expect(map.getByRole("button", { name: "Question 2" })).toHaveAttribute("aria-current", "step");

    // A reload resumes at question 2.
    await page.reload();
    await main.getByTestId("enter-fullscreen").click();
    await expect(main.getByTestId("question-position")).toHaveText("Question 2 of 2");
    await main.getByTestId("test-question").getByRole("radio").first().check();
    await main.getByRole("button", { name: "Review and submit" }).click();
    await main.getByRole("button", { name: "Submit now" }).click();
    await expect(main.getByTestId("test-done")).toBeVisible();
    await noMasterWord(page);
  });
});

test.describe("quick fill from the school calendar", () => {
  test("In class next meeting: Period 2 on a B day and Period 3 on an A day, each at its own time; Take-home; Assign", async ({ page }) => {
    // Chemistry's calendar (23-school-calendar) has school days until June 30: on its last days there may be no A or B day left.
    test.skip(!(nextDay("Day A") && nextDay("Day B")), "No A or B day left after today in this school year (the last days of June)");
    const t = makeAssessment(chem.id, "Bell ringer quiz", 2);
    await page.goto(`${cls}/tests/${t.test}?tab=periods`);
    await closeTour(page);
    const planner = page.getByTestId("assign-planner");
    await expect(planner.getByTestId("no-calendar")).toHaveCount(0);
    await choose(page, [p2.label, p3.label]);
    await planner.getByTestId("quick-fill").getByRole("button", { name: "In class next meeting" }).click();
    // Different days: the dates go to one row per period. The next meeting may be a minimum day
    // ("Day B - Minimum Day"): it keeps its usual day's bell times.
    await expect(planner.getByTestId("same-dates")).not.toBeChecked();
    await expect(planner.getByTestId("plan-row")).toHaveCount(2);
    const row2 = planner.getByTestId("plan-row").filter({ hasText: p2.label });
    const row3 = planner.getByTestId("plan-row").filter({ hasText: p3.label });
    await expect(row2.getByTestId("school-time")).toContainText(/Day B(?: - Minimum Day)? · \w{3}, \w{3} \d{1,2} · 8:00\s?–\s?8:50\sAM/);
    await expect(row3.getByTestId("school-time")).toContainText(/Day A(?: - Minimum Day)? · \w{3}, \w{3} \d{1,2} · 9:55\s?–\s?10:45\sAM/);
    await expect(row2.getByLabel(`Opens, ${p2.label}`, { exact: true })).toHaveValue(/T08:00$/);
    await expect(row2.getByLabel(`Due, ${p2.label}`, { exact: true })).toHaveValue(/T08:50$/);
    await expect(page.getByTestId("assign-summary")).toHaveText("In class on 2 different days (each period's own class).");

    // Take-home: due at the start of each period's next class; it opens when assigned.
    await planner.getByTestId("quick-fill").getByRole("button", { name: "Take-home, due next class" }).click();
    await expect(row2.getByLabel(`Opens, ${p2.label}`, { exact: true })).toHaveValue("");
    await expect(row2.getByLabel(`Due, ${p2.label}`, { exact: true })).toHaveValue(/T08:00$/);
    await expect(row3.getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue(/T09:55$/);
    await expect(page.getByTestId("assign-summary")).toHaveText("Take-home, due at the start of next class for all 2 periods.");

    await planner.getByTestId("quick-fill").getByRole("button", { name: "In class next meeting" }).click();
    await page.getByTestId("assign-button").click();
    const rows = page.getByTestId("test-period-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: p2.label }).getByTestId("row-rule")).toHaveText("In class · follows the school calendar");
    await expect(page.getByTestId("assessment-status")).toHaveText("Assigned · 2 periods");
    await noMasterWord(page);
  });

  test("phone width: Settings and Periods & dates fit", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${cls}/tests/${accessTest.test}?tab=settings`);
    await expect(page.getByTestId("assessment-settings")).toBeVisible();
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await tabs(page).getByRole("tab", { name: /Periods & results/ }).click();
    await expect(page.getByTestId("periods-tab")).toBeVisible();
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("the live view", () => {
  test("the student's wrong access code is in What's happened (never the code)", async ({ page }) => {
    await page.goto(`${cls}/tests/${accessTest.test}?tab=periods`);
    await resultsRow(page, p2.label).getByTestId("open-live-view").click();
    const log = page.getByTestId("live-log");
    await expect(log).toContainText("entered a wrong access code");
    await expect(log).not.toContainText("WRONG1");
  });
});

// Lock after 3 wrong codes (fixture): the student is locked out until the
// teacher lets them try again from the live view; Results shows it too.
let locked = { unit: "", test: "", assignment: null as string | null };

test.describe("lock after wrong codes, student", () => {
  test.use({ storageState: authFile("student") });

  test("3 wrong codes lock the student out, even with the right code; the box empties each time", async ({ page }) => {
    locked = makeAssessment(chem.id, "Locked check", 1, { assignClass: p2.id, accessCode: "Mole42", codeLockAfter: 3 });
    await page.goto(`/tests/${locked.assignment}`);
    const main = page.getByRole("main");
    const code = main.getByTestId("student-access-code");
    for (const [wrong, message] of [
      ["mole42", "That access code isn't right."],
      ["MOLE42", "That access code isn't right."],
      ["Mole41", "Ask your teacher to let you in."],
      ["Mole42", "Ask your teacher to let you in."],
    ]) {
      await code.fill(wrong);
      await main.getByTestId("start-test").click();
      await expect(main.getByRole("alert")).toHaveText(message);
      await expect(code).toHaveValue("");
      await expect(code).toBeFocused();
    }
  });
});

test.describe("lock after wrong codes, teacher", () => {
  test("Results and the live view show who is locked out; Let them try again unlocks them", async ({ page }) => {
    await page.goto(`${cls}/tests/${locked.test}/periods/${p2.id}`);
    const resultRow = page.getByTestId("test-result-row").filter({ has: page.getByTestId("code-locked") });
    await expect(resultRow).toHaveCount(1);
    await expect(resultRow.getByRole("button", { name: /try the access code again/ })).toBeVisible();

    await page.goto(`${cls}/tests/${locked.test}/live`);
    const log = page.getByTestId("live-log");
    await expect(log).toContainText("entered a wrong access code and is locked out");
    const row = page.getByTestId("live-row").filter({ has: page.getByTestId("code-locked") });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: /try the access code again/ }).click();
    await expect(page.getByTestId("code-locked")).toHaveCount(0);
    await expect(log).toContainText("can try the access code again (you let them)");

    await page.goto(`${cls}/tests/${locked.test}/periods/${p2.id}`);
    await expect(page.getByTestId("code-locked")).toHaveCount(0);
  });
});

test.describe("lock after wrong codes, student again", () => {
  test.use({ storageState: authFile("student") });

  test("let in again: the right code starts it", async ({ page }) => {
    await page.goto(`/tests/${locked.assignment}`);
    const main = page.getByRole("main");
    await main.getByTestId("student-access-code").fill("Mole42");
    await main.getByTestId("start-test").click();
    await expect(main.getByTestId("test-question").first()).toBeVisible();
  });
});

test.describe("lock after wrong codes, course default", () => {
  test("Class settings: Lock after wrong access codes for new assessments", async ({ page }) => {
    await page.goto(`${cls}/settings`);
    await closeTour(page);
    const lock = page.getByRole("switch", { name: "Lock after wrong access codes" });
    await expect(lock).not.toBeChecked();
    await lock.check();
    await expect(page.getByTestId("code-lock-count")).toHaveValue("5");
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
    await page.reload();
    await expect(page.getByRole("switch", { name: "Lock after wrong access codes" })).toBeChecked();
    const fresh = makeAssessment(chem.id, "Default lock", 1);
    await page.goto(`${cls}/tests/${fresh.test}?tab=settings`);
    await expect(page.getByRole("switch", { name: "Lock after wrong codes" })).toBeChecked();
    await expect(page.getByTestId("code-lock-count")).toHaveValue("5");
    // Back off, as the other tests expect.
    await page.goto(`${cls}/settings`);
    await page.getByRole("switch", { name: "Lock after wrong access codes" }).uncheck();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  });
});

// Instructions stored with a script, an onerror= and a javascript: link (as
// if saved without the app's cleaning): every page shows them cleaned.
const UNSAFE =
  '<p>Read carefully.</p><script>window.hacked=1</script><img src="x" onerror="window.hacked=2">' +
  '<p><a href="javascript:window.hacked=3">Click me</a></p><p onclick="window.hacked=4">Done</p>';
let unsafe = { unit: "", test: "", assignment: null as string | null };

async function renderedSafely(page: Page, box: ReturnType<Page["getByTestId"]>) {
  await expect(box).toContainText("Read carefully.");
  await expect(box).toContainText("Done");
  await expect(box.locator("script, [onerror], [onclick], [href^='javascript' i]")).toHaveCount(0);
  expect(await box.evaluate((el) => /<script|onerror|onclick|javascript:/i.test(el.innerHTML))).toBe(false);
  const link = box.getByText("Click me");
  if ((await link.count()) > 0) await link.click();
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
}

test.describe("unsafe stored instructions", () => {
  test("Preview and the Settings editor show them cleaned", async ({ page }) => {
    unsafe = makeAssessment(chem.id, "Safe instructions", 1, { rawInstructions: UNSAFE, assignClass: p2.id });
    const dialogs: string[] = [];
    page.on("dialog", (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await page.goto(`${cls}/tests/${unsafe.test}/preview`);
    await renderedSafely(page, page.getByTestId("test-instructions"));
    await page.goto(`${cls}/tests/${unsafe.test}?tab=settings`);
    await closeTour(page);
    await renderedSafely(page, page.getByTestId("assessment-settings").getByRole("textbox", { name: "Instructions (optional)" }));
    expect(dialogs).toEqual([]);
  });
});

test.describe("unsafe stored instructions, student", () => {
  test.use({ storageState: authFile("student") });

  test("the student's start page shows them cleaned", async ({ page }) => {
    await page.goto(`/tests/${unsafe.assignment}`);
    await renderedSafely(page, page.getByRole("main").getByTestId("test-instructions"));
  });
});

test.describe("no due time", () => {
  test("assigned without Due: open until you close it; Close now closes it and sets Due", async ({ page }) => {
    const t = makeAssessment(chem.id, "Open-ended check", 1);
    await page.goto(`${cls}/tests/${t.test}?tab=periods`);
    await closeTour(page);
    await choose(page, [p3.label]);
    await expect(page.getByTestId("assign-summary")).toHaveText(`No due time: open until you close it, for ${p3.label}.`);
    await expect(page.getByTestId("missing-due")).toHaveText("No due date is set.");
    await page.getByTestId("assign-button").click();
    await acceptConfirm(page, `Open to ${p3.label} now? Students can start right away. No due date is set.`);
    const row = page.getByTestId("test-period-row").filter({ hasText: p3.label });
    await expect(row.getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue("");
    await expect(row).toContainText("Open until you close it");
    await page.reload();
    await expect(row.getByLabel(`Due, ${p3.label}`, { exact: true })).toHaveValue("");
    await row.getByRole("button", { name: "Close now" }).click();
    await acceptConfirm(page);
    await expect(row.getByTestId("row-closed")).toHaveText("Closed");
    await expect(row.getByLabel(`Due, ${p3.label}`, { exact: true })).not.toHaveValue("");
    await noMasterWord(page);
  });
});

// A real school's 2026-27 calendar: Day A/B, and Thursdays' Day B bell times differ.
test.describe("A/B days with weekday bell times (Pacifica Christian, 2026-27)", () => {
  test.use({ storageState: authFile("oneTeacher") });
  // Only in the last days of June, when no school week is left this year.
  test.skip(SHIFT === null, "no school week left before June 30");

  test.beforeAll(() => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, "pacifica.ics"), shiftedCalendar(fs.readFileSync(PACIFICA, "utf8"), SHIFT ?? 0));
  });

  const typeRow = (page: Page, title: string) => page.getByTestId("day-type").filter({ has: page.getByText(title, { exact: true }) });

  test("connect the school's calendar; Day A and Day B times, Day B different on Thursdays; link Period 4", async ({ page }) => {
    await page.goto("/profile/school-calendar");
    await page.getByLabel("Calendar ID").fill("fixture-pacifica@test");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByTestId("sync-status")).toContainText("Synced");

    await typeRow(page, "Day A").getByRole("button", { name: "Set times" }).click();
    let editor = page.getByTestId("times-editor");
    await editor.getByText("Paste from the bell schedule").click();
    await editor.getByLabel("Bell schedule to paste").fill("Period 1 8:00 9:15\nPeriod 3 9:25 10:40");
    await editor.getByRole("button", { name: "Fill from paste" }).click();
    await editor.getByRole("button", { name: "Save times" }).click();
    await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");

    await typeRow(page, "Day B").getByRole("button", { name: "Set times" }).click();
    editor = page.getByTestId("times-editor");
    await editor.getByText("Paste from the bell schedule").click();
    await editor.getByLabel("Bell schedule to paste").fill("Period 2 8:00 9:15\nPeriod 4 9:25 10:40");
    await editor.getByRole("button", { name: "Fill from paste" }).click();
    await editor.getByRole("button", { name: "Save times" }).click();
    await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");

    await typeRow(page, "Day B").getByRole("button", { name: "Edit times" }).click();
    editor = page.getByTestId("times-editor");
    await editor.getByRole("button", { name: "+ Different times on…" }).click();
    const set = editor.getByTestId("time-set").last();
    await set.getByLabel("Thursday").check();
    await set.getByText("Paste from the bell schedule").click();
    await set.getByLabel("Bell schedule to paste").fill("Period 2 8:00 9:15\nPeriod 4 1:10 PM 2:25 PM");
    await set.getByRole("button", { name: "Fill from paste" }).click();
    await set.getByRole("button", { name: "Save times" }).click();
    await expect(page.getByTestId("day-types-message")).toHaveText("Times saved.");
    await expect(typeRow(page, "Day B").getByTestId("time-sets-summary")).toContainText("Thu");

    const links = page.getByTestId("link-periods");
    await expect(page.getByLabel(`School period for ${bio.name} Period 4`).getByRole("option", { name: /^Period 4 · Day B/ }).first()).toBeAttached();
    await links.getByRole("button", { name: /as guessed/ }).click();
    await expect(page.getByTestId("link-message")).toContainText(/Linked \d+ period/);
    await expect(page.getByLabel(`School period for ${bio.name} Period 4`).locator("option:checked")).toHaveText(/^Period 4 · Day B/);
  });

  test("In class on…: Thursday's own times, Tuesday's usual ones, and a Wednesday A day goes to the next class; Assign; +1 day", async ({ page }) => {
    const t = makeAssessment(bio.id, "Cells quiz", 2);
    await page.goto(`/classes/${bio.id}/tests/${t.test}?tab=settings`);
    // A 90-minute limit: longer than a 75-minute class.
    await page.getByTestId("assessment-settings").getByLabel("Time limit").fill("90");
    await expect(page.getByTestId("tab-settings-status")).toContainText("90 min");
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
    await tabs(page).getByRole("tab", { name: /Periods & dates/ }).click();
    const planner = page.getByTestId("assign-planner");
    await choose(page, ["Period 4"]);
    const row = planner.getByTestId("plan-row");

    const pick = async (date: string, month: string) => {
      const picker = planner.getByTestId("month-picker");
      if (!(await picker.isVisible())) await planner.getByRole("button", { name: /^In class on…/ }).click();
      for (let i = 0; i < 8 && (await picker.getByText(month, { exact: true }).count()) === 0; i += 1) {
        await picker.getByRole("button", { name: "Next month" }).click();
      }
      await picker.locator(`[data-date="${date}"]`).click();
    };

    const [tue, wed, thu, fri] = [12, 13, 14, 15].map(fixtureDay);
    // Thursday, January 14: Day B, Thursday's times.
    await pick(thu.date, thu.month);
    await expect(row.getByTestId("school-time")).toContainText(new RegExp(`Day B · ${thu.text} · 1:10\\s?–\\s?2:25\\sPM`));
    await expect(row.getByLabel("Opens, Period 4", { exact: true })).toHaveValue(`${thu.date}T13:10`);
    await expect(row.getByLabel("Due, Period 4", { exact: true })).toHaveValue(`${thu.date}T14:25`);
    await expect(row.getByTestId("short-class")).toHaveText("Day B: 75 minutes, shorter than the 90-minute time limit");

    // Tuesday, January 12: Day B's usual times.
    await pick(tue.date, tue.month);
    await expect(row.getByTestId("school-time")).toContainText(new RegExp(`Day B · ${tue.text} · 9:25\\s?–\\s?10:40\\sAM`));
    await expect(row.getByLabel("Due, Period 4", { exact: true })).toHaveValue(`${tue.date}T10:40`);

    // Wednesday, January 13 is an A day: Period 4 meets next on Thursday.
    await pick(wed.date, wed.month);
    await expect(row.getByTestId("fill-note")).toHaveText(`Doesn't meet ${wed.text}: its next class is ${thu.text}.`);
    await expect(row.getByLabel("Due, Period 4", { exact: true })).toHaveValue(`${thu.date}T14:25`);
    await expect(page.getByTestId("assign-summary")).toHaveText(`In class on ${thu.text} for Period 4.`);

    // It opens later, so there's nothing to ask.
    await expect(page.getByTestId("assign-button")).toHaveText(`Open to Period 4 on ${thu.text}`);
    await page.getByTestId("assign-button").click();
    const assigned = page.getByTestId("test-period-row").filter({ hasText: "Period 4" });
    await expect(assigned.getByTestId("row-rule")).toHaveText("In class · follows the school calendar");
    await expect(assigned.getByLabel("Due, Period 4", { exact: true })).toHaveValue(`${thu.date}T14:25`);

    // +1 day: the next class (Friday, Day B, the usual times), Opens moving with it.
    await assigned.getByTestId("plus-one-day").click();
    await expect(assigned.getByLabel("Due, Period 4", { exact: true })).toHaveValue(`${fri.date}T10:40`);
    await expect(assigned.getByLabel("Opens, Period 4", { exact: true })).toHaveValue(`${fri.date}T09:25`);
    await expect(assigned).toContainText(`Day B · ${fri.text}`);
    await assigned.getByRole("button", { name: `Move Period 4 to ${fri.text}` }).click();
    await expect(assigned.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
    await page.reload();
    await expect(page.getByTestId("test-period-row").filter({ hasText: "Period 4" }).getByLabel("Due, Period 4", { exact: true })).toHaveValue(`${fri.date}T10:40`);
    await noMasterWord(page);
  });
});
