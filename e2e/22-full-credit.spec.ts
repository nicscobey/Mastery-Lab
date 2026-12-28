import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedFullCredit, type FullCredit } from "./full-credit-seed";
import { seed } from "./seed-data";

// Past-due work says the same thing everywhere (docs/review/live-site-fixes-8.md):
// practice that reached 100% by its due time is done, though its score now is
// lower and there's no final grade yet; a lab nobody started is Missing, not Late.

test.describe.configure({ mode: "serial" });

let f: FullCredit;
test.beforeAll(async () => {
  test.setTimeout(90_000);
  f = await seedFullCredit("full22");
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const LAB = /titration/i;

test("1. Home and My work: full credit isn't missing; part credit and the lab still are", async ({ page }) => {
  await signIn(page, f.student.email);
  for (const path of ["/", "/my-work"]) {
    await page.goto(path);
    const pastDue = page.getByTestId("past-due").filter({ visible: true });
    await expect(pastDue).toContainText("Half done practice");
    await expect(pastDue).toContainText(LAB);
    await expect(pastDue).not.toContainText("Full credit practice");
  }
});

test("2. the class: Unit work says Done and 100%; the lab says Missing on every page", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto(`/classes/${f.courseId}/work`);
  const row = page.getByTestId("student-assignment").filter({ hasText: "Full credit practice" }).filter({ visible: true });
  await expect(row).toContainText("Done · 100%");
  const next = page.getByTestId("up-next").filter({ visible: true });
  await expect(next).not.toContainText("Full credit practice");
  await expect(next.getByTestId("up-next-item").filter({ hasText: LAB }).getByTestId("up-next-status")).toHaveText("Missing");

  await page.goto(`/classes/${f.courseId}`);
  const overview = page.getByTestId("up-next").filter({ visible: true });
  const lab = overview.getByTestId("date-row").filter({ hasText: LAB });
  await expect(lab).toContainText("Missing");
  await expect(lab).not.toContainText("Late");
  await expect(overview).not.toContainText("Full credit practice");
});

test("3. an observer's copy of the class says the same", async ({ page }) => {
  await signIn(page, f.parent.email);
  await page.goto(`/family/${f.student.id}/classes/${f.courseId}`);
  const work = page.getByTestId("family-work").filter({ visible: true });
  await expect(work).toContainText("Half done practice");
  await expect(work.getByTestId("date-row").filter({ hasText: LAB })).toContainText("Missing");
  await expect(work).not.toContainText("Full credit practice");
});
