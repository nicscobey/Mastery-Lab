import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";
import { closeTour, settled, unit } from "./helpers";

// Webcam and phone handoff, H2 (docs/hand-in-grader-calendar-design.md,
// Part 1; docs/review/hand-in-camera.md): the student takes pages with the
// computer's camera (a fake camera that films printed lines: the meter says
// sharp, Take picture turns on, and it takes one by itself when steady), a
// refused camera gives a plain message, and a phone that types the short code
// at /h (no sign-in) sees only the first name and the title, sends a photo
// that shows up on the computer "from phone", and is refused once the work is
// handed in. Wrong codes are refused too.

test.describe.configure({ mode: "serial" });

const chem = seed.chem;
const p2 = chem.periods[0];
const photo = path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", "sharp-1.jpg");
let title = "";
let studentUrl = "";

const cards = (page: Page) => page.getByTestId("draft-page");

/** A fake camera: black lines of "writing" on white paper, redrawn every frame. */
async function fakeCamera(page: Page, mode: "sharp" | "denied") {
  await page.addInitScript((m) => {
    const fake = async () => {
      if (m === "denied") throw new DOMException("Permission denied", "NotAllowedError");
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d")!;
      const draw = () => {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 640, 480);
        ctx.fillStyle = "#000";
        ctx.font = "22px sans-serif";
        for (let y = 40; y < 470; y += 30) ctx.fillText("2 H2 + O2 -> 2 H2O   n = m / M = 4.0 g / 2.0 g/mol", 20, y);
        requestAnimationFrame(draw);
      };
      draw();
      return canvas.captureStream(30);
    };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: fake } });
  }, mode);
}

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
  for (const box of await planner.getByRole("checkbox").all()) {
    const label = (await box.locator("xpath=..").textContent()) ?? "";
    if (label.trim() !== p2.label) await box.uncheck();
  }
  const due = new Date(Date.now() + 3 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("hand-in-assign-due").fill(`${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T15:00`);
  await page.getByTestId("hand-in-assign-submit").click();
  await expect(page.getByTestId(`hand-in-period-${p2.label}`)).toBeVisible();
  await ctx.close();
});

test("2. the computer's camera: sharp lines turn Take picture on, and it takes one by itself", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: authFile("student") });
  const page = await ctx.newPage();
  await fakeCamera(page, "sharp");
  await page.goto("/");
  await closeTour(page);
  await settled(page);
  await page.locator('[data-testid="student-assignment"][data-kind="handin"]').filter({ hasText: title }).getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  studentUrl = new URL(page.url()).pathname;

  await page.getByTestId("use-webcam").click();
  await expect(page.getByTestId("webcam-video")).toBeVisible();
  await expect(page.getByTestId("webcam-status")).toHaveAttribute("data-problem", "", { timeout: 15_000 });
  await expect(page.getByTestId("webcam-take")).toBeEnabled();
  await page.getByTestId("webcam-take").click();
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(1, { timeout: 30_000 });
  await expect(cards(page).nth(0)).toContainText("from this camera");
  await expect(cards(page).nth(0)).toHaveAttribute("data-problem", "");

  // Taken by itself after a steady second.
  await page.getByTestId("webcam-auto").check();
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(2, { timeout: 30_000 });
  await page.getByTestId("webcam-auto").uncheck();
  await expect(page.getByTestId("webcam-taken")).toContainText("pictures taken");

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

  // On the computer: the page arrives by itself.
  await expect(page.getByTestId("phone-received")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="draft-page"][data-state="saved"]')).toHaveCount(3, { timeout: 30_000 });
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
