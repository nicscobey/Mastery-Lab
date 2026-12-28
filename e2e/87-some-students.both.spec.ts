import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { graderDrawn, settled } from "./helpers";
import { screenshotDir, seed } from "./seed-data";

// Work for only some students, and student groups
// (docs/some-students-design.md): who gets it while assigning, taking it away
// and giving it back in Grades, make-ups, groups on the Students tab, teams
// students pick, and one hand-in for a whole group. Its own class
// (e2e/some-students-fixture.mjs), so no other spec sees it.
test.describe.configure({ mode: "serial" });

type Fixture = Record<"teacher" | "courseId" | "p2" | "p3" | "testId" | "testAssignment" | "quizId" | "handInId" | "practiceId" | "labActivity" | "videoId", string> & {
  students: Record<string, { id: string; email: string; name: string }>;
};
let c: Fixture;
let at: string;
test.beforeAll(() => {
  test.setTimeout(120_000);
  c = JSON.parse(execFileSync("node", [path.join(__dirname, "some-students-fixture.mjs"), seed.password], { encoding: "utf8" }));
  at = `/classes/${c.courseId}`;
});

async function signIn(page: Page, who: string) {
  // Leave first: a page still refreshing when its sign-in goes would send itself to /login too.
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(who === "teacher" ? c.teacher : c.students[who].email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
async function fitsPhone(page: Page) {
  await page.setViewportSize({ width: 375, height: 800 });
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
}
const pad = (n: number) => String(n).padStart(2, "0");
/** A datetime-local value `days` from now, at 3 PM. */
const inDays = (days: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T15:00`;
};
const popUp = (page: Page) => page.getByTestId("who-pop-up");
/** Presses the planner's button, and Open now if it asks. */
async function assign(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("assigned-who").first()).toBeVisible();
}

test("a quiz for only the students who missed a test, with a later day for one of them", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/tests/${c.quizId}?tab=periods`);
  await page.getByRole("checkbox", { name: "Period 2" }).check();
  await page.getByRole("button", { name: "Change who gets it in Period 2" }).click();
  await popUp(page).getByRole("button", { name: "Only some students" }).click();
  await expect(page.getByTestId("who-save")).toBeDisabled();
  await page.getByTestId("who-picks").getByRole("button", { name: /^Missed Unit 4 test/ }).click();
  await expect(page.getByTestId("who-sentence")).toContainText("The other 9 won't see it.");
  await fitsPhone(page);
  await page.getByTestId("who-save").click();
  await expect(page.getByTestId("who-cell")).toContainText("Only 3 students");

  await page.getByRole("button", { name: "Different dates for some in Period 2" }).click();
  // Only the ones who get it can have their own dates.
  await expect(popUp(page).getByRole("checkbox")).toHaveCount(3);
  await popUp(page).getByRole("checkbox", { name: "Kim Park" }).check();
  await page.getByTestId("who-save").click();
  await page.getByLabel("Due, Period 2", { exact: true }).fill(inDays(2));
  await page.getByLabel("Due for some in Period 2", { exact: true }).fill(inDays(4));
  await assign(page, "Open to 3 students in Period 2 now");
  await expect(page.getByTestId("assigned-who")).toContainText("Only 3 students");
  await expect(page.getByTestId("assigned-dates")).toContainText("Different dates for 1 student");
  await fitsPhone(page);

  // Kim has it; Ana never sees it.
  await signIn(page, "kim");
  await page.goto(`${at}/work`);
  await expect(page.getByRole("link", { name: /Unit 4 quiz/ }).first()).toBeVisible();
  await signIn(page, "ana");
  await page.goto(`${at}/work`);
  await expect(page.getByRole("link", { name: /Unit 4 test/ }).first()).toBeVisible();
  await expect(page.getByText("Unit 4 quiz")).toHaveCount(0);
});

