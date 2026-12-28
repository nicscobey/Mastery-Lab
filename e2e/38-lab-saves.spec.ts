import { expect, test, type Page } from "@playwright/test";
import { SALTY_SCRIPT } from "@/lib/labs/titration/salty-script";
import { attempts, box, endSignIn, saveUrl, signInAgain, start, type LabClass } from "./lab-saves";
import { authFile } from "./seed-data";

// The titration lab on the live site (docs/review/live-site-fixes-10.md): work
// that can't save, a sign-in that has ended, a new attempt, and its keys. The
// lessons' and quizzes' part is 85-lab-saves. These open the 3D lab again and
// again, so they run on the Mac only (e2e/lanes.mjs).

test.use({
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"], ignoreDefaultArgs: ["--disable-back-forward-cache"] },
});
// Without a GPU, each opening of the 3D lab takes over a minute.
test.setTimeout(540_000);

const labRun = (c: LabClass) => `/labs/titration/lab?mode=guided&assignment=${c.lab}`;
const status = (page: Page) => page.getByTestId("save-status");

async function ready(page: Page) {
  await page.getByTestId("enter-lab").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
}
async function enter(page: Page) {
  await ready(page);
  await page.getByTestId("lab-start").click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
}
/** Puts on the goggles, by keyboard. */
async function goggles(page: Page) {
  const label = page.getByTestId("pick-label");
  for (let i = 0; i < 40; i += 1) {
    if (!(await page.getByTestId("lab-3d").evaluate((el) => el === document.activeElement))) await page.getByTestId("lab-3d").focus();
    await page.keyboard.press("Tab");
    if ((await label.count()) && /^Put on the safety goggles/.test((await label.first().textContent()) ?? "")) {
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("goggles-on")).toBeVisible({ timeout: 15_000 });
      return;
    }
  }
  throw new Error("Tab never reached the goggles");
}
async function askToLeave(page: Page) {
  await page.getByTestId("menu").click();
  await page.getByTestId("leave-lab").click();
  return page.getByTestId("leave-confirm");
}

test("1. a lab that can't save: Leave lab says so, and says it's saved once it is", async ({ page }) => {
  const c = await start(page, "leave");
  await page.goto(labRun(c));
  await enter(page);
  await expect(status(page)).toContainText("All changes saved");
  await page.route(saveUrl, (r) => r.abort());
  await goggles(page);
  // Pressed before the lab has tried to save: it tries then, and tells the truth.
  const leave = await askToLeave(page);
  await expect(leave).toContainText("Your latest work isn't saved yet.");
  await expect(leave).not.toContainText("Your progress is saved");
  await expect(leave.getByTestId("leave-yes")).toHaveText("Leave anyway");
  await page.unroute(saveUrl);
  await expect(leave).toContainText("Your progress is saved.", { timeout: 20_000 });
  await expect(leave.getByTestId("leave-yes")).toHaveText("Leave lab");
});

test("2. signed out during a lab: told so, signs in on the same page, and the work saves", async ({ page }) => {
  const c = await start(page, "out");
  await page.goto(labRun(c));
  await enter(page);
  await expect(status(page)).toContainText("All changes saved");
  await endSignIn(page, c);
  await goggles(page);
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  await expect(box(page)).toContainText(`Signing in as ${c.studentEmail}`);

  // Not now: the lab goes on, and says why nothing saves.
  await box(page).getByRole("button", { name: "Not now" }).click();
  await expect(page.getByTestId("save-note")).toContainText("You've been signed out");
  const leave = await askToLeave(page);
  await expect(leave).toContainText("You've been signed out, so your latest work isn't saved.");
  await page.getByTestId("leave-confirm-close").click();
  // Past the next try, ten seconds on: no second box.
  await page.waitForTimeout(11_000);
  await expect(box(page)).toHaveCount(0);

  await page.getByTestId("save-note").getByRole("button", { name: "Sign in" }).click();
  await signInAgain(page);
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  await page.goto(labRun(c));
  await enter(page);
  await expect(page.getByTestId("goggles-on")).toBeVisible();
});

