import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Dates on assigned work and category weights wait for a click
// (docs/ux-principles.md §5). Practice, hand-ins and videos are in specs 31,
// 52 and 44; this is the assessment page's edge cases, and the weights on the
// class grade's own class (e2e/grade-fixture.mjs).
test.describe.configure({ mode: "serial" });

const { chem } = seed;
const [p2, p3] = chem.periods;
const pad = (n: number) => String(n).padStart(2, "0");
/** A datetime-local value `days` from now. */
const local = (days: number, hour: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
};
const pill = (page: Page) => page.getByTestId("save-status");
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("dates", () => {
  test.use({ storageState: authFile("teacher") });

  test("an assessment's dates wait: Cancel, a problem, leaving, one row at a time, then the click", async ({ page, browserName }) => {
    const made: { test: string } = JSON.parse(
      execFileSync(
        "node",
        [
          path.join(__dirname, "assessment-fixture.mjs"),
          chem.id,
          `Dates wait ${browserName}`,
          "2",
          JSON.stringify({
            periods: [
              { classId: p2.id, opensMinutes: 60 * 24, dueMinutes: 60 * 72, release: "on_submit" },
              { classId: p3.id, opensMinutes: 60 * 24, dueMinutes: 60 * 72, release: "on_submit" },
            ],
          }),
        ],
        { encoding: "utf8" },
      ),
    );
    await page.goto(`/classes/${chem.id}/tests/${made.test}?tab=periods`);
    await closeTour(page);
    const row = page.getByTestId("test-period-row").filter({ hasText: p2.label });
    const other = page.getByTestId("test-period-row").filter({ hasText: p3.label });
    const opens = row.getByLabel(`Opens, ${p2.label}`, { exact: true });
    const due = row.getByLabel(`Due, ${p2.label}`, { exact: true });
    const waiting = row.getByTestId("dates-waiting");
    const was = [await opens.inputValue(), await due.inputValue()];

    // Typed: nothing is saved, and the page says so. Cancel puts it back.
    await due.fill(local(6, 15));
    await expect(waiting).toContainText(`Not changed yet: ${p2.label} is still due`);
    await expect(waiting.getByTestId("confirm-dates")).toHaveText(new RegExp(`^Move ${p2.label} to `));
    await expect(pill(page)).toHaveText("New changes not saved yet");
    await expect(other.getByTestId("dates-waiting")).toHaveCount(0);
    await waiting.getByRole("button", { name: "Cancel" }).click();
    await expect(due).toHaveValue(was[1]);
    await expect(waiting).toHaveCount(0);
    // Typed back by hand is no change either.
    await due.fill(local(6, 15));
    await due.fill(was[1]);
    await expect(waiting).toHaveCount(0);

    // A problem holds the button.
    await due.fill(local(0, 1));
    await expect(waiting).toContainText("It must be due after it opens.");
    await expect(waiting.getByTestId("confirm-dates")).toBeDisabled();

    // Leaving asks first; the dates were never sent.
    const asked = page.waitForEvent("dialog").then((d) => d.accept());
    await page.reload();
    await asked;
    await expect(due).toHaveValue(was[1]);

    // So does a link inside the app: Keep editing stays, Leave lets the change go.
    await due.fill(local(6, 15));
    const units = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").first();
    await units.click();
    await expect(page.getByTestId("confirm")).toContainText("Leave without saving?");
    await page.getByTestId("confirm-cancel").click();
    await expect(due).toHaveValue(local(6, 15));
    await units.click();
    await page.getByTestId("confirm-yes").click();
    await expect(page).not.toHaveURL(/\/tests\//);
    // The page itself, not only its address: WebKit stops a goto that comes while it's still arriving.
    await expect(page.getByRole("navigation", { name: "Class" })).toBeVisible();
    await page.goto(`/classes/${chem.id}/tests/${made.test}?tab=periods`);
    await expect(due).toHaveValue(was[1]);

    // A setting of the same period saves at once, without the dates that wait.
    await due.fill(local(6, 15));
    await row.getByTestId("period-settings-button").click();
    await row.getByRole("radio", { name: "When you release them" }).check();
    await expect(row.getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
    await expect(waiting).toBeVisible();
    await row.getByRole("button", { name: "Done" }).click();
    const again = page.waitForEvent("dialog").then((d) => d.accept());
    await page.reload();
    await again;
    await expect(row.getByTestId("row-results")).toContainText("Results: when you release them");
    await expect(due).toHaveValue(was[1]);

    // An opening time that has passed says what the click does. On a phone, too.
    await page.setViewportSize({ width: 375, height: 812 });
    await settled(page);
    await opens.fill(local(-1, 8));
    await expect(waiting).toContainText("Students can start right away. After that, its dates can only move later.");
    await expect(waiting.getByTestId("confirm-dates")).toHaveText(`Open ${p2.label} now`);
    await noSideways(page);
    await waiting.getByRole("button", { name: "Cancel" }).click();

    await due.fill(local(6, 15));
    await waiting.getByTestId("confirm-dates").click();
    await expect(waiting).toHaveCount(0);
    await expect(pill(page)).toHaveAttribute("data-state", "saved");
    await page.reload();
    await expect(due).toHaveValue(local(6, 15));
    await expect(opens).toHaveValue(was[0]);
    await expect(page.locator("body")).not.toContainText(/master/i);
  });
});

test("category weights: grades keep the old ones until the click, for the teacher and the student", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const made: { teacher: string; student: string; courseId: string } = JSON.parse(
    execFileSync("node", ["e2e/grade-fixture.mjs", seed.password], { encoding: "utf8" }),
  );
  const signIn = async (p: Page, email: string) => {
    await p.goto("/login");
    await p.getByLabel("Email").fill(email);
    await p.getByLabel("Password").fill(seed.password);
    await p.locator('form button[type="submit"]').click();
    await p.waitForURL((url) => !url.pathname.startsWith("/login"));
    await closeTour(p);
  };
  const grade = page.getByTestId("grades-row").filter({ hasText: "Ana Ortiz" }).getByTestId("class-grade");
  const settings = `/classes/${made.courseId}/settings`;
  const grades = `/classes/${made.courseId}/grades?unit=all`;
  const waiting = page.getByTestId("weights-waiting");
  await signIn(page, made.teacher);
  await page.goto(grades);
  await closeTour(page);
  // Practice 100% at 40, Tests 75% at 60.
  await expect(grade).toContainText("85%");

  await page.goto(settings);
  await page.getByLabel("Practice weight, percent").fill("80");
  await page.getByLabel("Tests weight, percent").fill("20");
  await expect(waiting).toContainText(/The new ones would change [12] students?(’s|’) grades?\./);
  await expect(waiting.getByRole("button", { name: "Use these weights" })).toBeEnabled();
  // The browser going first (a crash, a closed tab) keeps them; nothing has changed for anyone.
  page.once("dialog", (d) => void d.accept());
  await page.goto(grades);
  await expect(grade).toContainText("85%");
  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, made.student);
  await student.goto(`/classes/${made.courseId}/grades`);
  await expect(student.getByTestId("class-grade-number")).toHaveText("85%");

  // Still waiting when the teacher comes back, at phone width as well.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(settings);
  await expect(page.getByLabel("Practice weight, percent")).toHaveValue("80");
  await expect(waiting).toContainText("Grades still use the old weights");
  await noSideways(page);
  // Leaving through the app without them lets them go.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "Units" }).click();
  await page.getByTestId("confirm-yes").click();
  await expect(page).toHaveURL(/\/units/);
  await expect(page.getByPlaceholder("Find anything in this class").filter({ visible: true })).toBeVisible();
  await page.goto(settings);
  await expect(page.getByLabel("Practice weight, percent")).toHaveValue("40");
  await expect(waiting).toHaveCount(0);
  await page.getByLabel("Practice weight, percent").fill("80");
  await page.getByLabel("Tests weight, percent").fill("20");
  await waiting.getByRole("button", { name: "Use these weights" }).click();
  await expect(page.getByTestId("toast")).toContainText(/Grades use the new weights\. [12] grades? changed\./);
  await expect(waiting).toHaveCount(0);
  await page.goto(grades);
  await expect(grade).toContainText("95%");
  await student.reload();
  await expect(student.getByTestId("class-grade-number")).toHaveText("95%");
  await theirs.close();
});
