import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { closeTour, settled, unit } from "./helpers";

// Unit videos, V1 (docs/unit-videos-design.md; docs/review/unit-videos.md):
// the teacher adds a video from a link, sets it up and assigns it; the
// student finds it in the unit and on Home, watches, leaves, comes back to
// the same second, can't skip ahead past what they've watched, and finishes.
// The video is a 14-second clip from e2e/fixtures/clip.webm, served at a
// made-up https address so nothing leaves this computer.

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
const CLIP = readFileSync(path.join(__dirname, "fixtures", "clip.webm"));

/** Serves the clip at https://media.example.org/…, with byte ranges so the player can seek. */
async function serveClip(ctx: BrowserContext | Page) {
  await ctx.route("https://media.example.org/**", async (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()["range"] ?? "");
    const total = CLIP.length;
    if (!range) {
      await route.fulfill({ status: 200, body: CLIP, headers: { "content-type": "video/webm", "accept-ranges": "bytes" } });
      return;
    }
    const from = Number(range[1]);
    const to = range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    await route.fulfill({
      status: 206,
      body: CLIP.subarray(from, to + 1),
      headers: {
        "content-type": "video/webm",
        "accept-ranges": "bytes",
        "content-range": `bytes ${from}-${to}/${total}`,
      },
    });
  });
}

const seconds = async (page: Page) => {
  const text = (await page.getByTestId("video-time").textContent()) ?? "";
  const m = /(\d+):(\d\d)/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};

let title = "";
let teacherVideoUrl = "";

test("1. the teacher adds a video from a link, sets it up and assigns it", async ({ browser, browserName }) => {
  title = `Forces intro (${browserName} ${seed.tag})`;
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  const moles = unit(page, "Unit 2: Moles");
  await moles.locator("summary", { hasText: "+ Add to unit" }).click();
  await moles.getByRole("button", { name: /^Video here/ }).click();

  const panel = page.getByTestId("add-video");
  await expect(panel.getByRole("heading", { name: "Add a video to Unit 2: Moles" })).toBeVisible();
  // A link STEMwise can't play: a plain message, and nothing to add.
  await page.getByTestId("video-link").fill("https://www.tiktok.com/@someone/video/123");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-link-error")).toContainText("STEMwise can play YouTube and Vimeo links");
  await expect(page.getByTestId("add-video-submit")).toBeDisabled();

  await page.getByTestId("video-link").fill("https://media.example.org/clips/forces-intro.webm");
  await page.getByTestId("video-link").press("Enter");
  await expect(page.getByTestId("video-link-preview")).toContainText("Video file");
  await expect(page.getByTestId("video-title")).toHaveValue("forces intro");
  await page.getByTestId("video-title").fill(title);
  await page.getByTestId("add-video-submit").click();

  // The video's own page, on "Video & questions".
  await expect(page).toHaveURL(/\/classes\/[^/]+\/videos\/[^/?]+/);
  teacherVideoUrl = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByTestId("video-no-questions")).toContainText("won't count toward the grade until you add a question");
  // The length comes from the player once it loads.
  await expect(page.getByTestId("video-time")).toContainText("0:14", { timeout: 30_000 });

  // A note for students saves by itself.
  await page.getByTestId("video-note").fill("Watch for the three kinds of force.");
  await page.getByTestId("video-note").blur();
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // Settings: defaults, and a change shows "not the default".
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByTestId("video-graded")).toContainText("Not graded");
  await page.getByTestId("video-max-speed").selectOption("1.5");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");
  await expect(page.getByText("Not the default").first()).toBeVisible();
  await page.getByTestId("video-max-speed").selectOption("2");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  // Results before it's assigned.
  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByTestId("video-results-empty")).toContainText("Opens once assigned");

  // Periods & dates: assign to Period 2 only, due in three days.
  await page.getByRole("tab", { name: "Periods & dates" }).click();
  const planner = page.getByTestId("video-assign");
  for (const box of await planner.getByRole("checkbox").all()) {
    const label = (await box.locator("xpath=..").textContent()) ?? "";
    if (label.trim() !== p2.label) await box.uncheck();
  }
  const due = new Date(Date.now() + 3 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page
    .getByTestId("video-assign-due")
    .fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await expect(page.getByTestId("video-assign-submit")).toHaveText("Assign to 1 period");
  await page.getByTestId("video-assign-submit").click();
  await expect(page.getByTestId(`video-period-${p2.label}`)).toBeVisible();

  // On the Units tab: a Video in Unit 2, no longer a draft.
  await page.goto(`/classes/${chem.id}/units`);
  await expect(unit(page, "Unit 2: Moles").getByRole("link", { name: title })).toBeVisible();
  await ctx.close();
});

