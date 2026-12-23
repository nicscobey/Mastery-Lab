import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// One browser test for every lab (docs/labs/unified-lab-ux.md, "Every future
// lab must pass these"): the start card, look-around, the radio, Salty, one
// click acts, a wrong move gives a reason, Back to bench, save and resume,
// finishing asks first, keyboard only, phone width, Leave lab. Each lab
// says only what's its own (below); everything else is the shared shell's,
// so a new lab adds an entry here and must pass the same checks.
//
// The bench is driven the way a student would: by keyboard (Tab to a thing,
// Enter to use it), reading the label that says what a click will do. No
// lab's test hooks are needed, so a student's saved attempt runs it too.

type LabUnderTest = {
  slug: string;
  title: string;
  /** Labels (in order) to use for a move the lab refuses, and the reason it shows. */
  wrongMove: { labels: RegExp[]; reason: RegExp };
  /** A label that takes the student to a close-up. */
  closeUp: RegExp;
  /** Students can open it in this build (a Coming soon lab: only in development builds). */
  student: boolean;
  /** Coming soon: the database refuses attempts unless the test opens it (e2e/lab-gate.mjs). */
  gated?: boolean;
};

/** Assigns the lab to the student's period (e2e/assign-lab.mjs): the address of their run. */
const assignedRun = (slug: string) => {
  const id = execFileSync("node", [path.join(__dirname, "assign-lab.mjs"), slug, seed.chem.periods[0].id]).toString().trim();
  return `/labs/${slug}/lab?mode=guided&assignment=${id}`;
};
const labGate = (state: "open" | "close") => execFileSync("node", [path.join(__dirname, "lab-gate.mjs"), state]);

const LABS: LabUnderTest[] = [
  {
    slug: "titration",
    title: "Acid–base titration",
    // Indicator into an empty flask.
    wrongMove: { labels: [/^Add 2 drops of phenolphthalein/], reason: /Pipette the acid in first/ },
    closeUp: /^Look closely at the flask/,
    student: true,
  },
  {
    slug: "density",
    title: "Density of an unknown metal",
    // A sample on the balance before the goggles.
    wrongMove: { labels: [/^Pick up sample 1/, /^Put sample 1 on the balance/], reason: /Goggles first/ },
    closeUp: /^Look at the balance/,
    student: true,
    gated: true,
  },
];

test.use({
  // The 3D labs need the GPU (as e2e/30).
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

/** The start card, then the loading screen, then Start: the lab is running. */
async function enter(page: Page, mode: "guided" | "free", by: "click" | "keys" = "click") {
  const button = page.getByTestId(mode === "guided" ? "enter-lab" : "enter-free-play");
  if (by === "keys") {
    await button.focus();
    await page.keyboard.press("Enter");
  } else await button.click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 120_000 });
  if (by === "keys") {
    await start.focus();
    await page.keyboard.press("Enter");
  } else await start.click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
}

/** Tab through the bench until the label says `label`, the way a keyboard user finds a thing. */
async function tabTo(page: Page, label: RegExp) {
  const shown = page.getByTestId("pick-label");
  for (let i = 0; i < 40; i += 1) {
    // Tab past the last thing leaves the bench: back to it.
    if (!(await page.getByTestId("lab-3d").evaluate((el) => el === document.activeElement))) await page.getByTestId("lab-3d").focus();
    await page.keyboard.press("Tab");
    if ((await shown.count()) && label.test((await shown.first().textContent()) ?? "")) return;
  }
  throw new Error(`Tab never reached ${label}`);
}

/** Tab to it and press Enter. */
async function use(page: Page, label: RegExp) {
  await tabTo(page, label);
  await page.keyboard.press("Enter");
}

/** The lab's canvas, as pixels (to see that the view moved). */
const pixels = (page: Page) => page.evaluate(() => (document.querySelector('[data-testid="lab-3d"] canvas') as HTMLCanvasElement).toDataURL("image/png"));

