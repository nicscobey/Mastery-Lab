import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { acceptConfirm, closeTour, unit } from "./helpers";
import { serveClip } from "./video-clip";

// Unit videos, V3 (docs/unit-videos-design.md; docs/review/unit-video-results.md):
// the Results tab (tiles, what needs attention, each question's results,
// written answers, the student detail with an extra try and Excuse); a new
// right answer after students answered waits as "Not applied yet" (Undo /
// Apply to N scores); an answer sent while offline waits and goes when the
// connection comes back; and a link that stops working (a student's player
// reports it, the teacher excuses it, earned scores stay).

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
const p3 = chem.periods[1];
let title = "";
let teacherVideoUrl = "";

async function addQuestion(page: Page, q: { at: string; prompt: string; reflection?: boolean; choices?: string[]; right?: number }) {
  await page.getByTestId("add-question").click();
  const editor = page.getByTestId("question-editor");
  if (q.reflection) await editor.getByLabel("Written answer (not graded)").check();
  await editor.getByTestId("question-at").fill(q.at);
  await editor.getByTestId("question-prompt-box").fill(q.prompt);
  if (q.choices) {
    for (const [i, c] of q.choices.entries()) await editor.getByTestId("question-choice-box").nth(i).fill(c);
    await editor.getByTestId("question-correct").nth(q.right ?? 0).check();
  }
  await editor.getByTestId("question-save").click();
  await expect(editor.getByRole("heading", { name: `Question at ${q.at}` })).toBeVisible();
  await editor.getByRole("button", { name: "Close" }).click();
}

