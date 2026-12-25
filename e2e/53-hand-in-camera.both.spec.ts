import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { acceptConfirm, closeTour, settled, unit } from "./helpers";

// Webcam and phone handoff, H2 (docs/hand-in-grader-calendar-design.md,
// Part 1; docs/review/hand-in-camera.md): the student takes pages with the
// computer's camera (a fake camera that films a person, then a page held up:
// nothing is taken with no page in view, then one picture per page, cropped to
// the page), a
// refused camera gives a plain message, and a phone that types the short code
// at /h (no sign-in) sees only the first name and the title, sends a photo
// that shows up on the computer "from phone", and is refused once the work is
// handed in. Wrong codes are refused too.

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
const photo = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "sharp-1.jpg");
const blurryDesk = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "blurry-desk.jpg");
const paused = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "paused-1.jpg");
let title = "";
let studentUrl = "";

const cards = (page: Page) => page.getByTestId("draft-page");

/** A fake camera: someone in a room, who holds up a page of writing when `window.holdPage` is true. */
async function fakeCamera(page: Page, mode: "live" | "denied") {
  await page.addInitScript((m) => {
    const fake = async () => {
      if (m === "denied") throw new DOMException("Permission denied", "NotAllowedError");
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext("2d")!;
      const oval = (x: number, y: number, rx: number, ry: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      };
      const draw = () => {
        // A room, or a classroom's white wall, a little lighter than the page.
        ctx.fillStyle = (window as unknown as { whiteWall?: boolean }).whiteWall ? "#dcdbd6" : "#8a8378";
        ctx.fillRect(0, 0, 1280, 720);
        // A poster with sharp print behind them: the whole picture is "sharp" with no page in it.
        ctx.fillStyle = "#3a5a7a";
        ctx.fillRect(40, 60, 260, 330);
        ctx.fillStyle = "#fff";
        ctx.font = "26px sans-serif";
        for (let y = 100; y < 380; y += 32) ctx.fillText("PERIODIC TABLE", 55, y);
        oval(640, 760, 380, 270, "#e8e8e8"); // a white shirt
        oval(640, 250, 160, 200, "#32261e");
        oval(640, 300, 125, 170, "#d6a082");
        oval(590, 270, 18, 10, "#1e1919");
        oval(690, 270, 18, 10, "#1e1919");
        if ((window as unknown as { holdPage?: boolean }).holdPage) {
          ctx.save();
          ctx.translate(640, 370);
          ctx.rotate(0.05);
          ctx.fillStyle = (window as unknown as { whiteWall?: boolean }).whiteWall ? "#c8c6bf" : "#f4f2ea";
          ctx.fillRect(-240, -310, 480, 620);
          ctx.fillStyle = "#1d2a55";
          ctx.font = "22px sans-serif";
          // The last line is short, so a picture that's been turned over can be told apart.
          for (let y = -260; y < 290; y += 34) ctx.fillText(y < 280 ? "2 H2 + O2 -> 2 H2O   n = m / M = 2.0 mol" : "2 H2 + O2", -215, y);
          ctx.restore();
        }
        requestAnimationFrame(draw);
      };
      draw();
      return canvas.captureStream(30);
    };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: fake } });
  }, mode);
}

const holdPage = (page: Page, held: boolean) => page.evaluate((on) => void ((window as unknown as { holdPage: boolean }).holdPage = on), held);

