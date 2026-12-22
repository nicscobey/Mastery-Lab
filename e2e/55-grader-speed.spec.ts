import { expect, test, type Page } from "@playwright/test";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { seed } from "./seed-data";

// The grader's speed (docs/hand-in-grader-calendar-design.md, "Speed
// targets"; docs/review/grader.md): a class of 28 students who each handed in
// 4 pages of handwriting photos. Measured in the browser: the first page on
// screen (from the start of loading the grader), and switching to the next
// student with J (from the key to their page 1 drawn; the next student is
// loaded ahead of time). Each number is written on the test (annotations) and
// in the log, for the review doc. Targets: first page under 1 s, switching
// under 0.3 s. Run in the quiet lane: a busy computer makes them fail (then
// rerun when it's quiet).

const FIRST_PAGE_MS = 1000;
const SWITCH_MS = 300;

let g: GraderClass;
test.use({ viewport: { width: 1440, height: 900 } });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  g = await seedGraderClass({ students: 28, pages: 4, label: "speed" });
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(g.teacherEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("28 students × 4 pages: first page under 1 s, next student under 0.3 s", async ({ page }, info) => {
  test.setTimeout(300_000);
  await signIn(page);
  const url = `/classes/${g.courseId}/hand-ins/${g.handInId}/grade?period=${g.periodId}`;
  // Once first, so the test server has built the page.
  await page.goto(url);
  await expect(page.getByTestId("grader")).toHaveAttribute("data-first-page-ms", /\d+/, { timeout: 60_000 });

  const firsts: number[] = [];
  for (let i = 0; i < 3; i++) {
    await page.goto(url);
    await expect(page.getByTestId("grader")).toHaveAttribute("data-first-page-ms", /\d+/, { timeout: 30_000 });
    firsts.push(Number(await page.getByTestId("grader").getAttribute("data-first-page-ms")));
  }

  const switches: number[] = [];
  for (let i = 0; i < 10; i++) {
    const count = await page.getByTestId("grader-count").textContent();
    // Give the preload its moment (a teacher looks at a page for longer than this).
    await page.waitForTimeout(1500);
    await page.locator("body").press("j");
    await expect(page.getByTestId("grader-count")).not.toHaveText(count ?? "");
    await expect(page.locator('[data-testid="grader-page"][data-page="1"]')).toHaveAttribute("data-drawn", "true", { timeout: 10_000 });
    await expect(page.getByTestId("grader")).toHaveAttribute("data-switch-ms", /\d+/);
    switches.push(Number(await page.getByTestId("grader").getAttribute("data-switch-ms")));
  }

  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const report = {
    students: g.students.length,
    pdfKb: Math.round(g.pdfBytes / 1000),
    firstPageMs: firsts,
    firstPageMedianMs: median(firsts),
    switchMs: switches,
    switchMedianMs: median(switches),
  };
  info.annotations.push({ type: "grader speed", description: JSON.stringify(report) });
  console.log(`grader speed: ${JSON.stringify(report)}`);
  expect(report.firstPageMedianMs, "first page on screen").toBeLessThan(FIRST_PAGE_MS);
  expect(report.switchMedianMs, "next student").toBeLessThan(SWITCH_MS);
});