test("everyone except one, on practice, a lab and a video", async ({ page }) => {
  await signIn(page, "teacher");
  const work = [
    { url: `${at}/practice/${c.practiceId}?tab=periods`, ready: async () => {} },
    {
      url: `${at}/labs/${c.labActivity}`,
      ready: async () => {
        await page.getByRole("radio", { name: /^Not graded/ }).check();
      },
    },
    { url: `${at}/videos/${c.videoId}?tab=periods`, ready: async () => {} },
  ];
  for (const w of work) {
    await page.goto(w.url);
    await page.getByRole("checkbox", { name: "Period 2" }).check();
    await w.ready();
    await page.getByRole("button", { name: "Change who gets it in Period 2" }).click();
    await popUp(page).getByRole("button", { name: "Everyone except…" }).click();
    await popUp(page).getByRole("checkbox", { name: "Sam Lee" }).check();
    await expect(page.getByTestId("who-sentence")).toContainText("and so does anyone who joins Period 2 later");
    await page.getByTestId("who-save").click();
    await assign(page, "Open to 11 students in Period 2 now");
    await expect(page.getByTestId("assigned-who").first()).toContainText("Everyone except 1 · Not Sam Lee");
  }
  // Nobody counts Sam as not started.
  await page.goto(`${at}/videos/${c.videoId}?tab=results`);
  await expect(page.getByTestId("not-given-note")).toHaveText("Not given in Period 2 to Sam Lee.");
  await expect(page.getByTestId("video-count-not_started")).toContainText("11");
  await page.goto(`${at}/practice/${c.practiceId}/periods/${c.p2}`);
  await expect(page.getByTestId("not-given-note")).toHaveText("Not given to Sam Lee.");
  await page.goto(`${at}/labs/${c.labActivity}`);
  await expect(page.getByTestId("not-given-note")).toHaveText("Not given to Sam Lee.");
});

test("Grades: Not given, giving it, and taking it away with Undo", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/grades?period=${c.p2}&unit=all`);
  const row = page.getByRole("row", { name: /Ana Cruz/ });
  const cell = row.locator("[data-not-given]").first();
  await cell.click();
  const panel = page.getByTestId("grade-panel");
  await expect(panel.getByTestId("not-given")).toContainText("Ana wasn’t given this, so it doesn’t count in Ana’s grade.");
  await panel.getByRole("button", { name: "Give it to Ana" }).click();
  await expect(panel.getByTestId("not-given")).toHaveCount(0);
  await expect(page.getByText("Ana Cruz has it now.")).toBeVisible();
  await panel.getByRole("button", { name: "Take it away from Ana" }).click();
  await expect(panel.getByTestId("not-given")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(panel.getByTestId("not-given")).toHaveCount(0);
});

test("a make-up on another day, from the test's results", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/tests/${c.testId}/periods/${c.p2}`);
  await page.getByRole("button", { name: "Make-up for 3 students" }).click();
  const box = page.getByTestId("make-up");
  await expect(box).toContainText("missed Unit 4 test.");
  await box.getByLabel("Due", { exact: true }).fill(inDays(3));
  await expect(page.getByTestId("make-up-go")).toHaveText("Set the new dates for 3 students");
  await page.getByTestId("make-up-go").click();
  await expect(page.getByText("It opens again for 3 students.")).toBeVisible();
  await signIn(page, "leo");
  await page.goto(`${at}/work`);
  await page.getByRole("link", { name: /Unit 4 test/ }).first().click();
  await expect(page.getByRole("button", { name: /^Start/ })).toBeVisible();
});