test("1. the teacher assigns a hand-in to Period 2", async ({ browser, browserName }) => {
  title = `Lab photos (${browserName} ${seed.tag})`;
  const ctx = await browser.newContext({ storageState: authFile("teacher") });
  const page = await ctx.newPage();
  await page.goto(`/classes/${chem.id}/units`);
  await closeTour(page);
  const moles = unit(page, "Unit 2: Moles");
  await moles.locator("summary", { hasText: "+ Add to unit" }).click();
  await moles.getByRole("menuitem", { name: /^Hand-in here/ }).click();
  // The page drops ?new=1 once it has selected the name (builder-shell), so either address is right here.
  await expect(page).toHaveURL(/\/classes\/[^/]+\/hand-ins\/[0-9a-f-]{36}(\?new=1)?$/);
  await page.getByTestId("handin-name").fill(title);
  await page.getByTestId("handin-name").press("Tab");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  await page.getByRole("tab", { name: "Periods & dates" }).click();
  const planner = page.getByTestId("hand-in-assign");
  await planner.getByRole("checkbox", { name: p2.label, exact: true }).check();
  const due = new Date(Date.now() + 3 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("hand-in-assign-due").fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await page.getByTestId("hand-in-assign-submit").click();
  await acceptConfirm(page, `Open to ${p2.label} now? Students can start right away.`);
  await expect(page.getByTestId(`hand-in-period-${p2.label}`)).toBeVisible();
  await ctx.close();
});

test("2. the computer's camera: nothing is taken with no page in view, then one picture per page, cropped to it", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  const page = await ctx.newPage();
  await fakeCamera(page, "live");
  await page.goto("/my-work");
  await closeTour(page);
  await settled(page);
  await page.locator('[data-testid="student-assignment"][data-kind="handin"]').filter({ hasText: title }).getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  studentUrl = new URL(page.url()).pathname;

  await page.getByTestId("use-webcam").click();
  await expect(page.getByTestId("webcam-video")).toBeVisible();
  const status = page.getByTestId("webcam-status");
  const saved = page.locator('[data-testid="draft-page"][data-state="saved"]');

  // Someone at the computer, with a sharp poster behind them, and no page: no picture by itself.
  await expect(page.getByTestId("webcam-auto")).toBeChecked();
  await expect(status).toContainText("Looking for a page", { timeout: 15_000 });
  await expect(page.getByTestId("webcam-take")).toHaveText("Take the whole picture anyway");
  await page.waitForTimeout(5000);
  await expect(page.getByTestId("webcam-taken")).toHaveCount(0);
  await expect(page.getByTestId("webcam-page")).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);

  // A page held up: found, outlined, and taken once however long it's held there.
  await holdPage(page, true);
  await expect(page.getByTestId("webcam-page")).toBeVisible({ timeout: 15_000 });
  // On screen it's a mirror, the outline with it.
  const mirror = page.getByTestId("webcam-mirror");
  await expect(mirror).toHaveCSS("transform", "matrix(-1, 0, 0, 1, 0, 0)");
  await expect(mirror.getByTestId("webcam-video")).toBeVisible();
  await expect(mirror.getByTestId("webcam-page")).toBeVisible();
  await expect(page.getByTestId("webcam-mirror-note")).toBeVisible();
  await expect(saved).toHaveCount(1, { timeout: 30_000 });
  await expect(status).toHaveAttribute("data-view", "taken");
  await page.waitForTimeout(5000);
  await expect(page.getByTestId("webcam-taken")).toHaveText("1 picture taken");
  await expect(cards(page).nth(0)).toContainText("from this camera");
  await expect(cards(page).nth(0)).toHaveAttribute("data-problem", "");

  // Only the page was kept: its shape (480 × 620, not the camera's 1280 × 720), and paper in every corner.
  const kept = await cards(page).nth(0).locator("img").first().evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const at = (x: number, y: number) => Math.min(...ctx.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data.slice(0, 3));
    /** Dark spots along the short last line, between two places across the page. */
    const ink = (from: number, to: number) => {
      let n = 0;
      for (let x = from; x < to; x += 0.004) for (let y = 0.925; y < 0.965; y += 0.004) if (at(x, y) < 130) n += 1;
      return n;
    };
    return { left: ink(0.05, 0.25), right: ink(0.75, 0.95), shape: c.width / c.height, corners: [at(0.04, 0.03), at(0.96, 0.03), at(0.96, 0.97), at(0.04, 0.97)] };
  });
  expect(kept.shape).toBeGreaterThan(0.7);
  expect(kept.shape).toBeLessThan(0.86);
  for (const c of kept.corners) expect(c).toBeGreaterThan(190);
  // The picture kept isn't a mirror: its short last line still starts at the left.
  expect(kept.left).toBeGreaterThan(10);
  expect(kept.right).toBe(0);

  // Taken away, and the next page held up: with "by itself" off, the button takes it.
  await holdPage(page, false);
  await expect(status).toHaveAttribute("data-view", "no-page");
  await page.getByTestId("webcam-auto").uncheck();
  await holdPage(page, true);
  await expect(status).toHaveAttribute("data-view", "ready");
  await page.getByTestId("webcam-take").click();
  await expect(saved).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByTestId("webcam-taken")).toHaveText("2 pictures taken");

  // In front of a white wall, the page a little darker than the wall: still found, and nothing without it.
  await holdPage(page, false);
  await page.evaluate(() => void ((window as unknown as { whiteWall: boolean }).whiteWall = true));
  await expect(status).toHaveAttribute("data-view", "no-page");
  await holdPage(page, true);
  await expect(status).toHaveAttribute("data-view", "ready");

  // Closing stops the camera; the pages stay in the draft after a reload.
  await page.getByTestId("webcam-close").click();
  await expect(page.getByTestId("webcam")).toHaveCount(0);
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(1)).toContainText("from this camera");
  await ctx.close();
});

