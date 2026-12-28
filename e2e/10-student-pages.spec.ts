import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Phase 6: the student's Home, class page (Unit work) and My skills
// (docs/redesign-phase-6-plan.md). Uses Avery's Algebra class from the seed;
// nothing here changes data.
const { alg, chem } = seed;
const cls = `/classes/${alg.id}`;

const assignmentRow = (page: Page, title: string) =>
  page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: title, exact: true }) });

/** No form of "master" on the page (CLAUDE.md wording rule). */
async function noMasterWord(page: Page) {
  await expect(page.locator("body")).not.toContainText(/master/i);
}

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  test("Home: Keep practicing, my work soonest due first, quizzes and tests apart", async ({ page }) => {
    await page.goto("/");
    await closeTour(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Avery");
    await expect(page.getByTestId("home-summary")).toContainText(/due (tomorrow|Monday)/);

    const resume = page.getByTestId("continue");
    await expect(resume).toContainText("Function notation practice");
    await expect(resume).toContainText(`${alg.name} · 0 of 1 skill proficient`);
    await expect(resume.getByRole("link", { name: /^Continue/ })).toHaveAttribute("href", /^\/attempts\//);

    // Every list below the past-due one, in order: soonest due first, no due date last.
    // Home has the first few; My work has them all.
    await page.goto("/my-work");
    const rows = page.locator('[data-testid="due-today"], [data-testid="due-tomorrow"], [data-testid="coming-up"]').getByTestId("student-assignment");
    const algebra = [
      "Function notation practice",
      "Domain and range practice",
      "Graphing functions practice",
      "Inverse functions practice", // no due date: last
    ];
    await expect(rows.filter({ hasText: "Moles practice" }).first()).toBeVisible();
    const shown = await rows.evaluateAll((list) => list.map((r) => r.querySelector("a")?.textContent ?? ""));
    expect(shown.filter((t) => algebra.includes(t))).toEqual(algebra);
    expect(shown).toContain("Moles practice");
    await expect(assignmentRow(page, "Graphing functions practice")).toContainText(new RegExp(`${alg.name} · due .+ · Graded · not started`));
    await expect(assignmentRow(page, "Graphing functions practice").getByRole("link", { name: "Start: Graphing functions practice" })).toBeVisible();
    await expect(assignmentRow(page, "Function notation practice").getByRole("link", { name: "Resume: Function notation practice" })).toBeVisible();
    await expect(assignmentRow(page, "Inverse functions practice")).toContainText("no due date");
    // Done, with no due date: on the class page, not here.
    await expect(assignmentRow(page, "Linear equations review")).toHaveCount(0);
    await page.goto("/");

    const card = page.getByTestId("student-class-card").filter({ hasText: alg.name });
    await expect(card).toContainText("Period 4 · Unit 2: Functions");
    await expect(page.getByTestId("student-class-card").filter({ hasText: chem.name })).toBeVisible();
    await expect(page.getByText("Join a class", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Redeem a teacher invitation" })).toBeVisible();
    await noMasterWord(page);

    await card.getByRole("link", { name: alg.name }).click();
    await expect(page).toHaveURL(cls);
  });

  test("sidebar: Home · Classes with the student's classes", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await closeTour(page);
    const nav = page.locator("aside").getByRole("navigation", { name: "Main" });
    await nav.getByRole("button", { name: "Classes", exact: true }).click();
    await expect(nav.getByRole("link", { name: "My Classes" })).toHaveCount(0);
    const classes = nav.getByRole("list", { name: "Your classes" });
    await expect(classes.getByRole("link", { name: alg.name })).toHaveAttribute("href", cls);
    await expect(classes.getByRole("link", { name: chem.name })).toHaveAttribute("href", `/classes/${chem.id}`);
  });

  test("Unit work: the current unit open with skill chips, other units closed", async ({ page }) => {
    await page.goto(`${cls}/work`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Unit work");
    await expect(page.getByText("Period 4 · Now: Unit 2: Functions")).toBeVisible();
    const tabs = page.getByRole("navigation", { name: "Class" });
    await expect(tabs.getByRole("link", { name: "Unit work" })).toHaveAttribute("aria-current", "page");

    const units = page.getByTestId("student-unit");
    await expect(units.locator("summary > span:first-child")).toHaveText(["Unit 2: FunctionsCurrent", "Unit 1: Linear equations"]);
    const current = units.first();
    await expect(current).toHaveAttribute("open", "");
    await expect(current).toContainText("You’re proficient in 0 of 4 skills");
    await expect(current.getByTestId("skill-chip")).toHaveText([
      "◐Domain and range· Developing",
      "◐Function notation· Developing",
      "○Graphing functions· Not started",
      "◐Inverse functions· Developing",
    ]);
    await expect(current.getByRole("link", { name: "What to practice next" })).toHaveAttribute("href", `${cls}/skills`);

    const older = units.nth(1);
    await expect(older).not.toHaveAttribute("open", "");
    await expect(older.locator("summary")).toContainText("Proficient in 2 of 2 skills in this work · All 1 done");
    await older.locator("summary").click();
    await expect(assignmentRow(page, "Linear equations review")).toContainText("Done");
    await expect(page.getByText("Unit 3: Quadratics")).toHaveCount(0);

    // Labs only when a teacher assigns one.
    await expect(page.getByRole("link", { name: "Labs", exact: true })).toHaveCount(0);
    await expect(page.getByText("Practice on your own")).toHaveCount(0);
    await noMasterWord(page);
  });

  test("an old period link goes to the class", async ({ page }) => {
    await page.goto(`/classes/${alg.period.id}`);
    await expect(page).toHaveURL(cls);
    await page.goto(`/classes/${alg.period.id}/work`);
    await expect(page).toHaveURL(`${cls}/work`);
    // One to Unit work, from before the class had an Overview.
    await page.goto(`${cls}?view=list`);
    await expect(page).toHaveURL(`${cls}/work?view=list`);
    await page.goto(`/classes/${alg.period.id}/skills`);
    await expect(page).toHaveURL(`${cls}/skills`);
  });

  test("My skills: summary, the rule, Practice next, Not started, Going well", async ({ page }) => {
    await page.goto(`${cls}/skills`);
    await expect(page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: "My skills" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByTestId("skills-summary")).toHaveText("Proficient in 2 of 6 skills");
    await expect(page.getByText("3 developing · 1 not started")).toBeVisible();
    await expect(page.getByTestId("proficiency-rule")).toHaveText(
      "A skill is proficient when you've answered at least 10 different questions, getting 9 of your last 10 and 4 of your last 5 right.",
    );

    // The bar shows only the proficient share: 2 of 6.
    const bar = page.getByTestId("skills-bar");
    await expect(bar).toHaveAccessibleName("2 of 6 skills proficient");
    await expect(bar.locator("div")).toHaveCount(1);
    const share = await bar.evaluate((el) => (el.firstElementChild as HTMLElement).offsetWidth / (el as HTMLElement).offsetWidth);
    expect(share).toBeCloseTo(2 / 6, 2);

    const next = page.getByTestId("practice-next-row");
    await expect(next.getByTestId("skill-name")).toHaveText(["Inverse functions", "Function notation", "Domain and range"]);
    const inverse = next.first();
    const notation = next.nth(1);
    const domain = next.nth(2);

    // Fewer than 10 answers: the boxes fill from the left, the rest stay empty.
    await expect(inverse.getByTestId("last-10")).toHaveAccessibleName("1 of your last 2 right");
    await expect(inverse.getByTestId("mark")).toHaveText(["✓", "✕"]);
    await expect(inverse.getByTestId("mark-empty")).toHaveCount(8);
    await expect(inverse.getByTestId("how-close")).toHaveText("1 of 2 right · 8 more right to go");

    await expect(notation).toContainText("↑ Improving: 4 of your last 5 right");
    await expect(notation.getByTestId("last-10")).toHaveAccessibleName("5 of your last 10 right");
    await expect(notation.getByTestId("mark")).toHaveText(["✕", "✕", "✕", "✓", "✕", "✓", "✓", "✓", "✕", "✓"]);
    await expect(notation.getByTestId("mark-empty")).toHaveCount(0);
    await expect(notation.getByTestId("how-close")).toHaveText("5 of 10 right · 5 more right to go");
    await expect(domain.getByTestId("how-close")).toHaveText("8 of 10 right · almost there");
    await expect(domain).toContainText("↑ Improving: 5 of your last 5 right"); // 5 right after 3 of 5

    const notStarted = page.getByTestId("not-started");
    await expect(notStarted).toContainText("Graphing functions");
    await expect(notStarted.getByRole("link", { name: "Start" })).toHaveAttribute("href", `/assignments/${alg.practice.functionsQuiz}`);

    const well = page.getByTestId("going-well");
    await expect(well.locator("summary")).toHaveText(["Unit 1: Linear equations (2 of 2)"]);
    await expect(well.getByTestId("skill-chip")).toHaveText(["✓Slope· Proficient", "✓Solving equations· Proficient"]);
    await noMasterWord(page);

    await notation.getByRole("link", { name: "Practice" }).click();
    await expect(page).toHaveURL(`/assignments/${alg.practice.notationPractice}`);
    await expect(page.getByText("Proficient in 0 of 1 skill")).toBeVisible();
    await noMasterWord(page);
  });
});

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("a teacher's My skills address goes to the skills in Materials", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/skills`);
    await expect(page).toHaveURL(`/classes/${chem.id}/materials?kind=skills`);
  });
});
