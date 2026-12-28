import { expect, test, type Page } from "@playwright/test";
import { addPeriod } from "./add-period";
import { acceptConfirm, card, settled } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 4: the Students tab, one student's page and Manage periods
// (docs/redesign-phase-4-plan.md). The tests change the seeded roster, so
// they run in this order.
const { chem, students } = seed;
const [p2, p3, p5] = chem.periods;
const cls = `/classes/${chem.id}`;
const studentsUrl = `${cls}/students`;
const studentUrl = (id: string) => `${studentsUrl}/${id}`;

/** A roster row, found by the student's name. */
const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });

const code = (page: Page, periodId: string) => page.getByTestId(`class-code-${periodId}`);

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("the Students tab: chips, one card per period, the roster's columns", async ({ page }) => {
    await page.goto(cls);
    const tabs = page.getByRole("navigation", { name: "Class" });
    await tabs.getByRole("link", { name: "Students" }).click();
    await expect(page).toHaveURL(studentsUrl);
    await expect(tabs.getByRole("link", { name: "Students" })).toHaveAttribute("aria-current", "page");

    for (const p of [p2, p3, p5]) await expect(code(page, p.id)).toBeVisible();
    // Manage periods once, beside the Periods heading, not on each card.
    const manage = page.getByRole("main").getByRole("link", { name: "Manage periods" });
    await expect(manage).toHaveCount(1);
    await expect(manage).toHaveAttribute("href", `${cls}/periods`);
    await expect(page.getByRole("region", { name: /Period 2/ }).getByRole("link", { name: "Manage periods" })).toHaveCount(0);
    const headers = page.getByRole("columnheader");
    await expect(headers).toHaveText(["Student", "Period", "Last active", "Unit 2: Moles skills", "Extra time", "Practice days (7)", "Stars (7)", "Private notes", "Needs attention"]);
    await expect(row(page, students.avery.name).getByRole("cell").nth(3)).toHaveText("1.5×");

    await page.getByRole("group", { name: "Show period" }).getByRole("link", { name: "P3", exact: true }).click();
    await expect(page).toHaveURL(`${studentsUrl}?period=${p3.id}`);
    await expect(code(page, p3.id)).toBeVisible();
    await expect(code(page, p2.id)).toHaveCount(0);
    await expect(row(page, students.lena.name)).toBeVisible();
    await expect(row(page, students.avery.name)).toHaveCount(0);
  });

  test("Copy code, New code, Turn off and Turn on", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(`${studentsUrl}?period=${p5.id}`);
    const before = (await code(page, p5.id).textContent())!.trim();
    await code(page, p5.id).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(before);

    const card = page.getByRole("region", { name: /Period 5/ });
    await card.getByRole("button", { name: "New code" }).click();
    await acceptConfirm(page, /^Replace the class code for Period 5\?/);
    await expect(code(page, p5.id)).not.toHaveText(before);

    await card.getByRole("button", { name: "Turn off" }).click();
    await expect(card.getByText("Code off")).toBeVisible();
    await expect(card.getByText("Students can't join with this code until you turn it on.")).toBeVisible();
    await card.getByRole("button", { name: "Turn on" }).click();
    await expect(card.getByText("Class code · students join from their Home page.")).toBeVisible();
  });

  test("needs attention: flagged first, highlighted, reason in words; search", async ({ page }) => {
    await page.goto(studentsUrl);
    await settled(page);
    const lena = row(page, students.lena.name);
    await expect(page.getByRole("row").nth(1)).toHaveText(new RegExp(students.lena.name));
    // The reason is in a yellow label (the rows themselves are white and gray).
    const reason = lena.locator(".grades-notice");
    await expect(reason).toHaveText("Struggling in Moles practice: 7 of the last 20 right");
    await expect(reason).toHaveCSS("background-color", "rgb(255, 244, 209)");
    await expect(row(page, students.avery.name).locator(".grades-notice")).toHaveCount(0);

    await page.getByRole("searchbox", { name: "Search students" }).fill("riley");
    await expect(page.getByRole("rowheader")).toHaveCount(1);
    await expect(page.getByRole("rowheader")).toContainText(students.riley.name);
    // Each student's sign-in email shows under their name, and search finds it.
    await page.getByRole("searchbox", { name: "Search students" }).fill(seed.lena.email.toUpperCase().split("@")[0]);
    await expect(page.getByRole("rowheader")).toHaveCount(1);
    await expect(lena.getByTestId("roster-email")).toHaveText(seed.lena.email.toLowerCase());
    await page.getByRole("searchbox", { name: "Search students" }).fill("nobody here");
    await expect(page.getByText("No students match “nobody here”.")).toBeVisible();
  });

  test("Show removed lists removed students; Add back puts them in the roster", async ({ page }) => {
    await page.goto(studentsUrl);
    await expect(row(page, students.casey.name)).toHaveCount(0);
    await page.getByRole("button", { name: "Show removed (1)" }).click();
    const removed = page.getByRole("list", { name: "Removed students" });
    await expect(removed).toContainText(`${students.casey.name} · removed from Period 2`);
    await removed.getByRole("button", { name: "Add back" }).click();
    await expect(row(page, students.casey.name)).toBeVisible();
    await expect(page.getByRole("button", { name: /Show removed/ })).toHaveCount(0);
  });

  test("one student: banner, Dismiss, work and skills for the current unit", async ({ page }) => {
    await page.goto(studentsUrl);
    await row(page, students.lena.name).getByRole("link", { name: students.lena.name }).click();
    await expect(page).toHaveURL(studentUrl(students.lena.id));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(students.lena.name);
    await expect(page.getByText(/^Period 3 · last active/)).toBeVisible();

    const banner = page.getByRole("region", { name: "Needs attention" });
    await expect(banner).toContainText("Struggling in Moles practice: 7 of the last 20 right");
    const work = page.getByRole("region", { name: "Work" });
    await expect(work.getByRole("combobox", { name: "Unit" })).toHaveValue(chem.units.moles);
    await expect(work).toContainText("Moles practice");
    await expect(work).toContainText("0 of 2 skills proficient");
    // Part credit, as on Grades: not 0% with skills under way.
    await expect(work.getByRole("link", { name: /Moles practice/ })).toContainText(/[1-9]\d?% now$/);
    await expect(work).toContainText("Tests will show here once they’re added to units.");
    const skills = page.getByRole("region", { name: "Skills in Unit 2: Moles" });
    await expect(skills.getByRole("row", { name: /Mole conversions/ })).toContainText("Developing");
    await expect(skills.getByRole("row", { name: /Molar mass/ })).toContainText("of 10");

    await banner.getByRole("button", { name: "Dismiss" }).click();
    await expect(banner).toHaveCount(0);
    await page.goto(studentsUrl);
    await expect(row(page, students.lena.name)).toBeVisible();
    await expect(row(page, students.lena.name).locator(".grades-notice")).toHaveCount(0);
  });

  test("the unit picker shows all units, grouped", async ({ page }) => {
    await page.goto(studentUrl(students.avery.id));
    await page.getByRole("combobox", { name: "Unit" }).selectOption("all");
    await expect(page).toHaveURL(`${studentUrl(students.avery.id)}?unit=all`);
    const skills = page.getByRole("region", { name: "Skills in all units" });
    await expect(skills.getByRole("rowheader", { name: "Unit 1: Atoms" })).toBeVisible();
    await expect(skills.getByRole("row", { name: /Atomic structure/ })).toContainText("Not started");
    await expect(skills.getByRole("rowheader", { name: "Unit 2: Moles" })).toBeVisible();
  });

  test("extra time saves and shows on the roster", async ({ page }) => {
    await page.goto(studentUrl(students.riley.id));
    await expect(page.getByText("Applies to every assessment in this class.")).toBeVisible();
    await page.getByLabel("Extra time on tests").selectOption("2");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Extra time saved.")).toBeVisible();
    await page.goto(studentsUrl);
    await expect(row(page, students.riley.name).getByRole("cell").nth(3)).toHaveText("2×");
  });

  test("Change period moves the student and says what comes along", async ({ page }) => {
    await page.goto(studentUrl(students.riley.id));
    const select = page.getByLabel("Period", { exact: true });
    await expect(select).toHaveValue(p3.id);
    await expect(page.getByRole("button", { name: "Change period" })).toBeDisabled();
    await select.selectOption(p5.id);
    await expect(
      page.getByTestId("carry-summary"),
    ).toContainText("Labs and assessments stay with Period 3.");
    await page.getByRole("button", { name: "Change period" }).click();
    await expect(page.getByText(/^Period 5 · last active/)).toBeVisible();
    await page.goto(`${studentsUrl}?period=${p5.id}`);
    await expect(row(page, students.riley.name)).toBeVisible();
    await expect(row(page, students.riley.name).getByRole("cell").nth(3)).toHaveText("2×");
  });

  test("Previous / Next follow the roster in the period you picked", async ({ page }) => {
    await page.goto(`${studentsUrl}?period=${p2.id}`);
    await expect(page.getByRole("rowheader").first()).toBeVisible();
    // The row header's label is the name; its text also has the email under it.
    const names = await page
      .getByRole("rowheader")
      .evaluateAll((cells) => cells.map((c) => c.getAttribute("aria-label") ?? ""));
    expect(names.length).toBeGreaterThan(2);
    await page.getByRole("link", { name: names[0], exact: true }).click();
    await expect(page.getByText("← Previous")).toHaveAttribute("aria-disabled", "true");
    await page.getByRole("link", { name: "Next student →" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(names[1]);
    await expect(page).toHaveURL(new RegExp(`period=${p2.id}`));
    await page.getByRole("link", { name: "← Previous" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(names[0]);
  });

  test("Remove from class keeps their work and lists them under Show removed", async ({ page }) => {
    await page.goto(studentUrl(students.riley.id));
    await page.getByRole("button", { name: "Remove from class" }).click();
    await acceptConfirm(page, /^Remove Riley Mover .* from Chemistry .*\? .*Their work is kept/);
    await expect(page).toHaveURL(studentsUrl);
    await expect(row(page, students.riley.name)).toHaveCount(0);
    await page.getByRole("button", { name: "Show removed (1)" }).click();
    await expect(page.getByRole("list", { name: "Removed students" })).toContainText(students.riley.name);
  });

  test("Manage periods: only an admin adds one; rename, archive and reopen", async ({ page }) => {
    await page.goto("/classes");
    const row = page.getByTestId("course-card").filter({ hasText: chem.name });
    await row.locator("summary").click();
    await row.getByRole("menuitem", { name: "Manage periods" }).click();
    await expect(page).toHaveURL(`${cls}/periods`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Manage periods");

    // Names unique to this run, so a rerun without a fresh seed still passes.
    const run = Date.now().toString(36).slice(-5);
    const added = `Period 7 ${run}`;
    const renamed = `Period 8 ${run}`;
    await expect(page.getByText("Only your school’s admin can add a period to a class.")).toBeVisible();
    await expect(page.getByLabel("New period")).toHaveCount(0);
    await addPeriod(chem.id, added);
    await page.reload();
    const open = card(page, /^Periods$/);
    await expect(open.getByRole("listitem", { name: added })).toBeVisible();

    await open.getByRole("listitem", { name: added }).getByRole("button", { name: "Rename period" }).click();
    await open.getByRole("listitem", { name: added }).getByLabel("Period name").fill(renamed);
    await open.getByRole("listitem", { name: added }).getByRole("button", { name: "Save" }).click();
    await expect(open.getByRole("listitem", { name: renamed })).toBeVisible();

    await open.getByRole("listitem", { name: renamed }).getByRole("button", { name: "Archive" }).click();
    await acceptConfirm(page, new RegExp(`^Archive ${renamed}\\?`));
    const archived = card(page, "Archived periods").getByRole("listitem", { name: renamed });
    await expect(archived).toContainText("Archived");
    await expect(open.getByRole("listitem", { name: renamed })).toHaveCount(0);
    await archived.getByRole("button", { name: "Reopen" }).click();
    await expect(archived).toHaveCount(0);
    await expect(open.getByRole("listitem", { name: renamed }).getByRole("button", { name: "Archive" })).toBeVisible();
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("a student already in the class is told their period, not joined twice", async ({ page, browser }) => {
    // Read Period 3's code as the teacher.
    const teacher = await browser.newContext({ storageState: authFile("teacher") });
    const tp = await teacher.newPage();
    await tp.goto(`${studentsUrl}?period=${p3.id}`);
    const p3Code = (await code(tp, p3.id).textContent())!.trim();
    await teacher.close();

    await page.goto("/");
    // The Home tour may open first; close it.
    const gotIt = page.getByTestId("tour-got-it");
    await gotIt.waitFor({ timeout: 5_000 }).catch(() => {});
    while (await gotIt.isVisible()) {
      await gotIt.click();
      await page.waitForTimeout(300);
    }
    await page.getByText("Join a class", { exact: true }).click();
    await page.getByLabel("Class code").fill(p3Code);
    await page.getByRole("button", { name: "Join class" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "already" })).toHaveText(
      "You're already in Period 2 of this class. Ask your teacher if you need to switch periods.",
    );
  });
});