test("3. a refused camera says what to do instead", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  const page = await ctx.newPage();
  await fakeCamera(page, "denied");
  await page.goto(studentUrl);
  await page.getByTestId("use-webcam").click();
  await expect(page.getByTestId("webcam-error")).toContainText("allow the camera in your browser's settings");
  await expect(page.getByTestId("webcam-error")).toContainText("Or choose files, or use your phone.");
  await ctx.close();
});

test("4. the phone: a short code, only the first name and title, a photo that shows up on the computer", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  const page = await ctx.newPage();
  await page.goto(studentUrl);
  await expect(cards(page)).toHaveCount(2);
  await page.getByTestId("use-phone").click();
  await expect(page.getByTestId("phone-qr")).toBeVisible();
  const code = (await page.getByTestId("phone-short-code").textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{3} [A-Z2-9]{3}$/);

  // The phone: no sign-in.
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const phone = await phoneCtx.newPage();
  // A link that was never a code: the database answered (no sign-in), and says so.
  await phone.goto(`/h/${"A".repeat(43)}`);
  await expect(phone.getByTestId("phone-dead")).toBeVisible();
  await phone.goto("/h");
  await phone.getByTestId("phone-code").fill("ZZZ 999");
  await phone.getByTestId("phone-code-submit").click();
  await expect(phone.getByTestId("phone-code-error")).toBeVisible();

  await phone.getByTestId("phone-code").fill(code.toLowerCase().replace(" ", ""));
  await phone.getByTestId("phone-code-submit").click();
  await expect(phone).toHaveURL(/\/h\/[^/]+$/);
  await expect(phone.getByTestId("phone-title")).toHaveText(title);
  await expect(phone.getByText("Taking photos for Avery")).toBeVisible();
  // Nothing else about the student reaches the phone, not even in the page's data.
  const html = await phone.content();
  expect(html).not.toContain(`Student ${seed.tag}`);
  expect(html).not.toContain(seed.student.email);
  await expect(phone.getByTestId("phone-pages")).toContainText("2 of 20 pages");

  await phone.getByTestId("phone-file-input").setInputFiles(photo);
  await expect(phone.getByTestId("phone-shot")).toHaveAttribute("data-state", "sent", { timeout: 30_000 });
  // It was cut to the page: the desk round it is gone (the photo is 1200 × 1600, its page about 1040 × 1440).
  await expect(phone.getByTestId("phone-shot")).toContainText("cropped to the page");

  // A blurry page on a desk that's in focus is still blurry, and stays on the phone.
  await phone.getByTestId("phone-file-input").setInputFiles(blurryDesk);
  await expect(phone.getByTestId("phone-shot").nth(1)).toHaveAttribute("data-state", "problem", { timeout: 30_000 });
  await expect(phone.getByTestId("phone-shot").nth(1)).toContainText("Too blurry to read. Take it again.");
  await expect(phone.getByTestId("phone-tip")).toBeVisible();

  // So is one taken while the hand moved, paused and moved.
  await phone.getByTestId("phone-file-input").setInputFiles(paused);
  await expect(phone.getByTestId("phone-shot").nth(2)).toHaveAttribute("data-state", "problem", { timeout: 30_000 });
  await expect(phone.getByTestId("phone-shot").nth(2)).toContainText("Too blurry to read. Take it again.");

  // With cropping off, the whole photo goes.
  await phone.getByTestId("crop-photos").uncheck();
  await phone.getByTestId("phone-file-input").setInputFiles(photo);
  await expect(phone.getByTestId("phone-shot").nth(3)).toHaveAttribute("data-state", "sent", { timeout: 30_000 });
  await expect(phone.getByTestId("phone-shot").nth(3)).not.toContainText("cropped");

  // On the computer: the pages arrive by themselves.
  await expect(page.getByTestId("phone-received")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(4, { timeout: 30_000 });
  await expect(cards(page).nth(2)).toContainText("from phone");
  await page.getByTestId("phone-panel-close").click();

  // Handed in: the phone's code stops.
  await page.getByTestId("hand-in-submit").click();
  await expect(page.getByTestId("hand-in-receipt")).toBeVisible({ timeout: 30_000 });
  await phone.reload();
  await expect(phone.getByTestId("phone-dead")).toBeVisible();
  await phone.goto("/h");
  await phone.getByTestId("phone-code").fill(code);
  await phone.getByTestId("phone-code-submit").click();
  await expect(phone.getByTestId("phone-code-error")).toBeVisible();
  await phoneCtx.close();
  await ctx.close();
});