test("lab tables: mixed with two students kept apart, then moved by hand", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/students`);
  await page.getByRole("link", { name: "Groups", exact: true }).click();
  await page.getByRole("button", { name: "New groups" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Lab tables");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Add a pair" }).click();
  await page.getByLabel("First student").selectOption({ label: "Kim Park" });
  await page.getByLabel("Second student").selectOption({ label: "Leo Martin" });
  await page.getByRole("button", { name: "Keep them apart" }).click();
  await expect(page.getByText("Leo Martin and Kim Park")).toBeVisible();
  await page.getByRole("button", { name: /^Make \d/ }).click();
  await expect(page.getByTestId("mix-draft")).toBeVisible();
  await page.getByRole("button", { name: "Save these groups" }).click();
  await expect(page.getByTestId("mix-draft")).toHaveCount(0);

  await expect(page.getByRole("link", { name: "Print a seating list" })).toBeVisible();
  const table = (name: string) => page.getByRole("region", { name, exact: true });
  const withKim = page.getByRole("region").filter({ has: page.getByRole("button", { name: "Kim Park" }) }).last();
  await expect(withKim.getByRole("button", { name: "Leo Martin" })).toHaveCount(0);
  // Both to Table 1: a teacher can still put them together.
  for (const name of ["Kim Park", "Leo Martin"]) {
    if (await table("Table 1").getByRole("button", { name }).count()) continue;
    await page.getByRole("button", { name }).click();
    await table("Table 1").getByRole("button", { name: `Move ${name.split(" ")[0]} here` }).click();
    await expect(table("Table 1").getByRole("button", { name })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Lab tables" })).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(table("Table 1").getByRole("button", { name: "Kim Park" })).toBeVisible();
  await expect(table("Table 1").getByRole("button", { name: "Leo Martin" })).toBeVisible();
  await fitsPhone(page);

  await signIn(page, "kim");
  await page.goto(at);
  await expect(page.getByTestId("my-groups")).toContainText("Table 1");
  await expect(page.getByTestId("my-groups")).toContainText("Leo Martin");
});

test("a list only the teacher sees, and work for just its students", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/students?view=groups&period=${c.p2}`);
  await page.getByRole("button", { name: "New groups" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Reteach: moles");
  await page.getByText("A list just for me").click();
  await page.getByRole("button", { name: "Make the list" }).click();
  await expect(page.getByRole("heading", { name: "Reteach: moles" })).toBeVisible();
  for (const name of ["Kim Park", "Sam Lee"]) {
    await page.getByLabel("Add a student").selectOption({ label: name });
    await expect(page.getByLabel(`Take ${name} off the list`)).toBeVisible();
  }
  await page.getByRole("button", { name: "Give these 2" }).click();
  await page.getByRole("link", { name: "Set dates for Density report" }).click();
  await expect(page.getByTestId("who-cell")).toContainText("Only 2 students");
  await expect(page.getByTestId("who-cell")).toContainText("Sam Lee and Kim Park");
  await signIn(page, "kim");
  await page.goto(at);
  await expect(page.getByText("Reteach")).toHaveCount(0);
});

