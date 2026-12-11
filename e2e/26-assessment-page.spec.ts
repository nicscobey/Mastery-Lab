import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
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
//    period doesn't meet, and +1 day on the assigned row.
// The assessments come from e2e/assessment-fixture.mjs (questions written
// in 15-test-builder); these tests change data, so they run in order.
const { chem, bio } = seed;
const [p2, p3] = chem.periods;
const cls = `/classes/${chem.id}`;
const DIR = path.join(__dirname, ".ical");
const PACIFICA = path.join(__dirname, "..", "lib", "test", "fixtures", "school-calendar", "pacifica-christian.ics");

test.describe.configure({ mode: "serial" });
test.use({ timezoneId: "America/Los_Angeles", storageState: authFile("teacher") });

function makeAssessment(courseId: string, title: string, questions: number): { unit: string; test: string } {
  const out = execFileSync("node", [path.join(__dirname, "assessment-fixture.mjs"), courseId, title, String(questions)], { encoding: "utf8" });
  return JSON.parse(out);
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
    await expect(page.getByTestId("assign-button")).toHaveText(labels.length === 1 ? "Assign to 1 period" : `Assign to ${labels.length} periods`, { timeout: 1_000 });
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
    await editor.click();
    await page.keyboard.type("Bring a pencil. ");
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.type("No notes.");
    await editor.blur();
    await expect(settings.getByTestId("instructions-field").getByTestId("saved-check")).toHaveAttribute("data-visible", "true");

    await settings.getByTestId("access-code-switch").check();
    const code = settings.getByTestId("access-code");
    await expect(code).toHaveValue(/^[A-HJ-NP-Z2-9]{6}$/);
    // Letters and digits only, shown in capitals.
    await code.fill("lab-42x");
    await expect(settings).toContainText("Not saved: Use letters and digits only.");
    await code.fill("lab42x");
    await expect(code).toHaveValue("LAB42X");
    await code.blur();

    await settings.getByRole("switch", { name: "Show one question at a time" }).check();
    const back = settings.getByRole("switch", { name: "Students can go back to earlier questions" });
    await expect(back).toBeChecked();
    await back.uncheck();
    await settings.getByTestId("calculator").getByLabel("Scientific").check();
    await expect(settings.getByText("Saved now; students get the calculator in an upcoming update.")).toBeVisible();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

    await page.reload();
    await expect(settings.getByRole("textbox", { name: "Instructions (optional)" })).toContainText("Bring a pencil. No notes.");
    await expect(settings.getByRole("textbox", { name: "Instructions (optional)" }).locator("strong, b")).toHaveText("No notes.");
    await expect(settings.getByTestId("access-code")).toHaveValue("LAB42X");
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
    await expect(page.getByTestId("assign-button")).toHaveText("Assign to 1 period");
    await page.getByTestId("assign-button").click();
    const row = page.getByTestId("test-period-row").filter({ hasText: p2.label });
    await expect(row).toBeVisible();
    periodTestId = (await row.getAttribute("data-period-test-id")) ?? "";
    expect(periodTestId).not.toBe("");
    await expect(row.getByTestId("row-rule")).toHaveText("");

    await row.getByTestId("open-live-view").click();
    await expect(page.getByTestId("live-access-code")).toContainText("LAB42X");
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
    await code.fill("WRONG1");
    await main.getByTestId("start-test").click();
    await expect(main.getByRole("alert")).toHaveText("That access code isn't right.");
    await code.fill("lab42x");
    await main.getByTestId("start-test").click();
    await main.getByTestId("enter-fullscreen").click();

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
    const t = makeAssessment(chem.id, "Bell ringer quiz", 2);
    await page.goto(`${cls}/tests/${t.test}?tab=periods`);
    await closeTour(page);
    const planner = page.getByTestId("assign-planner");
    await expect(planner.getByTestId("no-calendar")).toHaveCount(0);
    await choose(page, [p2.label, p3.label]);
    await planner.getByTestId("quick-fill").getByRole("button", { name: "In class next meeting" }).click();
    // Different days: the dates go to one row per period.
    await expect(planner.getByTestId("same-dates")).not.toBeChecked();
    await expect(planner.getByTestId("plan-row")).toHaveCount(2);
    const row2 = planner.getByTestId("plan-row").filter({ hasText: p2.label });
    const row3 = planner.getByTestId("plan-row").filter({ hasText: p3.label });
    await expect(row2.getByTestId("school-time")).toContainText(/Day B · \w{3}, \w{3} \d{1,2} · 8:00\s?–\s?8:50\sAM/);
    await expect(row3.getByTestId("school-time")).toContainText(/Day A · \w{3}, \w{3} \d{1,2} · 9:55\s?–\s?10:45\sAM/);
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
    await tabs(page).getByRole("tab", { name: /Periods & dates/ }).click();
    await expect(page.getByTestId("periods-tab")).toBeVisible();
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

// A real school's 2026-27 calendar: Day A/B, and Thursdays' Day B bell times differ.
test.describe("A/B days with weekday bell times (Pacifica Christian, 2026-27)", () => {
  test.use({ storageState: authFile("oneTeacher") });
  // The fixture's dates: these tests need January 2027 still ahead.
  test.skip(() => new Date() > new Date("2027-01-11T00:00:00-08:00"), "the 2026-27 fixture is past");

  test.beforeAll(() => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.copyFileSync(PACIFICA, path.join(DIR, "pacifica.ics"));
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

    // Thursday, January 14: Day B, Thursday's times.
    await pick("2027-01-14", "January 2027");
    await expect(row.getByTestId("school-time")).toContainText(/Day B · Thu, Jan 14 · 1:10\s?–\s?2:25\sPM/);
    await expect(row.getByLabel("Opens, Period 4", { exact: true })).toHaveValue("2027-01-14T13:10");
    await expect(row.getByLabel("Due, Period 4", { exact: true })).toHaveValue("2027-01-14T14:25");
    await expect(row.getByTestId("short-class")).toHaveText("Day B: 75 minutes, shorter than the 90-minute time limit");

    // Tuesday, January 12: Day B's usual times.
    await pick("2027-01-12", "January 2027");
    await expect(row.getByTestId("school-time")).toContainText(/Day B · Tue, Jan 12 · 9:25\s?–\s?10:40\sAM/);
    await expect(row.getByLabel("Due, Period 4", { exact: true })).toHaveValue("2027-01-12T10:40");

    // Wednesday, January 13 is an A day: Period 4 meets next on Thursday.
    await pick("2027-01-13", "January 2027");
    await expect(row.getByTestId("fill-note")).toHaveText("Doesn't meet Wed, Jan 13: its next class is Thu, Jan 14.");
    await expect(row.getByLabel("Due, Period 4", { exact: true })).toHaveValue("2027-01-14T14:25");
    await expect(page.getByTestId("assign-summary")).toHaveText("In class on Thu, Jan 14 for Period 4.");

    await page.getByTestId("assign-button").click();
    const assigned = page.getByTestId("test-period-row").filter({ hasText: "Period 4" });
    await expect(assigned.getByTestId("row-rule")).toHaveText("In class · follows the school calendar");
    await expect(assigned.getByLabel("Due, Period 4", { exact: true })).toHaveValue("2027-01-14T14:25");

    // +1 day: the next class (Friday, Day B, the usual times), Opens moving with it.
    await assigned.getByTestId("plus-one-day").click();
    await expect(assigned.getByLabel("Due, Period 4", { exact: true })).toHaveValue("2027-01-15T10:40");
    await expect(assigned.getByLabel("Opens, Period 4", { exact: true })).toHaveValue("2027-01-15T09:25");
    await expect(assigned).toContainText("Day B · Fri, Jan 15");
    await expect(assigned.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
    await page.reload();
    await expect(page.getByTestId("test-period-row").filter({ hasText: "Period 4" }).getByLabel("Due, Period 4", { exact: true })).toHaveValue("2027-01-15T10:40");
    await noMasterWord(page);
  });
});
