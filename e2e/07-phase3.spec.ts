import { expect, test } from "@playwright/test";
import { acceptConfirm, material, practiceIn, saveChanges, settled, skillsIn, unit, unitChosen } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 3: practice and skill pages live in the class; the Reviews and
// Question Bank lists are gone and their old addresses redirect
// (docs/redesign-phase-3-plan.md).
const { chem, phys, bio } = seed;
const [p2, p3] = chem.periods;
const cls = `/classes/${chem.id}`;
const moles = `${cls}/practice/${chem.practice.molesPractice}`;
const atoms = `${cls}/practice/${chem.practice.atomsReview}`;
const pad = (n: number) => String(n).padStart(2, "0");
/** A datetime-local value `days` from now at `hour`:00. */
function localTime(days: number, hour: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}

test.describe("old addresses", () => {
  test.use({ storageState: authFile("teacher") });

  test("practice links go to the practice in its class", async ({ page }) => {
    const r = chem.practice.molesPractice;
    const cases: [string, string][] = [
      [`/reviews/${r}`, moles],
      // Edit is the Settings tab now.
      [`/reviews/${r}/edit`, `${moles}?tab=settings`],
      [`/reviews/${r}/preview?assignment=${chem.assignments.molesP2}`, `${moles}/preview?assignment=${chem.assignments.molesP2}`],
      [`/reviews/${r}/classes/${p2.id}`, `${moles}/periods/${p2.id}`],
      [`/reviews/${r}/classes/${p2.id}/students/${seed.studentId}`, `${moles}/periods/${p2.id}/students/${seed.studentId}`],
      [`/assignments/${chem.assignments.molesP2}`, `${moles}/periods/${p2.id}`],
      [`/assignments/${chem.assignments.molesP2}/students/${seed.studentId}`, `${moles}/periods/${p2.id}/students/${seed.studentId}`],
    ];
    for (const [from, to] of cases) {
      await page.goto(from);
      await expect(page, from).toHaveURL(to);
    }
  });

  test("skill links go to the skill in its home class", async ({ page }) => {
    const s = chem.skills.gasLaws;
    const cases: [string, string][] = [
      [`/question-bank/${s}/edit`, `${cls}/skills/${s}/edit`],
      [`/question-bank/${s}/questions/new`, `${cls}/skills/${s}/questions/new`],
      [`/question-bank/new?class=${chem.id}&unit=${chem.units.gases}`, `${cls}/skills/new?unit=${chem.units.gases}`],
    ];
    for (const [from, to] of cases) {
      await page.goto(from);
      await expect(page, from).toHaveURL(to);
    }
  });

  test("the retired lists go to My Classes when there are several classes", async ({ page }) => {
    for (const from of ["/reviews", "/question-bank"]) {
      await page.goto(from);
      await expect(page, from).toHaveURL("/classes");
    }
  });
});

test.describe("a teacher with one class", () => {
  test.use({ storageState: authFile("oneTeacher") });

  test("the retired lists open that class's Materials tab on the right kind", async ({ page }) => {
    await page.goto("/reviews");
    await expect(page).toHaveURL(`/classes/${bio.id}/materials?kind=practice`);
    // Nothing is in this class yet, so there are no kinds to press (the pressed one: "Units ?show=" below).
    await expect(page.getByText("Everything you make for this class is listed here")).toBeVisible();
    await page.goto("/question-bank");
    await expect(page).toHaveURL(`/classes/${bio.id}/materials?kind=skills`);
    await expect(page.getByText("Everything you make for this class is listed here")).toBeVisible();
  });

  test("old New links go straight to the class", async ({ page }) => {
    await page.goto("/reviews/new");
    await expect(page).toHaveURL(`/classes/${bio.id}/practice/new`);
    await page.goto("/question-bank/import");
    await expect(page).toHaveURL(`/classes/${bio.id}/skills/import`);
  });
});