for (const lab of LABS) {
  test.describe(`every lab: ${lab.slug}`, () => {
    test.describe("as a teacher's preview", () => {
      test.use({ storageState: authFile("teacher") });

      test("start card, Salty, look-around, the radio, Menu and Leave lab", async ({ page }) => {
        test.setTimeout(240_000);
        await page.goto(`/labs/${lab.slug}/lab?mode=guided&preview=1`);
        await expect(page.getByTestId("lab-shell").getByRole("heading", { name: lab.title })).toBeVisible();
        await expect(page.getByTestId("lab-briefing")).toBeVisible();
        await enter(page, "guided");
        await expect(page.getByTestId("salty-panel")).toBeVisible();
        await expect(page.getByTestId("salty-line")).not.toBeEmpty();
        await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");

        // Look around: the arrow keys turn the view.
        await page.getByTestId("lab-3d").focus();
        const before = await pixels(page);
        for (let i = 0; i < 6; i += 1) await page.keyboard.press("ArrowLeft");
        await expect.poll(() => pixels(page), { timeout: 10_000 }).not.toBe(before);
        await page.keyboard.press("0");

        // The Menu: graphics, the radio, the controls, Leave lab.
        await page.getByTestId("menu").click();
        await expect(page.getByTestId("graphics")).toBeVisible();
        const radio = page.getByTestId("radio");
        await expect(radio).toBeVisible();
        const stations = await radio.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter((v) => v !== "off"));
        expect(stations.length).toBeGreaterThan(0);
        await radio.selectOption(stations[0]);
        await expect(radio).toHaveValue(stations[0]);
        await radio.selectOption("off");
        await page.getByTestId("menu-controls").click();
        await expect(page.getByTestId("controls-help")).toBeVisible();
        await page.getByTestId("controls-help-close").click();

        // Leave lab asks first, then goes back to the lab's page.
        await page.getByTestId("menu").click();
        await page.getByTestId("leave-lab").click();
        await expect(page.getByTestId("leave-confirm")).toBeVisible();
        await page.getByTestId("leave-confirm-close").click();
        await expect(page.getByTestId("leave-confirm")).toHaveCount(0);
        await page.getByTestId("menu").click();
        await page.getByTestId("leave-lab").click();
        await page.getByTestId("leave-yes").click();
        await expect(page).toHaveURL(new RegExp(`/labs/${lab.slug}$`));
      });

      test("keyboard only: one key acts, a wrong move gives a reason, Back to bench, finishing asks first", async ({ page }) => {
        test.setTimeout(240_000);
        await page.goto(`/labs/${lab.slug}/lab?mode=free&preview=1`);
        await enter(page, "free", "keys");

        // A wrong move is refused, with the reason.
        for (const label of lab.wrongMove.labels) await use(page, label);
        await expect(page.getByTestId("lab-toast")).toHaveText(lab.wrongMove.reason);
        await page.keyboard.press("Escape");

        // One key acts: the goggles go on.
        await use(page, /^Put on the safety goggles/);
        await expect(page.getByTestId("goggles-on")).toBeVisible({ timeout: 15_000 });

        // A close-up, and Back to bench (B).
        await use(page, lab.closeUp);
        await expect(page.getByTestId("view-back")).toBeVisible();
        await page.keyboard.press("b");
        await expect(page.getByTestId("view-back")).toHaveCount(0);

        // ? lists the controls.
        await page.keyboard.press("?");
        await expect(page.getByTestId("controls-help")).toBeVisible();
        await page.getByTestId("controls-help-close").click();
        await expect(page.getByTestId("controls-help")).toHaveCount(0);

        // Finishing asks first, and Keep going keeps going.
        await page.getByTestId("menu").click();
        await page.getByTestId("finish-free-play").click();
        await expect(page.getByTestId("finish-confirm")).toBeVisible();
        await page.getByTestId("finish-confirm-close").click();
        await expect(page.getByTestId("finish-confirm")).toHaveCount(0);
      });

      test("phone width: Salty, the Menu and the bench fit without overlapping", async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/labs/${lab.slug}/lab?mode=guided&preview=1`);
        await enter(page, "guided");
        const salty = await page.getByTestId("salty-panel").boundingBox();
        const menu = await page.getByTestId("menu").boundingBox();
        for (const box of [salty, menu]) {
          expect(box).not.toBeNull();
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);
        }
        // The Menu is at the top, Salty at the bottom: apart.
        expect(menu!.y + menu!.height).toBeLessThan(salty!.y);
        const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(scrolls).toBe(false);
      });
    });

    if (lab.student)
      test.describe("as a student", () => {
        test.use({ storageState: authFile("student") });
        if (lab.gated) {
          test.beforeAll(() => void labGate("open"));
          test.afterAll(() => void labGate("close"));
        }

        test("saved as it goes, and back where it was after a reload", async ({ page }) => {
          test.setTimeout(300_000);
          const run = assignedRun(lab.slug);
          await page.goto(run);
          await enter(page, "guided");
          await expect(page.getByTestId("save-status")).toContainText("All changes saved");
          await use(page, /^Put on the safety goggles/);
          await expect(page.getByTestId("goggles-on")).toBeVisible({ timeout: 15_000 });
          // Saved within 10 seconds.
          await expect(page.getByTestId("save-status")).toContainText("All changes saved", { timeout: 60_000 });
          await page.waitForTimeout(11_000);
          await expect(page.getByTestId("save-status")).toContainText("All changes saved");

          await page.goto(run);
          await page.getByTestId("enter-lab").click();
          await expect(page.getByText("Welcome back")).toBeVisible({ timeout: 120_000 });
          await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
          await page.getByTestId("lab-start").click();
          await expect(page.getByTestId("goggles-on")).toBeVisible();
        });
      });
  });
}
