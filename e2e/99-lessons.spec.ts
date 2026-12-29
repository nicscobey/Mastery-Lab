import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, material, settled, unit } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// Lessons (docs/lessons-design.md): the teacher adds one to a unit and
// assigns it to Period 2, Avery starts it, leaves, comes back and finishes,
// and the teacher sees how it went. These tests build on each other.
const { chem, students } = seed;
const [p2] = chem.periods;
const cls = `/classes/${chem.id}`;
const LESSON = "Introduction to Stoichiometry";
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: true });
const noMasterWord = (page: Page) => expect(page.locator("body")).not.toContainText(/master/i);

function inThreeDays() {
  const d = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T15:00`;
}
const lessonLink = (page: Page) => page.getByRole("link", { name: LESSON, exact: true });
/** The lesson draws itself inside its own box; Playwright looks through it. */
const stage = (page: Page) => page.getByTestId("lesson-player").locator("#stage");
/** The button that goes on. While words are still below the screen, it scrolls to them first ("Keep reading"). */
const onward = (page: Page, arrived: () => Promise<void>) =>
  expect(async () => {
    const next = stage(page).locator(".next");
    if (await next.count()) await next.click({ timeout: 2_000 });
    await arrived();
  }).toPass({ timeout: 20_000 });

test.describe.configure({ mode: "serial" });

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("adds a lesson to a unit and assigns it: finishing it is the usual grade", async ({ page }) => {
    await page.goto(`${cls}/units`);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
    await page.getByRole("button", { name: /^Lesson here/ }).click();
    const picker = page.getByTestId("lab-picker");
    await expect(picker).toContainText("Add a lesson to Unit 2: Moles");
    await expect(picker).not.toContainText("titration");
    const lesson = picker.getByTestId("lab-picker-card").filter({ hasText: LESSON });
    await expect(lesson.getByRole("link", { name: "Play it" })).toHaveAttribute("href", /\/labs\/lesson-mole-ratios\/lab\?.*preview=1/);
    await picker.getByTestId("assign-now-toggle").check();
    const assign = picker.getByTestId("assign-now");
    await expect(assign.getByRole("radio", { name: /^Completion/ })).toBeChecked();
    await assign.getByRole("checkbox", { name: p2.label, exact: true }).check();
    await assign.getByLabel("Due", { exact: true }).fill(inThreeDays());
    await settled(page);
    await noMasterWord(page);
    await shot(page, "60-lesson-picker");
    await lesson.getByTestId("lab-picker-add").click();
    await acceptConfirm(page);
    await expect(picker).toBeHidden();
    const row = unit(page, "Unit 2: Moles").locator("li").filter({ has: lessonLink(page) });
    await expect(row).toContainText("Lesson");

    // Materials and Find call it a lesson, and don't mix it with labs.
    await page.goto(`${cls}/materials?kind=lessons`);
    await expect(material(page, LESSON)).toContainText("Lesson");
    await page.goto(`${cls}/materials?kind=labs`);
    await expect(page.getByTestId("materials-count").filter({ visible: true })).toBeVisible();
    await expect(material(page, LESSON)).toHaveCount(0);
  });

  test("its page: what's inside, dates, and results that say nobody has started", async ({ page }) => {
    await page.goto(`${cls}/materials?kind=lessons`);
    await material(page, LESSON).getByRole("link", { name: LESSON }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LESSON);
    await expect(page.getByTestId("lesson-inside")).toContainText("Six questions with no hints");
    await page.getByRole("navigation", { name: "Lesson", exact: true }).getByRole("link", { name: "Periods & dates", exact: true }).click();
    await expect(page.getByTestId("lab-period-row").filter({ hasText: p2.label })).toContainText("Full points for finishing");
    await page.getByRole("navigation", { name: "Lesson", exact: true }).getByRole("link", { name: "Results", exact: true }).click();
    await expect(page.getByTestId("lab-result-row").filter({ hasText: students.avery.name })).toContainText("Not started");
    await expect(page.getByTestId("lesson-results")).toContainText("This fills in once someone finishes");
    await noMasterWord(page);
  });

  test("Play it: a preview saves nothing", async ({ page }) => {
    for (const [id, first] of [
      ["lesson-mole-ratios", /waffles|eggs/i],
      ["lesson-balancing-equations", /Something is wrong/],
    ] as const) {
      await page.goto(`/labs/${id}/lab?mode=guided&preview=1`);
      await expect(stage(page)).toContainText(first);
      await expect(page.getByTestId("lesson-player")).toContainText("Preview");
    }
  });
});

test.describe("student view", () => {
  test.use({ storageState: authFile("teacher") });

  test("the bar at the bottom doesn't cover the lesson's sound and replay buttons", async ({ page }) => {
    await page.goto(`${cls}/materials?kind=lessons`);
    await closeTour(page);
    await material(page, LESSON).getByRole("link", { name: LESSON }).click();
    await expect(page).toHaveURL(/\/labs\/[0-9a-f-]{36}/);
    await page.getByTestId("see-as-student").filter({ visible: true }).click();
    const bar = page.getByTestId("student-view-bar");
    await expect(bar).toBeVisible();
    await page.getByTestId("lesson-start").click();
    await expect(stage(page)).toContainText(/waffles|eggs/i);
    const player = page.getByTestId("lesson-player");
    for (const size of [{ width: 1280, height: 720 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(size);
      const top = (await bar.boundingBox())!.y;
      for (const name of ["Hear it again", /sound|voice|mute/i]) {
        const button = player.locator("#pv").getByRole("button", { name }).last();
        const box = (await button.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(top);
      }
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot(page, "60-lesson-student-view");
    // Really under the pointer, not only above the bar.
    await player.locator("#pv .mute").click({ timeout: 5_000 });
    await bar.getByRole("button", { name: "Leave student view" }).click();
    await expect(page.getByTestId("student-view")).toHaveCount(0);
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });

  const openPage = async (page: Page) => {
    await page.goto("/my-work");
    await closeTour(page);
    await lessonLink(page).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LESSON);
  };

  test("starts it, leaves, and comes back to the same place", async ({ page }) => {
    await openPage(page);
    await expect(page.getByTestId("lesson-counts")).toContainText("Finish by the due date");
    await page.getByTestId("lesson-start").click();
    await expect(stage(page)).toContainText(/waffles|eggs/i);
    await openPage(page);
    await expect(page.getByTestId("lesson-start-panel")).toContainText("Kitchen, part 1 of 8");
    await expect(page.getByTestId("lesson-resume")).toBeVisible();
    await settled(page);
    await noMasterWord(page);
  });

  test("finishes the six questions, explains, and gets full points whatever the score", async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    const assignment = new URL(page.url()).searchParams.get("assignment")!;
    // Every save fails until the sixth question, so there's certain to be one waiting there.
    let saves: "fail" | "slow" = "fail";
    let slowed = 0;
    await page.route("**/api/labs/attempts/*/save", async (route) => {
      if (saves === "fail") return route.abort();
      slowed++;
      await new Promise((r) => setTimeout(r, 1_500));
      await route.continue();
    });
    // Straight to the six, as "Try six new questions" does.
    await page.goto(`/labs/lesson-mole-ratios/lab?mode=guided&assignment=${assignment}&new=1`);
    const s = stage(page);
    for (let q = 1; q <= 6; q++) {
      await expect(s).toContainText(`Question ${q} of 6`);
      // 97 is wrong in every version of every question, whichever ones this student gets.
      for (const box of await s.locator("input").all()) await box.fill("97");
      if (q === 6) {
        // A routine save still on its way as the sixth answer hands the lesson in must not end it early.
        saves = "slow";
        await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      }
      await s.locator("button.main").first().click();
      await onward(page, () =>
        q < 6 ? expect(s).toContainText(`Question ${q + 1} of 6`, { timeout: 2_000 }) : expect(s.locator("textarea")).toBeVisible({ timeout: 2_000 }),
      );
    }
    expect(slowed).toBeGreaterThan(0);
    await page.unroute("**/api/labs/attempts/*/save");
    // Reloading comes back to the explanation, not to a new lesson.
    await page.reload();
    await s.locator("textarea").fill("Kai divided by the number that goes with the one he wanted.");
    await s.locator("button.main").first().click();
    await onward(page, () => expect(page).toHaveURL(/\/labs\/lesson-mole-ratios\/attempts\//, { timeout: 4_000 }));
    await expect(page.getByRole("heading", { name: "Finished! 10 of 10 points" })).toBeVisible();
    await expect(page.getByTestId("lesson-score")).toContainText("You got 0 of 6 questions right");
    await expect(page.getByTestId("lesson-questions").getByRole("listitem")).toHaveCount(6);
    await settled(page);
    await noMasterWord(page);
    await shot(page, "61-lesson-score");
    // Practicing a missed skill opens for them, and for nobody else with the same address.
    const link = (await page.getByTestId("lesson-practice").getAttribute("href"))!;
    await page.getByTestId("lesson-practice").click();
    await expect(page).toHaveURL(/practice=/);
    await expect(s.locator("button.main").first()).toBeVisible();
    const another = await (await page.context().browser()!.newContext({ storageState: authFile("lena") })).newPage();
    await another.goto(new URL(link, page.url()).href);
    await expect(another).toHaveURL(/\/labs\/lesson-mole-ratios(\?|$)/);
    await another.context().close();
  });
});

test.describe("teacher, after", () => {
  test.use({ storageState: authFile("teacher") });

  test("results, one student's work, and Grades", async ({ page }) => {
    await page.goto(`${cls}/materials?kind=lessons`);
    await material(page, LESSON).getByRole("link", { name: LESSON }).click();
    await page.getByRole("navigation", { name: "Lesson", exact: true }).getByRole("link", { name: "Results", exact: true }).click();
    const avery = page.getByTestId("lab-result-row").filter({ hasText: students.avery.name });
    await expect(avery).toContainText("Finished");
    await expect(avery).toContainText("0 of 6");
    await expect(page.getByTestId("lesson-explanations")).toContainText("the one he wanted");
    await expect(page.getByTestId("lesson-skills").getByRole("listitem").first()).toContainText("0 of 1");
    await settled(page);
    await shot(page, "62-lesson-results");
    await avery.getByRole("link", { name: /See .+ work/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(students.avery.name);
    await expect(page.getByTestId("lesson-student-table")).toContainText("0 of 6");
    await noMasterWord(page);

    await page.goto(`${cls}/grades?period=${p2.id}&unit=all`);
    const row = page.getByTestId("grades-row").filter({ has: page.getByRole("rowheader", { name: students.avery.name, exact: true }) });
    await expect(row.getByTestId("grades-cell").filter({ hasText: "Got 0 of 6" })).toContainText(/100%|10 \/ 10/);
  });
});