test.describe("teacher pages", () => {
  test.use({ storageState: authFile("teacher") });

  test("sidebar: Home, My Classes with this year's classes; no Labs, Reviews or Question Bank", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Home/);
    // Home may open the guided tour over the page; click from another page.
    await page.goto(`/classes/${phys.id}/units`);
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const name of ["Home", "My Classes", "Reports"]) await expect(nav.getByText(name, { exact: true })).toBeVisible();
    // Labs moved into units (phase 7); students keep Labs for free play.
    await expect(nav.getByText("Labs", { exact: true })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Reviews" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Question Bank" })).toHaveCount(0);
    const classes = nav.getByRole("list", { name: "This year's classes" });
    await nav.getByRole("button", { name: "My Classes", exact: true }).click();
    await expect(classes.getByRole("link", { name: chem.name })).toHaveAttribute("href", cls);
    await expect(classes.getByRole("link", { name: phys.name })).toBeVisible();
    await classes.getByRole("link", { name: chem.name }).click();
    await expect(page).toHaveURL(cls);
    await expect(classes).toBeHidden();
    await nav.getByRole("button", { name: "My Classes", exact: true }).click();
    await expect(classes.getByRole("link", { name: chem.name })).toHaveAttribute("aria-current", "page");
  });

  test("Home links to each period today, and to what's coming up", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/^Good (morning|afternoon|evening), /);
    await expect(page.getByText(/assignments? (is|are) live/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "New practice" })).toHaveAttribute("href", "/classes?choose=practice");
    // Coming up: one row for the practice, whatever its periods.
    await page.goto("/coming-up");
    const row = page.getByTestId("coming-up-item").filter({ hasText: "Moles practice" });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("link", { name: "Moles practice" })).toHaveAttribute("href", new RegExp(`^${moles}`));
  });

  test("practice page: breadcrumb, period rows, Open, Try it and Exit", async ({ page }) => {
    await page.goto(moles);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: chem.name })).toHaveAttribute("href", cls);
    await expect(crumbs.getByRole("link", { name: "Units" })).toHaveAttribute("href", `${cls}/units`);
    await expect(unitChosen(page)).toHaveText("Unit 2: Moles");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Moles practice");
    // Assigned: Periods & progress first, then the dates by period.
    await expect(page.getByRole("heading", { level: 2, name: "Periods & progress" })).toBeVisible();
    await expect(page.getByTestId("progress-row")).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 2, name: "Dates and settings by period" })).toBeVisible();

    const rows = page.getByTestId("class-row");
    await expect(rows).toHaveCount(2);
    await rows.filter({ hasText: "Period 2" }).getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(`${moles}/periods/${p2.id}`);

    await page.goto(moles);
    await page.getByRole("link", { name: "Try it as a student" }).click();
    await expect(page).toHaveURL(`${moles}/preview`);
    await expect(page.getByTestId("preview-tally")).toContainText("skills");
    await page.getByRole("link", { name: "Exit preview" }).click();
    await expect(page).toHaveURL(moles);
  });

  test("practice in a period: breadcrumb, student log, preview returns there", async ({ page }) => {
    const period = `${moles}/periods/${p2.id}`;
    await page.goto(period);
    await settled(page);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "Moles practice" })).toHaveAttribute("href", moles);
    await expect(crumbs.getByRole("link", { name: "Unit 2: Moles" })).toBeVisible();
    await expect(crumbs).toContainText("Period 2");
    await expect(page.getByRole("link", { name: /Period 3/ }).filter({ visible: true }).first()).toHaveAttribute(
      "href",
      `${moles}/periods/${p3.id}`,
    );
    await expect(page.getByRole("heading", { name: "Period settings" })).toBeVisible();

    await page.getByTestId("student-progress-row").first().getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`${period}/students/[0-9a-f-]{36}$`));
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Period 2" })).toHaveAttribute(
      "href",
      period,
    );

    await page.goto(period);
    await page.getByRole("link", { name: "Preview as a student" }).click();
    await expect(page).toHaveURL(`${moles}/preview?assignment=${chem.assignments.molesP2}`);
    await page.getByRole("link", { name: "Exit preview" }).click();
    await expect(page).toHaveURL(period);
  });

  test("Edit practice opens the Settings tab, where instructions save with Save changes", async ({ page }) => {
    await page.goto(`${atoms}/edit`);
    await expect(page).toHaveURL(`${atoms}?tab=settings`);
    // Typing only works once the page is awake.
    await expect(page.getByTestId("instructions-editor-box")).toBeEditable();
    await page.getByTestId("instructions-editor-box").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Protons, neutrons and electrons.");
    await saveChanges(page);
    await page.reload();
    await expect(page.getByTestId("instructions-editor")).toContainText("Protons, neutrons and electrons.");
  });

  test("Assign to more periods offers only this class's other periods", async ({ page }) => {
    await page.goto(`${atoms}?tab=periods`);
    const planner = page.getByTestId("assign-planner");
    await expect(planner.getByRole("checkbox", { name: "Period 3", exact: true })).toBeVisible();
    await expect(planner).not.toContainText(phys.name);
    // Nothing is ticked in advance: the teacher picks who gets it.
    await expect(planner.locator(":checked").and(planner.getByTestId("assign-period"))).toHaveCount(0);
    await expect(planner.getByTestId("assign-button")).toBeDisabled();
    await planner.getByRole("checkbox", { name: "Period 3", exact: true }).check();
    if (await planner.getByTestId("due-input").count()) await planner.getByTestId("due-input").first().fill(localTime(3, 9));
    await expect(planner.getByTestId("assign-button")).toHaveText("Open to Period 3 now");
    await planner.getByTestId("assign-button").click();
    await acceptConfirm(page, "Open to Period 3 now? Students can start right away.");
    await expect(page.getByText("Assigned to 1 period")).toBeVisible();
    await expect(page.getByTestId("progress-row").filter({ hasText: "Period 3" })).toBeVisible();
  });

  test("the Unit box on the practice page changes its unit", async ({ page }) => {
    await page.goto(atoms);
    const box = page.getByTestId("unit-box").filter({ visible: true });
    await expect(unitChosen(page)).toHaveText("Unit 1: Atoms");
    await box.selectOption({ label: "Unit 3: Gases" });
    await expect(page.getByText("Moved", { exact: true })).toBeVisible();
    await expect(unitChosen(page)).toHaveText("Unit 3: Gases");
    await page.goto(`${cls}/units`);
    await unit(page, "Unit 3: Gases").getByRole("button", { name: "Unit 3: Gases" }).click();
    await expect(practiceIn(page, "Unit 3: Gases")).toContainText(["Atoms review"]);

    await page.goto(atoms);
    await box.selectOption({ label: "Unit 1: Atoms" });
    await expect(page.getByText("Moved", { exact: true })).toBeVisible();
    await expect(unitChosen(page)).toHaveText("Unit 1: Atoms");
  });

  test("a shared skill edited from its second class saves back to that class", async ({ page }) => {
    await page.goto(`${cls}/skills/${chem.skills.molarMass}`);
    await page.getByLabel("Share with another class").selectOption({ label: phys.name });
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await expect(page.getByText(`Shared with ${phys.name}`).first()).toBeVisible();

    const there = `/classes/${phys.id}/skills/${chem.skills.molarMass}`;
    await page.goto(there);
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(`${there}/edit`);
    // In the page on screen: the page before it can stay in the document, hidden, after a link is followed.
    await expect(page.getByRole("main").getByText(/This skill is shared/)).toHaveText(`This skill is shared, so changes also apply in ${chem.name}.`);
    await page.getByLabel("Description").fill("Grams per mole, from the periodic table.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(there);
    await expect(page.getByText("Grams per mole, from the periodic table.")).toBeVisible();
  });

  test("new question in a class; editing it offers only this class's skills", async ({ page }) => {
    const gas = `${cls}/skills/${chem.skills.gasLaws}`;
    await page.goto(gas);
    await page.getByRole("button", { name: "+ New question" }).click();
    await page.getByTestId("answer-type-choice").click();
    await expect(page).toHaveURL(`${gas}/questions/new?type=choice`);
    await page.getByLabel("Question", { exact: true }).fill("Which law relates pressure and volume?");
    for (const [letter, text] of [
      ["A", "Boyle's law"],
      ["B", "Charles's law"],
      ["C", "Avogadro's law"],
      ["D", "Hess's law"],
    ]) {
      await page.getByLabel(`Choice ${letter}`, { exact: true }).fill(text);
    }
    await page.getByRole("button", { name: "Save as draft" }).click();
    await expect(page).toHaveURL(new RegExp(`${gas}#q-[0-9a-f-]{36}$`));
    const questionId = page.url().split("#q-")[1];

    await page.goto(`${gas}/questions/${questionId}/edit`);
    const skills = page.getByLabel("Skill", { exact: true }).locator("option");
    await expect(skills).toContainText(["Gas laws"]);
    await expect(skills.filter({ hasText: "Mole conversions" })).toHaveCount(1);
    await expect(skills.filter({ hasText: "Vectors" })).toHaveCount(0);
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(page).toHaveURL(gas);
  });

  test("Import on a skill page opens Canvas import for that skill in this class", async ({ page }) => {
    const gas = `${cls}/skills/${chem.skills.gasLaws}`;
    await page.goto(gas);
    await page.getByRole("link", { name: "Import", exact: true }).click();
    await expect(page).toHaveURL(`${cls}/skills/import?skill=${chem.skills.gasLaws}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Import from Canvas");
  });

  test("Units ?show= opens Materials on that kind; archived practice is under Show: Archived", async ({ page }) => {
    await page.goto(`${cls}/units?show=skills`);
    await expect(page).toHaveURL(`${cls}/materials?kind=skills`);
    await expect(page.getByRole("button", { name: "Skills", exact: true })).toHaveAttribute("aria-pressed", "true");

    const quiz = `${cls}/practice/${chem.practice.molesQuiz}`;
    await page.goto(quiz);
    await page.getByTestId("more-menu").locator("summary").click();
    await page.getByTestId("more-menu").getByRole("button", { name: "Archive" }).click();
    await acceptConfirm(page, /^Archive this practice\?/);
    await expect(page.getByTestId("practice-status")).toHaveText("Archived");

    await page.goto(`${cls}/units`);
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "Moles quiz" })).toHaveCount(0);
    await page.goto(`${cls}/materials`);
    await expect(material(page, "Moles practice")).toBeVisible();
    await expect(material(page, "Moles quiz")).toHaveCount(0);
    await page.getByRole("combobox", { name: "Show", exact: true }).filter({ visible: true }).selectOption({ label: "Archived (1)" });
    await expect(material(page, "Moles quiz")).toBeVisible();
    await expect(material(page, "Moles quiz")).toHaveAttribute("data-state", "archived");
  });

  test("dragging a skill onto another takes its place, and the order saves", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await settled(page);
    const before = await skillsIn(page, "Unit 2: Moles").allTextContents();
    expect(before.length).toBeGreaterThanOrEqual(2);
    const rows = unit(page, "Unit 2: Moles").locator("li").filter({ has: page.locator('a[href*="/skills/"]') });
    // Drag by the handle: the whole row is the drag source.
    await rows.nth(1).getByText("⋮⋮").dragTo(rows.nth(0));
    await expect(skillsIn(page, "Unit 2: Moles")).toHaveText([before[1], before[0], ...before.slice(2)]);
    // It shows at once and saves after: reloading before that could stop the save.
    await expect(page.getByText("Saving…", { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(skillsIn(page, "Unit 2: Moles")).toHaveText([before[1], before[0], ...before.slice(2)]);
  });
});