test("1. the teacher makes a video with a question and a written answer, and assigns it to two periods", async ({ browser, browserName }) => {
  title = `Forces review (${browserName} ${seed.tag})`;
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  const moles = unit(page, "Unit 2: Moles");
  await moles.locator("summary", { hasText: "+ Add to unit" }).click();
  await moles.getByRole("button", { name: /^Video here/ }).click();
  await page.getByTestId("video-link").fill("https://media.example.org/clips/forces-review.webm");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-link-preview")).toContainText("Video file");
  await page.getByTestId("video-title").fill(title);
  await page.getByTestId("add-video-submit").click();
  await expect(page).toHaveURL(/\/classes\/[^/]+\/videos\/[^/?]+/);
  teacherVideoUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("video-time")).toContainText("0:14", { timeout: 30_000 });

  await addQuestion(page, { at: "0:03", prompt: "How many kinds of force?", choices: ["One", "Two", "Three", "Four"], right: 2 });
  await addQuestion(page, { at: "0:07", prompt: "What surprised you?", reflection: true });

  // A right answer on a later try earns half.
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByTestId("video-credit").getByLabel("Half points").check();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // Due tomorrow, in Period 2 and Period 3.
  await page.getByRole("tab", { name: "Periods & dates" }).click();
  const planner = page.getByTestId("video-assign");
  for (const box of await planner.getByRole("checkbox").all()) {
    const label = ((await box.locator("xpath=..").textContent()) ?? "").trim();
    if (label === p2.label || label === p3.label) await box.check();
    else await box.uncheck();
  }
  const due = new Date(Date.now() + 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("video-assign-due").fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:00`);
  await expect(page.getByTestId("video-assign-submit")).toHaveText(/^Open to Periods .+ now$/);
  await page.getByTestId("video-assign-submit").click();
  await acceptConfirm(page);
  await expect(page.getByTestId(`video-period-${p3.label}`)).toBeVisible();
  await ctx.close();
});

test("2. the student answers wrong then right, and writes an answer while offline: it waits and saves", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`/classes/${p2.id}/work`);
  await closeTour(page);
  await page.locator('[data-kind="video"]').filter({ hasText: title }).getByRole("link").first().click();
  await expect(page.getByTestId("video-skeleton")).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId("start-watching").click();

  const question = page.getByTestId("video-question");
  await expect(question).toContainText("How many kinds of force?", { timeout: 20_000 });
  await question.getByLabel("Two").check();
  await question.getByTestId("video-check").click();
  await expect(page.getByTestId("video-result")).toContainText("Not quite.");
  await page.getByTestId("video-rewatch").click();
  await expect(question).toContainText("How many kinds of force?", { timeout: 20_000 });
  await question.getByLabel("Three").check();
  await question.getByTestId("video-check").click();
  await expect(page.getByTestId("video-result")).toContainText("✓ Right!");
  await page.getByTestId("video-continue").click();

  // Offline at the written answer: "Not saved, retrying…", then it saves once back online.
  await expect(question).toContainText("What surprised you?", { timeout: 20_000 });
  await question.getByTestId("video-reflection").fill("That friction is a force.");
  await ctx.setOffline(true);
  await question.getByTestId("video-check").click();
  await expect(question.getByTestId("video-check")).toHaveText("Not saved, retrying…");
  await ctx.setOffline(false);
  await expect(question).toContainText("✓ Saved. Your teacher will read it.", { timeout: 30_000 });
  await page.getByTestId("video-continue").click();
  await expect(page.getByTestId("video-score")).toContainText("0.5 of 1 point", { timeout: 20_000 });
  await ctx.close();
});

test("3. Results: tiles, needs attention, each question, written answers; an extra try and Excuse", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`${teacherVideoUrl}?tab=results`);
  await expect(page.getByTestId("video-tile-finished")).toHaveText("1");
  await expect(page.getByTestId("video-tile-average")).toHaveText("50%");
  // Lena (Period 3) hasn't started, and it's due tomorrow. (Who else is in
  // Period 3 depends on the specs that ran before this one.)
  const attention = page.getByTestId("video-not-started");
  await expect(attention).toContainText(seed.students.lena.name);
  // Message N: a new Gmail message to them in Bcc, in the teacher's own account, with the video's title.
  const gmail = attention.getByTestId("video-not-started-message-gmail");
  await expect(gmail).toContainText(/^Message \d+ students?/);
  await expect(gmail).toHaveAttribute("target", "_blank");
  const url = new URL((await gmail.getAttribute("href"))!);
  expect(url.pathname).toBe(`/mail/u/${encodeURIComponent(seed.teacher.email)}/`);
  expect(url.searchParams.get("bcc")?.split(",")).toContain(seed.lena.email.toLowerCase());
  expect(url.searchParams.get("bcc")?.split(",")).not.toContain(seed.student.email.toLowerCase());
  expect(url.searchParams.get("to")).toBeNull();
  expect(url.searchParams.get("su")).toBe(title);
  await expect(attention.getByTestId("video-not-started-message-mailto")).toHaveAttribute("href", /^mailto:\?bcc=/);

  const results = page.getByTestId("video-question-result");
  await expect(results.first()).toContainText("0% right on the first try (1 student)");
  await expect(results.first()).toContainText("most common wrong answer: Two (1)");
  await results.nth(1).getByTestId("video-reflections-open").click();
  await expect(page.getByTestId("video-reflections")).toContainText("That friction is a force.");
  // Avery rewatched 0:00–0:03 after the wrong answer.
  await expect(page.getByTestId("video-rewatch-strip")).toBeVisible();

  // Avery's answers; an extra try.
  const avery = page.getByTestId("video-student-row").filter({ hasText: seed.students.avery.name });
  await avery.getByTestId("video-student-open").click();
  const detail = page.getByTestId("video-student-detail");
  await expect(detail).toContainText("Try 1: Two not right");
  await expect(detail).toContainText("Try 2: Three ✓ right");
  await detail.getByTestId("video-student-extra-try").click();
  await expect(detail.getByTestId("video-student-tries")).toHaveText("3 tries per question (1 extra)");

  // Excuse another Period 3 student (not Lena, who's needed below):
  // Excused, and no longer needing attention.
  await page.getByTestId("video-results-period").selectOption({ label: p3.label });
  const other = page.getByTestId("video-student-row").filter({ hasNotText: seed.students.lena.name }).first();
  const name = ((await other.getByTestId("video-student-open").textContent()) ?? "").replace(/[▴▾]/g, "").trim();
  await expect(attention).toContainText(name);
  await other.getByTestId("video-student-open").click();
  await page.getByTestId("video-student-detail").getByTestId("video-student-excuse").click();
  const excused = page.getByTestId("video-student-row").filter({ hasText: name });
  await expect(excused.getByTestId("video-student-status")).toHaveText("Excused");
  await expect(attention).not.toContainText(name);
  await ctx.close();
});

test("4. a new right answer after students answered waits: Undo, then Apply to 1 score", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(teacherVideoUrl);
  // An assigned video opens on Periods & dates.
  await page.getByRole("tab", { name: /Video/ }).first().click();
  await expect(page.getByTestId("video-time")).toContainText("0:14", { timeout: 30_000 });
  await page.getByTestId("question-marker").first().click();
  const editor = page.getByTestId("question-editor");
  await expect(editor.getByTestId("question-answered-note")).toContainText("1 student has answered this.");
  // "Two" is right after all: Avery's first try becomes right (full points instead of half).
  await editor.getByTestId("question-correct").nth(1).check();
  await editor.getByTestId("question-save").click();
  await expect(editor.getByTestId("question-pending")).toContainText("Not applied yet: a new right answer (Two)");
  const bar = page.getByTestId("video-pending");
  await expect(bar).toContainText("This changes 1 student's score.");

  await bar.getByTestId("video-pending-undo").click();
  await expect(bar).toHaveCount(0);
  await expect(editor.getByTestId("question-pending")).toHaveCount(0);

  await editor.getByTestId("question-correct").nth(1).check();
  await editor.getByTestId("question-save").click();
  await expect(bar.getByTestId("video-pending-apply")).toHaveText("Apply to 1 score");
  await bar.getByTestId("video-pending-apply").click();
  await expect(bar).toHaveCount(0);

  await page.getByRole("tab", { name: "Results" }).click();
  const avery = page.getByTestId("video-student-row").filter({ hasText: seed.students.avery.name });
  await expect(avery.getByTestId("video-student-score")).toHaveText("1 of 1 point");
  await ctx.close();
});

test("5. a link that stops working: the student's player reports it; Excuse it; earned scores stay", async ({ browser }) => {
  // Lena's player can't load the file (the link stopped working).
  const lenaCtx = await browser.newContext({ storageState: authFile("lena") });
  await lenaCtx.route("https://media.example.org/**", (route) => route.fulfill({ status: 404, body: "gone" }));
  const lena = await lenaCtx.newPage();
  await lena.goto(`/classes/${p3.id}/work`);
  await closeTour(lena);
  await lena.locator('[data-kind="video"]').filter({ hasText: title }).getByRole("link").first().click();
  await expect(lena.getByText("This video isn't available. Your teacher has been told.")).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    await lena.reload();
    await expect(lena.getByTestId("video-problem-note")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });

  // The teacher sees it on every tab, excuses it, and marks it working again.
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`${teacherVideoUrl}?tab=results`);
  const problem = page.getByTestId("video-problem");
  await expect(problem).toContainText("This video stopped working.");
  await problem.getByTestId("video-problem-excuse").click();
  await expect(problem).toContainText("It's excused for everyone who hadn't finished.");
  await page.getByTestId("video-results-period").selectOption({ label: p3.label });
  const lenaRow = page.getByTestId("video-student-row").filter({ hasText: seed.students.lena.name });
  await expect(lenaRow.getByTestId("video-student-status")).toHaveText("Excused");
  await page.getByTestId("video-results-period").selectOption({ label: p2.label });
  const avery = page.getByTestId("video-student-row").filter({ hasText: seed.students.avery.name });
  await expect(avery.getByTestId("video-student-status")).toHaveText("Finished");
  await expect(avery.getByTestId("video-student-score")).toHaveText("1 of 1 point");
  await problem.getByTestId("video-problem-clear").click();
  await expect(problem).toHaveCount(0);

  // Lena: excused, and it isn't due for her any more.
  await lena.reload();
  await expect(lena.getByTestId("video-excused-note")).toContainText("Your teacher excused this video");
  await lena.goto(`/classes/${p3.id}/work`);
  await expect(lena.locator('[data-kind="video"]').filter({ hasText: title })).toContainText("Excused");
  await lenaCtx.close();
  await ctx.close();
});
