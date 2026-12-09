import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { card, closeTour, settled, unit } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Phase 7: labs in units (docs/redesign-phase-7-plan.md). The teacher adds a
// lab from the catalog to Chemistry's Unit 2, assigns it to Period 2, checks
// the seeded Unit 3 lab (Lena handed it in; its score is signed and stored
// when a report first loads it), Grades and Overview; then Avery (Period 2)
// finds it on Home and Unit work and starts it. These tests change data, so
// they run in this order.
const { chem, students } = seed;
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
    await expect(added).toContainText("Not assigned yet");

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
    // Every period starts checked (earlier tests may add periods); this one is for Period 2 only.
    await expect(form.getByRole("checkbox", { name: p2.label, exact: true })).toBeChecked();
    for (const box of await form.getByRole("checkbox").all()) {
      if ((await box.getAttribute("value")) !== p2.id) await box.uncheck();
    }
    await expect(form.getByText("Graded", { exact: true })).toBeVisible();
    await form.getByLabel("Due", { exact: true }).fill(inThreeDays());
    await form.getByRole("button", { name: "Assign to 1 period" }).click();

    const row = page.getByTestId("lab-period-row").filter({ hasText: p2.label });
    await expect(row).toContainText("Graded");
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
    await expect(lenaRow.getByTestId("grades-cell").nth(index).getByRole("link")).toHaveAttribute("href", /\/labs\/titration\/attempts\//);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "22-grades-with-a-lab");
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
    await expect(row).toContainText(`${chem.name} · Graded · due`);
    await expect(row).toContainText("Not started");
    await expect(row.getByRole("link", { name: "Start →" })).toHaveAttribute("href", /^\/labs\/titration\?assignment=/);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "24-student-home-with-a-lab");

    await page.goto(`/classes/${chem.id}`);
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

  test("students keep Labs for free play", async ({ page }) => {
    await page.goto("/labs");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Labs");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Labs", exact: true })).toHaveAttribute("href", "/labs");
    await page.goto("/labs/titration");
    await expect(page.getByTestId("mode-free_play")).toBeVisible();
    await expect(page.getByTestId("lab-assignment-banner")).toHaveCount(0);
    // Free play doesn't offer to resume the assigned attempt.
    await expect(page.getByTestId("lab-resume")).toHaveCount(0);
    await expect(card(page, "Your attempts").getByText("Assigned")).toBeVisible();
  });
});