test("teams students pick", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/students?view=groups&period=${c.p2}`);
  await page.getByRole("button", { name: "New groups" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Project teams");
  await page.getByText("Teams students pick").click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Last day to pick").fill(inDays(7).slice(0, 10));
  await page.getByRole("button", { name: "Let students pick" }).click();
  await expect(page.getByText("Students are picking").first()).toBeVisible();

  await signIn(page, "kim");
  await page.goto("/");
  await page.getByTestId("pick-team-note").getByRole("link").click();
  await page.getByRole("button", { name: "Start a new team" }).click();
  await page.getByLabel("Name of the new team").fill("Noble Gases");
  await page.getByRole("button", { name: "Start it" }).click();
  await expect(page.getByText("You’re on Noble Gases")).toBeVisible();
  const url = page.url();
  await signIn(page, "ivy");
  await page.goto(url);
  await page.getByRole("button", { name: "Join Noble Gases" }).click();
  await expect(page.getByText("You’re on Noble Gases")).toBeVisible();
  await fitsPhone(page);
});

test("one hand-in for a whole table: one score, changed for one of them, and one who wasn't there", async ({ page }) => {
  await signIn(page, "teacher");
  await page.goto(`${at}/hand-ins/${c.handInId}?tab=settings`);
  await page.getByText("One for each group", { exact: true }).click();
  await page.getByTestId("hand-in-group-set").selectOption({ label: "Lab tables" });
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await page.goto(`${at}/hand-ins/${c.handInId}?tab=periods`);
  await page.getByRole("checkbox", { name: "Period 2" }).check();
  await assign(page, "Open to Period 2 now");
  // Before anyone hands in, Results already says each student's table.
  await page.goto(`${at}/hand-ins/${c.handInId}?tab=results`);
  await expect(page.getByTestId("hand-in-result-row").filter({ hasText: "Kim Park" })).toContainText(/Table \d/);

  await signIn(page, "kim");
  await page.goto(`${at}/work`);
  await page.getByRole("link", { name: /Density report/ }).first().click();
  await expect(page.getByTestId("hand-in-group")).toContainText("Leo");
  const url = page.url();
  await page.getByTestId("file-input").setInputFiles(path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "dim-1.jpg"));
  await page.getByTestId("hand-in-submit").getByText("Hand in 1").waitFor();
  await page.getByTestId("hand-in-submit").click();
  await expect(page.getByTestId("hand-in-receipt")).toBeVisible();
  await signIn(page, "leo");
  await page.goto(url);
  await expect(page.getByTestId("hand-in-receipt")).toBeVisible();

  await signIn(page, "teacher");
  await page.goto(`${at}/hand-ins/${c.handInId}/grade?period=${c.p2}`);
  const scores = page.getByTestId("group-scores");
  await expect(scores).toBeVisible();
  const others = (await scores.getByTestId("group-member").allInnerTexts()).map((t) => t.split("\n")[0]).filter((n) => n !== "Kim Park" && n !== "Leo Martin");
  await graderDrawn(page);
  await page.getByTestId("grader-total").fill("8");
  await page.getByLabel("Change Leo Martin’s score").click();
  await page.getByLabel("Leo Martin’s score", { exact: true }).fill("6");
  await page.getByLabel("Leo Martin’s score", { exact: true }).press("Tab");
  await page.getByLabel(`${others[0]} wasn’t there`).click();
  await expect(page.getByLabel(`Put ${others[0]} back`)).toBeVisible();
  await expect(page.getByTestId("grader-save")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("grader-total")).toHaveValue("8");
  await expect(scores.getByTestId("group-member").filter({ hasText: "Leo Martin" })).toContainText("Has their own score");
  await expect(page.getByLabel("Leo Martin’s score", { exact: true })).toHaveValue("6");
  await expect(page.getByLabel(`Put ${others[0]} back`)).toBeVisible();
  await signIn(page, "leo");
  await page.goto(url);
  await expect(page.getByText(/\b6\s*(of|\/)\s*10/).first()).toBeVisible();
});

test("Close now names the student whose own later date outlasts it, and says how to close it for them", async ({ page }) => {
  const kimCan = async (yes: boolean) => {
    await signIn(page, "kim");
    await page.goto(`${at}/work`);
    await page.getByRole("link", { name: /Unit 4 quiz/ }).first().click();
    await expect(page.getByRole("button", { name: /^Start/ })).toHaveCount(yes ? 1 : 0);
    if (!yes) await expect(page.getByRole("main")).toContainText(/closed/i);
  };
  await signIn(page, "teacher");
  await page.goto(`${at}/tests/${c.quizId}?tab=periods`);
  const row = page.getByTestId("test-period-row").filter({ hasText: "Period 2" });
  await row.getByRole("button", { name: "Close now" }).click();
  const ask = page.getByTestId("confirm");
  await expect(ask).toContainText("Nobody can start it after this, except a student with their own later date:");
  await expect(ask.getByRole("listitem")).toHaveText([/^Kim Park: until \w+, \w+ \d+/]);
  await expect(ask).toContainText("To close it for them too, remove their different dates under Periods & results.");
  await page.screenshot({ path: path.join(screenshotDir, `87-close-now-${test.info().project.name}.png`) });
  await fitsPhone(page);
  await ask.getByTestId("confirm-yes").click();
  await expect(row.getByTestId("row-closed")).toHaveText("Closed");
  await kimCan(true);

  // What the pop-up says to do.
  await signIn(page, "teacher");
  await page.goto(`${at}/tests/${c.quizId}?tab=periods`);
  await row.getByRole("button", { name: "Remove the different dates in Period 2" }).click();
  await expect(page.getByTestId("assigned-dates")).toHaveCount(0);
  await kimCan(false);
});
