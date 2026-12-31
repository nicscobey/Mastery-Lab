import { readFileSync } from "node:fs";
import { expect, test, type Download, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { gradeInDb, seedGraderClass, setReleaseInDb, type GraderClass } from "./grader-seed";
import { acceptConfirm, closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// G2, what the student sees (docs/review/grader-student-view.md): before
// scores are shown, "Not scored yet"; the teacher shows them, and downloads
// one copy and the period's zip, each with the comments drawn in; then the
// student sees the score, the rubric rows, the note and the numbered
// comments, which jump to their pins; downloads a copy; and at phone width
// the work comes first, the comments below; and a hand-in opened a second
// time without a reload (7). Its own class of 2 students
// who each handed in 2 pages (e2e/grader-seed.ts); the first is graded.

test.describe.configure({ mode: "serial" });

let g: GraderClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  g = await seedGraderClass({ students: 2, pages: 2, label: `g56-${browserName}` });
  await setReleaseInDb(g, "manual");
  await gradeInDb(g, g.students[0].id, {
    rubric: [3, 6],
    total: 9,
    note: "Neat work. Check the labels.",
    marks: [
      { page: 1, kind: "comment", color: "red", shape: { x: 0.3, y: 0.2 }, body: "Label the nucleus", number: 1 },
      { page: 1, kind: "box", color: "blue", shape: { x: 0.1, y: 0.5, w: 0.4, h: 0.2 } },
      { page: 2, kind: "check", color: "green", shape: { x: 0.6, y: 0.3 } },
      { page: 2, kind: "comment", color: "red", shape: { x: 0.5, y: 0.85 }, body: "Units? (μm)", number: 2 },
    ],
  });
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** How many computers they're signed in on; `end` signs them out of all of them, as the sign-in service sees it. */
async function sessionsOf(userId: string, end = false): Promise<number> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-56-sessions");
  try {
    if (end) await s.owner("delete from auth.sessions where user_id = $1", [userId]);
    return (await s.owner("select count(*)::int as n from auth.sessions where user_id = $1", [userId]))[0].n;
  } finally {
    await s.close();
  }
}

async function pdfPages(d: Download): Promise<number> {
  const bytes = readFileSync((await d.path())!);
  return (await PDFDocument.load(bytes)).getPageCount();
}

test("1. before the teacher shows scores, the student sees “Not scored yet” and their work as handed in", async ({ page }) => {
  await signIn(page, g.students[0].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await expect(page.getByTestId("receipt-score")).toContainText("Not scored yet");
  await expect(page.getByTestId("feedback")).toHaveCount(0);
  await expect(page.getByText("What your teacher sees")).toBeVisible();
  // Nothing of the teacher's reaches the page before then.
  await expect(page.locator("body")).not.toContainText("Label the nucleus");
  await expect(page.locator("body")).not.toContainText("Neat work");
});

test("2. the teacher shows scores, downloads one copy and the period's zip, each with comments", async ({ page }) => {
  await signIn(page, g.teacherEmail);
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}?tab=results`);
  await page.getByTestId("hand-in-show-scores").click();
  await acceptConfirm(page);
  await expect(page.getByTestId("hand-in-released")).toBeVisible();

  // The zip: both students, by name, each PDF with a comments page added.
  const zipped = page.waitForEvent("download");
  await page.getByTestId("hand-in-download-all").click();
  const zip = await zipped;
  expect(zip.suggestedFilename()).toBe("Cell diagram.zip");
  const files = unzipSync(readFileSync((await zip.path())!));
  expect(Object.keys(files)).toEqual(g.students.map((s) => `${s.name} - Cell diagram.pdf`));
  for (const bytes of Object.values(files)) expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
  await expect(page.getByTestId("hand-in-download-all")).toHaveText("Download all (zip)");

  // One student's copy from the grader (the graded one; Grade opens the first not graded).
  await page.goto(`/classes/${g.courseId}/hand-ins/${g.handInId}/grade?period=${g.periodId}&student=${g.students[0].id}`);
  await expect(page.getByTestId("grader")).toBeVisible();
  await expect(page.getByTestId("grader-student").locator("option:checked")).toHaveText(`${g.students[0].name} ✓`);
  const one = page.waitForEvent("download");
  await page.getByTestId("grader-download").click();
  const copy = await one;
  expect(copy.suggestedFilename()).toBe(`${g.students[0].name} - Cell diagram.pdf`);
  expect(await pdfPages(copy)).toBe(3);
});

test("3. the student sees the score, rubric, note and comments; a comment jumps to its pin; download with comments", async ({ page }) => {
  await signIn(page, g.students[0].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await expect(page.getByTestId("receipt-score")).toHaveText("9 of 10 points · 90%");
  await expect(page.getByTestId("rubric-result-row")).toContainText(["Labels3 of 4", "Drawing6 of 6"]);
  await expect(page.getByTestId("feedback-note")).toHaveText("Neat work. Check the labels.");
  await expect(page.getByTestId("feedback-comments-heading")).toHaveText("Comments on your work (2)");
  await expect(page.getByTestId("feedback-comment")).toHaveCount(2);
  await expect(page.getByTestId("feedback-comment").nth(1)).toContainText("Units? (μm)");

  // The work, read only, with both pins and the other marks.
  const work = page.getByTestId("feedback-work");
  await expect(work.getByTestId("grader-page")).toHaveCount(2);
  await expect(work.getByTestId("mark-pin")).toHaveCount(2);
  await expect(work.getByTestId("mark-stamp")).toHaveCount(1);
  // "Hand in again" stays while it's open.
  await expect(page.getByTestId("hand-in-again")).toBeVisible();

  // Comment 2 (bottom of page 2) jumps to its pin, by keyboard too.
  const pin2 = work.locator('[data-testid="mark-pin"][data-number="2"]');
  await page.getByTestId("feedback-comment").nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(pin2).toBeInViewport();

  const one = page.waitForEvent("download");
  await page.getByTestId("download-with-comments").click();
  const copy = await one;
  expect(copy.suggestedFilename()).toBe("Cell diagram - with comments.pdf");
  expect(await pdfPages(copy)).toBe(3);
});

test("4. at phone width the work comes first, the comments below, and nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, g.students[0].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  const work = page.getByTestId("feedback-work");
  await expect(work.getByTestId("mark-pin")).toHaveCount(2);
  const workBox = (await work.boundingBox())!;
  const panelBox = (await page.getByTestId("feedback-panel").boundingBox())!;
  expect(panelBox.y).toBeGreaterThan(workBox.y + workBox.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  // Tapping comment 1 scrolls back up to its pin. Both pages are drawn first: the list moves while they take their size.
  await page.getByTestId("feedback-comment").first().scrollIntoViewIfNeeded();
  await expect(work.locator('[data-testid="grader-page"][data-drawn="true"]')).toHaveCount(2, { timeout: 15_000 });
  await page.getByTestId("feedback-comment").first().click();
  await expect(work.locator('[data-testid="mark-pin"][data-number="1"]')).toBeInViewport();
});

test("5. handing in again keeps the scored version's feedback under “Handed in before”; an ungraded student sees no score", async ({ page }) => {
  await signIn(page, g.students[0].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await page.getByTestId("hand-in-again").click();
  await expect(page.getByTestId("hand-in-draft")).toBeVisible();
  const earlier = page.getByTestId("earlier-version");
  await expect(earlier).toContainText("9 of 10 points · 90%");
  await earlier.getByTestId("earlier-feedback-toggle").click();
  await expect(earlier.getByTestId("feedback-comment")).toHaveCount(2);
  await expect(earlier.getByTestId("feedback-note")).toHaveText("Neat work. Check the labels.");

  await page.context().clearCookies();
  await signIn(page, g.students[1].email);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await expect(page.getByTestId("receipt-score")).toContainText("Not scored yet");
  await expect(page.getByTestId("feedback")).toHaveCount(0);
});

test("6. signing out on one computer leaves the other signed in, and its hand-in open", async ({ page, browser }) => {
  const { email, id } = g.students[1];
  const path = `/hand-ins/${g.assignmentId}`;
  await signIn(page, email);
  const other = await (await browser.newContext()).newPage();
  await signIn(other, email);
  await closeTour(other);
  const before = await sessionsOf(id);
  const menu = other.getByTestId("person-menu").filter({ visible: true });
  await expect(async () => {
    if (!(await menu.isVisible())) await other.locator("aside [data-tour='nav-profile']").click();
    await expect(menu).toBeVisible({ timeout: 1000 });
  }).toPass();
  await menu.getByRole("button", { name: "Sign out" }).click();
  await expect(other).toHaveURL(/\/login/);
  await other.context().close();
  expect(await sessionsOf(id)).toBe(before - 1);
  await page.goto(path);
  await expect(page.getByTestId("receipt-score")).toBeVisible();

  // The sign-in service no longer answers for them: their page still opens until the hourly check.
  await sessionsOf(id, true);
  await page.goto(path);
  await expect(page.getByTestId("receipt-score")).toBeVisible();
});

/** The PDF's first page, drawn. */
const drawn = (page: Page) => expect(page.getByTestId("pdf-page").filter({ visible: true }).first()).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });

test("7. left by a link and opened again, a hand-in shows its pages each time", async ({ page }) => {
  await signIn(page, g.students[1].email);
  await closeTour(page);
  await page.goto(`/hand-ins/${g.assignmentId}`);
  await drawn(page);
  const name = (await page.locator("h1").filter({ visible: true }).innerText()).trim();
  await page.evaluate(() => Object.assign(window, { sameLoad: true }));
  for (let i = 0; i < 2; i++) {
    await page.locator("main").getByRole("link", { name: /^←/ }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/classes\//);
    await page.getByRole("link", { name, exact: true }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/hand-ins/${g.assignmentId}`));
    await expect(page.getByTestId("receipt-score")).toBeVisible();
    await drawn(page);
  }
  // With no load of the whole page in between.
  expect(await page.evaluate(() => "sameLoad" in window)).toBe(true);
});
