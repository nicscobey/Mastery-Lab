import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, card, closeTour, settled, unit } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Phase 7: labs in units (docs/redesign-phase-7-plan.md). The teacher adds a
// lab from the catalog to Chemistry's Unit 2, assigns it to Period 2, checks
// the seeded Unit 3 lab (Lena handed it in; its score is signed and stored
// when a report first loads it), Grades and Overview; then Avery (Period 2)
// finds it on Home and Unit work and starts it. These tests change data, so
// they run in this order.
const { chem, earth, students } = seed;
const [p2, p3] = chem.periods;
const cls = `/classes/${chem.id}`;
const LAB = "Acid–base titration";
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: true });

/** A lab's row in a unit on the Units tab. */
const labRow = (page: Page, unitTitle: string) =>
  unit(page, unitTitle).locator("li").filter({ has: page.getByRole("link", { name: LAB, exact: true }) });

/** No form of "master" on the page (CLAUDE.md wording rule). */
async function noMasterWord(page: Page) {
  await expect(page.locator("body")).not.toContainText(/master/i);
}

/** A date three days from now, for a datetime-local field. */
function inThreeDays() {
  const d = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  d.setHours(15, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T15:00`;
}

test.describe.configure({ mode: "serial" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("Units tab: the Labs filter, the lab picker, adding a lab and moving it", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await expect(unit(page, "Unit 3: Gases")).toContainText("1 lab");
    await unit(page, "Unit 3: Gases").locator("button[aria-expanded]").first().click();
    await expect(labRow(page, "Unit 3: Gases")).toContainText("Lab");
    await expect(labRow(page, "Unit 3: Gases")).toContainText("P3");

    const show = page.getByRole("group", { name: "Show" });
    await show.getByRole("button", { name: "Labs", exact: true }).click();
    await expect(unit(page, "Unit 3: Gases").getByRole("link", { name: LAB, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Moles practice", exact: true })).toHaveCount(0);
    await show.getByRole("button", { name: "All", exact: true }).click();

    // + Add to unit → Lab here: the catalog for the class's subject.
    await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
    await page.getByRole("button", { name: /^Lab here/ }).click();
    const picker = page.getByTestId("lab-picker");
    await expect(picker).toContainText("STEMwise labs for Chemistry.");
    const cards = picker.getByTestId("lab-picker-card");
    await expect(cards.first()).toBeVisible();
    const titration = cards.filter({ hasText: LAB });
    await expect(titration.getByRole("link", { name: "Preview" })).toHaveAttribute("href", /\/labs\/titration\/lab\?.*preview=1/);
    await expect(titration.getByRole("link", { name: "Preview" })).toHaveAttribute("target", "_blank");
    await picker.getByTestId("lab-picker-show-all").check();
    await expect(picker).toContainText("Every STEMwise lab.");
    await picker.getByTestId("lab-picker-show-all").uncheck();
    await noMasterWord(page);
    await shot(page, "18-lab-picker");

    await titration.getByTestId("lab-picker-add").click();
    await expect(picker).toBeHidden();
    const added = labRow(page, "Unit 2: Moles");
    await expect(added).toContainText("Hidden from students");

    // It moves like practice: last in the unit, then up one.
    const titles = () =>
      unit(page, "Unit 2: Moles").locator('li a[href*="/practice/"], li a[href*="/labs/"]').allTextContents();
    expect((await titles()).at(-1)).toBe(LAB);
    await unit(page, "Unit 2: Moles").getByRole("button", { name: `Move ${LAB} up`, exact: true }).click();
    await expect.poll(async () => (await titles()).indexOf(LAB)).toBeLessThan((await titles()).length - 1);
    await settled(page);
    await shot(page, "19-units-with-labs");
  });

  test("the lab's page: assign to Period 2, graded, with a due date", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await labRow(page, "Unit 2: Moles").getByRole("link", { name: LAB, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LAB);
    await expect(page.getByTestId("lab-preview")).toHaveAttribute("href", /preview=1/);
    await expect(page.getByRole("button", { name: "Remove from class" })).toBeVisible();

    const form = page.getByTestId("lab-assign-form");
    // No period starts checked; this one is for Period 2 only.
    for (const box of await form.getByRole("checkbox").all()) await expect(box).not.toBeChecked();
    await form.getByRole("checkbox", { name: p2.label, exact: true }).check();
    // Score, Completion or Not graded (lab MVP): Score by default.
    const grading = form.getByTestId("lab-grading");
    await expect(grading.getByRole("radio")).toHaveCount(3);
    await expect(grading.getByRole("radio", { name: /^Score/ })).toBeChecked();
    await form.getByLabel("Due", { exact: true }).fill(inThreeDays());
    await form.getByRole("button", { name: `Open to ${p2.label} now` }).click();
    await acceptConfirm(page, `Open to ${p2.label} now? Students can start right away.`);

    const row = page.getByTestId("lab-period-row").filter({ hasText: p2.label });
    await expect(row).toContainText("Graded on the score");
    await expect(row).toContainText("due");
    await expect(page.getByTestId("lab-period-row").filter({ hasText: p3.label })).toContainText("Not assigned yet");
    await settled(page);
    await noMasterWord(page);
    await shot(page, "20-lab-page");
  });

  test("results: Lena's report is scored when it first loads; Grades shows the lab as a percent", async ({ page }) => {
    // Lena's attempt was handed in without a stored score (as when signing
    // fails at hand-in): "Handed in · score pending". Loading its report
    // signs and stores it.
    await page.goto(`${cls}/labs/${chem.labs.gasLab}?period=${p3.id}`);
    const waiting = page.getByTestId("lab-result-row").filter({ hasText: students.lena.name });
    await expect(waiting).toContainText("Handed in · score pending");
    await waiting.getByRole("link", { name: "View report" }).click();
    await expect(page).toHaveURL(new RegExp(`/labs/titration/attempts/${chem.labs.lenaAttempt}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${students.lena.name}: ${LAB}`);
    const back = page.getByTestId("report-back");
    await expect(back).toHaveText(`← ${LAB}`);
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/classes/${chem.id}/labs/${chem.labs.gasLab}\\?period=${p3.id}`));
    const lena = page.getByTestId("lab-result-row").filter({ hasText: students.lena.name });
    await expect(lena).toContainText("Handed in");
    await expect(lena).toContainText(/\d+%/);
    await expect(lena.getByRole("link", { name: "View report" })).toHaveAttribute("href", `/labs/titration/attempts/${chem.labs.lenaAttempt}`);
    await expect(page.getByTestId("lab-result-row").filter({ hasText: students.riley.name })).toContainText("Not started");
    await settled(page);
    await shot(page, "21-lab-results");

    await page.goto(`${cls}/grades?period=${p3.id}&unit=all`);
    const headers = page.getByTestId("grades-column");
    const names = await headers.allTextContents();
    const index = names.findIndex((n) => n.includes(LAB));
    expect(index).toBeGreaterThanOrEqual(0);
    await expect(headers.nth(index)).toContainText("Lab");
    const lenaRow = page.getByTestId("grades-row").filter({ has: page.getByRole("rowheader", { name: students.lena.name, exact: true }) });
    await expect(lenaRow.getByTestId("grades-cell").nth(index)).toHaveText(/\d+%/);
    await settled(page);
    await lenaRow.getByTestId("grades-cell").nth(index).click();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("grade-panel").getByRole("link", { name: /^Open .* work$/ })).toHaveAttribute("href", /\/labs\/titration\/attempts\//);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "22-grades-with-a-lab");
  });

  test("Assign now: add a lab and assign it in one step; a period that can't have it is named, and the lab stays", async ({ page, context }) => {
    // A new period, archived while the picker is open, so assigning to it fails.
    const extra = `Period 9 ${Date.now().toString(36).slice(-5)}`;
    const periods = await context.newPage();
    await periods.goto(`${cls}/periods`);
    await periods.getByLabel("New period").fill(extra);
    await periods.getByRole("button", { name: "Add period" }).click();
    await expect(periods.getByText("Period added.")).toBeVisible();

    await page.goto(`${cls}/units`);
    await closeTour(page);
    await unit(page, "Unit 1: Atoms").getByText("+ Add to unit").click();
    await page.getByRole("button", { name: /^Lab here/ }).click();
    const picker = page.getByTestId("lab-picker");
    const add = picker.getByTestId("lab-picker-card").filter({ hasText: LAB }).getByTestId("lab-picker-add");
    await expect(add).toHaveText("Add to Unit 1: Atoms");
    await picker.getByTestId("assign-now-toggle").check();
    const assign = picker.getByTestId("assign-now");
    await expect(add).toHaveText("Choose periods");
    await expect(add).toBeDisabled();
    await expect(assign.getByRole("radio", { name: /^Score/ })).toBeChecked();
    // Not Period 2: the student tests below expect one lab there.
    for (const box of await assign.getByRole("checkbox", { name: /^Period/ }).all()) {
      await expect(box).not.toBeChecked();
      await box.check();
    }
    await assign.getByRole("checkbox", { name: p2.label, exact: true }).uncheck();
    await expect(assign.getByTestId("missing-due")).toHaveText("No due date is set.");
    await assign.getByLabel("Due", { exact: true }).fill(inThreeDays());
    await expect(add).toHaveText(/^Add, then open to .+ now$/);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "27-lab-picker-assign-now");

    await card(periods, /^Periods$/).getByRole("listitem", { name: extra }).getByRole("button", { name: "Archive" }).click();
    await acceptConfirm(periods, new RegExp(`^Archive ${extra}\\?`));
    await expect(card(periods, "Archived periods").getByRole("listitem", { name: extra })).toBeVisible();
    await periods.close();

    await add.click();
    await acceptConfirm(page);
    const result = picker.getByTestId("lab-picker-error");
    await expect(result).toContainText(`${LAB} was added.`);
    await expect(result).toContainText(`Not assigned: ${extra}:`);
    await picker.getByRole("button", { name: "Close" }).click();
    const closed = unit(page, "Unit 1: Atoms").locator('button[aria-expanded="false"]');
    if (await closed.count()) await closed.first().click();
    await expect(labRow(page, "Unit 1: Atoms")).toContainText(p3.label.replace("Period ", "P"));
  });

  test("Assign a draft practice: no Publish step, it's assigned in one step", async ({ page }) => {
    await page.goto(`/classes/${earth.id}/practice/${earth.practice.rocksQuiz}?tab=periods`);
    await expect(page.getByRole("button", { name: /Publish/ })).toHaveCount(0);
    const form = page.getByTestId("assign-planner");
    const [e1, e4] = earth.periods;
    await form.getByRole("checkbox", { name: e1.label, exact: true }).check();
    await expect(form.getByRole("checkbox", { name: e4.label, exact: true })).not.toBeChecked();
    await expect(form.getByTestId("graded-note")).toContainText("Graded: Due is required");
    await form.getByLabel(`Due, ${e1.label}`).fill(inThreeDays());
    await settled(page);
    await noMasterWord(page);
    await shot(page, "28-publish-and-assign");
    await form.getByTestId("assign-button").click();
    await acceptConfirm(page);

    await expect(page.getByTestId("practice-status")).toHaveText("Assigned · 1 period");
    const rows = page.getByTestId("progress-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(e1.label);
    await expect(rows.first()).toContainText("Graded");
  });

  test("Overview: the lab is coming up", async ({ page }) => {
    await page.goto(cls);
    await closeTour(page);
    await expect(page.getByTestId("coming-up").filter({ hasText: LAB }).first()).toBeVisible();
    await settled(page);
    await shot(page, "23-overview-with-a-lab");
  });

  test("the teacher Labs page is retired: Labs isn't in the sidebar, /labs goes to My Classes", async ({ page }) => {
    await page.goto(`${cls}/units`);
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByText("My Classes", { exact: true })).toBeVisible();
    await expect(nav.getByText("Labs", { exact: true })).toHaveCount(0);
    await page.goto("/labs");
    await expect(page).toHaveURL(/\/classes\?choose=lab$/);
    await expect(page.getByRole("status")).toHaveText("Labs are in each class now. Open a class, then + New → Lab.");
    // The lab's own page still previews it.
    await page.goto("/labs/titration");
    await expect(page.getByTestId("lab-preview")).toHaveAttribute("href", /preview=1/);
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("Home and Unit work list the assigned lab; its page is guided only", async ({ page }) => {
    await page.goto("/");
    await closeTour(page);
    const row = page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: LAB, exact: true }) });
    await expect(row).toHaveAttribute("data-kind", "lab");
    await expect(row).toContainText(`${chem.name} · Graded · Due`);
    await expect(row).toContainText("Not started");
    await expect(row.getByRole("link", { name: "Start →" })).toHaveAttribute("href", /^\/labs\/titration\?assignment=/);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "24-student-home-with-a-lab");

    await page.goto(`/classes/${chem.id}/work`);
    await closeTour(page);
    const moles = page.getByTestId("student-unit").filter({ hasText: "Unit 2: Moles" });
    await expect(moles.getByRole("link", { name: LAB, exact: true })).toBeVisible();
    await settled(page);
    await shot(page, "25-student-unit-work-with-a-lab");

    await moles.getByRole("link", { name: LAB, exact: true }).click();
    await expect(page).toHaveURL(/\/labs\/titration\?assignment=/);
    const banner = page.getByTestId("lab-assignment-banner");
    await expect(banner).toContainText(`Assignment from ${chem.name} · Graded · due`);
    await expect(page.getByTestId("mode-guided")).toBeVisible();
    await expect(page.getByTestId("mode-free_play")).toHaveCount(0);
    await expect(page.getByTestId("lab-enter")).toHaveAttribute("href", /mode=guided.*assignment=|assignment=.*mode=guided/);
    await expect(page.getByRole("link", { name: `← ${chem.name}` })).toBeVisible();
    await settled(page);
    await noMasterWord(page);
    await shot(page, "26-student-assigned-lab");
  });

  test("starting the assigned lab saves an attempt for it: Resume on Home", async ({ page }) => {
    await page.goto("/");
    await closeTour(page);
    const row = page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: LAB, exact: true }) });
    await row.getByRole("link", { name: "Start →" }).click();
    await page.getByTestId("lab-enter").click();
    await expect(page).toHaveURL(/\/labs\/titration\/lab\?.*assignment=/);
    // Assigned: Guided only. The attempt is made as the student enters.
    await expect(page.getByTestId("enter-free-play")).toHaveCount(0);
    await expect(page.getByTestId("back-to-lab-page")).toHaveAttribute("href", /^\/labs\/titration\?assignment=/);
    await page.getByTestId("enter-lab").click();
    await expect(page.getByTestId("lab-briefing")).toBeHidden({ timeout: 30_000 });
    await expect
      .poll(
        async () => {
          await page.goto("/");
          return page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: LAB, exact: true }) }).textContent();
        },
        { timeout: 30_000, intervals: [2_000] },
      )
      .toContain("Resume");
    const resume = page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: LAB, exact: true }) });
    await expect(resume.getByRole("link", { name: "Resume →" })).toHaveAttribute("href", /\/labs\/titration\/lab\?.*assignment=/);
    await expect(page.getByTestId("continue")).toContainText(LAB);
  });

  test("no lab without an assignment: not in the menu, not on Home, not by typing an address", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("button", { name: "Classes", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
    await expect(page.getByText("Practice on your own")).toHaveCount(0);
    await page.goto("/labs");
    await expect(page).toHaveURL(/\/classes$/);

    // The lab's page says where assigned labs are, and has no way in.
    const notHere = page.getByTestId("lab-not-assigned");
    await page.goto("/labs/titration");
    await expect(notHere).toContainText("Your teacher hasn’t opened this lab for you.");
    await expect(page.getByTestId("lab-enter")).toHaveCount(0);
    await expect(page.getByTestId("lab-resume")).toHaveCount(0);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "27-student-lab-not-assigned");

    // The lab itself goes back there: free play, guided with no assignment,
    // another period's assignment, a teacher's preview, and free play on the
    // assignment that is theirs.
    const mine = await (async () => {
      await page.goto("/");
      const row = page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: LAB, exact: true }) });
      const href = await row.getByRole("link", { name: LAB, exact: true }).getAttribute("href");
      return new URL(href!, "http://x").searchParams.get("assignment")!;
    })();
    for (const query of ["mode=free", "mode=free&new=1", "mode=guided", "", `mode=guided&assignment=${chem.labs.gasLabP3}`, "mode=guided&preview=1"]) {
      await page.goto(`/labs/titration/lab?${query}`);
      await expect(notHere, query).toBeVisible();
      await expect(page).toHaveURL(/\/labs\/titration(\?assignment=.*)?$/);
    }
    await page.goto(`/labs/titration/lab?mode=free&assignment=${mine}`);
    await expect(page.getByTestId("lab-assignment-banner")).toBeVisible();
    await expect(page.getByTestId("mode-free_play")).toHaveCount(0);
  });
});