test("2. the student finds it, watches, comes back to the same second, and finishes", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  await serveClip(ctx);
  const page = await ctx.newPage();

  // Home: in what's due next.
  await page.goto("/");
  await closeTour(page);
  await settled(page);
  const onHome = page.locator('[data-testid="student-assignment"][data-kind="video"]').filter({ hasText: title });
  await expect(onHome).toBeVisible();
  await expect(onHome).toContainText("Video");

  // The class page: in Unit 2, and it opens the video.
  await page.goto(`/classes/${p2.id}`);
  const row = page.locator('[data-kind="video"]').filter({ hasText: title });
  await expect(row).toBeVisible();
  await row.getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("Watch for the three kinds of force.")).toBeVisible();
  await expect(page.getByTestId("video-status")).toHaveText("Not started");
  await expect(page.getByTestId("start-watching")).toHaveText("Start watching");
  await expect(page.getByTestId("video-skeleton")).toHaveCount(0, { timeout: 30_000 });

  // Watch a few seconds, then pause: the place saves.
  await page.getByTestId("start-watching").click();
  await expect.poll(() => seconds(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(4);
  await page.getByTestId("video-play").click();
  await expect(page.getByTestId("video-status")).toHaveText("Watching");
  await expect(page.getByTestId("video-save-state")).toHaveText("✓ Your place is saved");
  const stoppedAt = await seconds(page);

  // Skipping ahead past what they've watched stops there, and says why.
  await page.getByTestId("video-player").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("video-notice")).toContainText("You can skip ahead to parts you've watched.");
  expect(await seconds(page)).toBeLessThanOrEqual(stoppedAt + 1);

  // Leave and come back: the same second.
  await page.reload();
  await expect(page.getByTestId("start-watching")).toHaveText(/^Keep watching from 0:0\d$/);
  const resumeText = (await page.getByTestId("start-watching").textContent()) ?? "";
  expect(Number(/0:0(\d)/.exec(resumeText)![1])).toBeGreaterThanOrEqual(stoppedAt - 1);
  await expect(page.getByTestId("video-skeleton")).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => seconds(page)).toBeGreaterThanOrEqual(stoppedAt - 1);

  // Watch the rest at 2×: watched, with a receipt.
  await page.getByTestId("video-speed").selectOption("2");
  await page.getByTestId("start-watching").click();
  await expect(page.getByTestId("video-status")).toHaveText("Watched", { timeout: 30_000 });
  await expect(page.getByTestId("video-watched")).toContainText("You watched this video");
  await expect(page.getByTestId("video-save-state")).toHaveText("✓ Your place is saved");
  await page.reload();
  await expect(page.getByTestId("video-status")).toHaveText("Watched");
  await expect(page.getByTestId("start-watching")).toHaveText("Watch again");
  await ctx.close();
});

test("3. the teacher sees who's watched it", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto(`${teacherVideoUrl}?tab=results`);
  await expect(page.getByTestId("video-count-watched")).toHaveText("1");
  await expect(page.getByTestId("video-student-row").filter({ hasText: "Watched" })).toHaveCount(1);

  // The progress endpoint: JSON only, and only students' own progress.
  const plain = await page.request.post("/api/video-progress", {
    headers: { "content-type": "text/plain" },
    data: JSON.stringify({ assignmentId: crypto.randomUUID(), position: 1, segments: [] }),
  });
  expect(plain.status()).toBe(415);
  const asTeacher = await page.request.post("/api/video-progress", {
    data: { assignmentId: crypto.randomUUID(), position: 1, segments: [[0, 1]] },
  });
  expect(asTeacher.status()).toBe(403);
  await ctx.close();
});