test("3. a new attempt asks before it ends the one in progress, on both pages, and a reload doesn't start over", async ({ page }) => {
  const c = await start(page, "new");
  await page.goto(labRun(c));
  await enter(page);
  await goggles(page);
  await page.waitForTimeout(500);
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });

  // On the card the lab opens with.
  await page.goto(labRun(c));
  await ready(page);
  const ask = page.getByTestId("start-new-confirm");
  await page.getByTestId("lab-start-new").click();
  await expect(ask).toContainText("This ends the attempt you have in progress.");
  await ask.getByRole("button", { name: "Keep my attempt" }).click();
  await expect(ask).toHaveCount(0);
  expect(await attempts(c.lab)).toEqual(["in_progress"]);

  // On the lab's page.
  await page.goto(`/labs/titration?assignment=${c.lab}`);
  await page.getByTestId("lab-start-new").click();
  await expect(ask).toContainText("This ends the attempt you have in progress.");
  await ask.getByRole("button", { name: "Keep my attempt" }).click();
  await expect(ask).toHaveCount(0);
  await page.getByTestId("lab-start-new").click();
  await ask.getByTestId("start-new-yes").click();
  await page.waitForURL(/new=1/);
  await enter(page);
  await expect.poll(() => attempts(c.lab)).toEqual(["abandoned", "in_progress"]);
  await expect(page).not.toHaveURL(/new=1/);
  await goggles(page);
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  await page.reload();
  await enter(page);
  expect(await attempts(c.lab)).toEqual(["abandoned", "in_progress"]);
});

test("11. a lab opened after the sign-in has ended loads, and asks them to sign in", async ({ page }) => {
  const c = await start(page, "late");
  await page.goto(labRun(c));
  await expect(page.getByTestId("enter-lab")).toBeVisible();
  await endSignIn(page, c);
  // The very first entry: nothing opened on the server yet.
  await page.getByTestId("enter-lab").click();
  await expect(box(page)).toBeVisible({ timeout: 60_000 });
  await signInAgain(page);
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("lab-start").click();
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  expect(await attempts(c.lab)).toEqual(["in_progress"]);

  // Out with Esc, signed out, and in again.
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByTestId("enter-lab")).toBeVisible();
  await endSignIn(page, c);
  await page.getByTestId("enter-lab").click();
  await expect(box(page)).toBeVisible({ timeout: 60_000 });
  await signInAgain(page);
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("lab-start").click();
  await expect(status(page)).toContainText("All changes saved", { timeout: 20_000 });
  expect(await attempts(c.lab)).toEqual(["in_progress"]);
});

test.describe("titration's keys", () => {
  test.use({ storageState: authFile("teacher") });
  const jump = async (page: Page, id: string) => {
    await page.getByTestId("toggle-panel").click();
    await page.getByTestId("jump-select").selectOption(String(SALTY_SCRIPT.steps.findIndex((s) => s.id === id)));
    await page.getByTestId("jump-go").click();
    await page.getByTestId("toggle-panel").click();
  };

  test("7. Enter after New trial is Salty's, and \\ closes the stopcock from its slider", async ({ page }) => {
    await page.goto("/labs/titration/lab?preview=1&dev=1");
    await enter(page);
    await page.getByTestId("toggle-panel").click();
    await jump(page, "fresh-2");
    await page.getByTestId("new-trial").click();
    await expect(page.getByTestId("lab-toast")).toContainText("Fresh 25.00 mL sample");
    await expect(page.getByTestId("lab-3d")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("restart-confirm")).toHaveCount(0);

    await jump(page, "titrate-2");
    const slider = page.getByTestId("stopcock");
    await slider.focus();
    // The slider's own keys still move it.
    await slider.press("ArrowRight");
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("2");
    await slider.press("\\");
    await expect(slider).toHaveValue("0");
  });
});
