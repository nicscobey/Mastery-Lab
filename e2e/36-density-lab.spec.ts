import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// The density lab (docs/labs/density-lab.md), on the shared lab shell. As a
// teacher's preview: a guided run goes from the goggles to the report. As a
// student: the attempt is saved, comes back after a reload, and the page
// never holds the metal until it's handed in. The bench steps go through the
// lab's own model (?dev=1 hooks); readings go in the box beside the balance
// or the cylinder, and answers and hand in go through the page.

test.use({
  storageState: authFile("teacher"),
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

/** Coming soon: the database refuses density attempts unless a test opens it (e2e/lab-gate.mjs). */
const labGate = (state: "open" | "close") => execFileSync("node", [path.join(__dirname, "lab-gate.mjs"), state]);

type LabState = { step: string; level: number; balance: { steady: boolean; showing: number } };
const act = (page: Page, a: Record<string, unknown>) => page.evaluate((x) => (window as unknown as { __labAct(a: unknown): string | null }).__labAct(x), a);
const state = (page: Page) => page.evaluate(() => (window as unknown as { __labState(): LabState }).__labState());
/** The lab's clickable things (pick-store.ts): what one says a click does, or click it. */
const picks = (page: Page, how: "label" | "activate", id: string) =>
  page.evaluate(
    ([h, i]) => {
      const p = (window as unknown as { __labPicks: { item(id: string): { label: string } | undefined; activate(id: string): void } }).__labPicks;
      if (h === "activate") return void p.activate(i);
      return p.item(i)?.label ?? null;
    },
    [how, id] as const,
  );
const view = (page: Page, v: string) => page.evaluate((x) => (window as unknown as { __labView(v: string): void }).__labView(x), v);

/** A reading, typed in the box beside the balance or the cylinder (it opens in that view). */
async function record(page: Page, at: "balance" | "cylinder", value: string) {
  await view(page, at);
  await page.getByTestId("reading-box-input").fill(value);
  await page.getByTestId("reading-box-input").press("Enter");
}

/** Every calculation and question answered (right or not): the notebook (open since the last reading) is complete. */
async function answerAll(page: Page) {
  await expect(page.getByTestId("notebook-tab-calculations")).toHaveAttribute("aria-selected", "true");
  for (const id of ["volume_1", "volume_2", "volume_3", "density_1", "density_2", "density_3", "average_density"]) await page.getByTestId(`answer-${id}`).fill("1");
  await page.getByTestId("answer-metal-0").check();
  await page.getByTestId("answer-percent_error").fill("1 %");
  await page.getByTestId("notebook-next").click();
  for (const id of ["q-slide", "q-bubble", "q-intensive", "q-bigger"]) await page.getByTestId(`answer-${id}-0`).check();
}

/** Weighs a sample in the tared boat and records it. Returns the reading. */
async function weigh(page: Page, n: number): Promise<string> {
  await act(page, { type: "boat", on: true });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  await act(page, { type: "tare" });
  await act(page, { type: "to_balance", sample: n });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  const g = (await state(page)).balance.showing.toFixed(2);
  await record(page, "balance", g);
  await expect(page.getByTestId("reading-box")).toHaveCount(0);
  return g;
}

/** Lowers the weighed sample into the cylinder, with the water read before and after. */
async function sink(page: Page, n: number) {
  await act(page, { type: "lift" });
  if (n > 0) {
    await act(page, { type: "empty" });
    await act(page, { type: "dry", sample: n - 1 });
    await act(page, { type: "pour", mL: 45 });
  }
  await record(page, "cylinder", (await state(page)).level.toFixed(1));
  await act(page, { type: "slide", sample: n, tilted: true });
  await record(page, "cylinder", (await state(page)).level.toFixed(1));
}

async function openLab(page: Page, mode: "guided" | "free") {
  await page.goto(`/labs/density/lab?mode=${mode}&preview=1&dev=1&seed=75`);
  await page.getByTestId(mode === "guided" ? "enter-lab" : "enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");
}

test("Coming soon: a teacher can preview it from the lab picker and from its page, but not add it", async ({ page }) => {
  await page.goto(`/classes/${seed.chem.id}/units`);
  await closeTour(page);
  await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
  await page.getByRole("button", { name: /^Lab here/ }).click();
  const cards = page.getByTestId("lab-picker-card");
  const card = cards.filter({ hasText: "Density of an unknown metal" });
  await expect(card.getByText("Coming soon")).toBeVisible();
  await expect(card.getByRole("link", { name: "Preview" })).toHaveAttribute("href", "/labs/density/lab?mode=guided&preview=1");
  await expect(card.getByTestId("lab-picker-add")).toHaveCount(0);
  // A lab with nothing to preview has no buttons.
  const planned = cards.filter({ hasText: "Boyle's law" });
  await expect(planned).toHaveCount(1);
  await expect(planned.getByRole("link")).toHaveCount(0);

  await page.goto("/labs/density");
  await expect(page.getByRole("heading", { name: "Density of an unknown metal" })).toBeVisible();
  await expect(page.getByText("Coming soon")).toBeVisible();
  await expect(page.getByTestId("lab-preview-guided")).toHaveAttribute("href", "/labs/density/lab?mode=guided&preview=1");
  await expect(page.getByTestId("lab-preview-free_play")).toHaveAttribute("href", "/labs/density/lab?mode=free&preview=1");
});

test("a guided run: refusals in Salty's words, readings in the notebook, a score in the report", async ({ page }) => {
  test.setTimeout(360_000);
  await openLab(page, "guided");
  // Salty briefs first: the goal, why, the key ideas and the plan.
  await expect(page.getByTestId("salty-line")).toContainText("I'm Salty");
  expect(await act(page, { type: "to_balance", sample: 0 })).toBe("no_goggles");
  await expect(page.getByTestId("salty-line")).toContainText("Goggles first, please.");
  expect(await act(page, { type: "goggles" })).toBeNull();

  for (let n = 0; n < 3; n += 1) {
    await act(page, { type: "boat", on: true });
    await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
    expect(await act(page, { type: "tare" })).toBeNull();
    await act(page, { type: "to_balance", sample: n });
    await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
    const g = (await state(page)).balance.showing;
    if (n === 0) {
      // A misread is refused, in Salty's words, and the cell stays empty.
      await record(page, "balance", (g + 1).toFixed(2));
      await expect(page.getByTestId("salty-line")).toContainText("Hmm, that's not what I read.");
    }
    await record(page, "balance", g.toFixed(2));
    await expect(page.getByTestId("reading-box")).toHaveCount(0);
    await act(page, { type: "lift" });
    if (n > 0) {
      await act(page, { type: "empty" });
      await act(page, { type: "dry", sample: n - 1 });
      await act(page, { type: "pour", mL: 45 });
    }
    await record(page, "cylinder", (await state(page)).level.toFixed(1));
    expect(await act(page, { type: "slide", sample: n, tilted: true })).toBeNull();
    await record(page, "cylinder", (await state(page)).level.toFixed(1));
  }
  expect((await state(page)).step).toBe("done");
  // The last reading opens the notebook at the calculations (as titration's results sheet).
  await expect(page.getByTestId("notebook")).toBeVisible();
  await expect(page.getByTestId("notebook-tab-calculations")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("check-answers")).toBeDisabled();
  await expect(page.getByTestId("notebook-footer")).toHaveText("To hand in, fill in the calculations and the questions.");
  await page.getByTestId("notebook-tab-data").click();
  await expect(page.getByTestId("cell-massG-3")).not.toHaveText("");
  await page.getByTestId("notebook-close").click();
  // Closed early: the tab says it's next, and opens at what's left.
  await expect(page.getByTestId("notebook-toggle")).toContainText("(9/9)");
  await expect(page.getByTestId("notebook-tab")).toContainText("Your turn");
  await page.getByTestId("notebook-toggle").click();

  // Hand in once the notebook is complete (as titration): the report scores it and names the metal.
  await expect(page.getByTestId("hand-in-open")).toHaveCount(0);
  await expect(page.getByTestId("notebook-hand-in")).toHaveCount(0);
  await answerAll(page);
  await expect(page.getByTestId("notebook-hand-in")).toBeVisible();
  await page.getByTestId("notebook-close").click();
  await page.getByTestId("hand-in-open").click();
  await page.getByTestId("hand-in-yes").click();
  const report = page.getByTestId("lab-report");
  await expect(report).toContainText("Your lab report");
  await expect(report.getByTestId("report-total")).toContainText("/ 100");
  await expect(report).toContainText("The metal was");
  await expect(report.getByTestId("report-technique")).toContainText("30 / 30");
  await expect(report.getByTestId("report-data")).toContainText("30 / 30");
  await expect(report.getByTestId("report-sample-3")).not.toContainText("—");
  await expect(report.getByTestId("report-average")).toContainText("from the true value");

  // Back to the lab: only to look at now; the report opens again.
  await page.getByTestId("report-close").click();
  await expect(report).toHaveCount(0);
  await expect(page.getByTestId("notebook-toggle")).toHaveCount(0);
  await expect.poll(() => picks(page, "label", "beaker")).toBeNull();
  await page.getByTestId("open-report").click();
  await page.getByTestId("report-leave").click();
  await expect(page).toHaveURL(/\/labs\/density$/);
});

test("the balance: Tare is marked when it's next, the reading shows large beside Record, and the boat counts as the balance", async ({ page }) => {
  test.setTimeout(240_000);
  await openLab(page, "guided");
  await expect(page.getByTestId("salty-line")).toContainText("I'm Salty");
  expect(await act(page, { type: "goggles" })).toBeNull();
  await act(page, { type: "boat", on: true });
  expect(await picks(page, "label", "tare")).toBe("Press Tare");
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  expect(await act(page, { type: "tare" })).toBeNull();
  await act(page, { type: "to_balance", sample: 0 });

  // From the bench, the boat (over most of the pan) reads the balance, like the balance itself.
  await expect.poll(() => picks(page, "label", "boat")).toBe("Read the balance");
  expect(await picks(page, "label", "balance")).toBe("Read the balance");
  await picks(page, "activate", "boat");
  await expect.poll(async () => (await state(page) as unknown as { view: string }).view).toBe("balance");

  // Close up, the box copies the display large, and says when it has settled.
  const shows = page.getByTestId("reading-box-shows");
  await expect(page.getByTestId("reading-box-display")).toContainText("The balance shows");
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  const g = (await state(page)).balance.showing.toFixed(2);
  await expect(shows).toHaveText(`${g} g`);
  await expect(page.getByTestId("reading-box-steady")).toHaveText("Steady");
  // Clicking the balance close up puts the cursor in the box.
  expect(await picks(page, "label", "balance")).toBe("Type the reading in the box");
  await page.locator("body").evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await picks(page, "activate", "balance");
  await expect(page.getByTestId("reading-box-input")).toBeFocused();
  await page.getByTestId("reading-box-input").fill(g);
  await page.getByTestId("reading-box-input").press("Enter");
  await expect(page.getByTestId("reading-box")).toHaveCount(0);

  // Weighed: the boat is the sample's again (on to the cylinder).
  await expect.poll(() => picks(page, "label", "boat")).toBe("Put sample 1 in the cylinder");
});

test("picking up a sample: guided, only the balance glows until it is weighed; free play, both", async ({ page }) => {
  test.setTimeout(240_000);
  const places = () =>
    page.evaluate(() => {
      const p = (window as unknown as { __labPicks: { isPlace(id: string): boolean; activate(id: string): void } }).__labPicks;
      return { balance: p.isPlace("balance"), cylinder: p.isPlace("cylinder") };
    });
  await openLab(page, "guided");
  expect(await act(page, { type: "goggles" })).toBeNull();
  await picks(page, "activate", "sample-1");
  expect(await places()).toEqual({ balance: true, cylinder: false });
  expect(await picks(page, "label", "sample-1")).toBe("Put sample 1 back");

  // Weighed, it goes straight on to the cylinder (no choice to make).
  await page.evaluate(() => (window as unknown as { __labPicks: { putDown(): void } }).__labPicks.putDown());
  await act(page, { type: "boat", on: true });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  await act(page, { type: "tare" });
  await act(page, { type: "to_balance", sample: 0 });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  await record(page, "balance", (await state(page)).balance.showing.toFixed(2));
  await expect.poll(() => picks(page, "label", "sample-1")).toBe("Put sample 1 in the cylinder");

  await openLab(page, "free");
  await act(page, { type: "goggles" });
  await picks(page, "activate", "sample-1");
  expect(await places()).toEqual({ balance: true, cylinder: true });
});

test("a sample dropped in, guided: Salty's splash warning shows and stays until Next", async ({ page }) => {
  test.setTimeout(240_000);
  await openLab(page, "guided");
  await expect(page.getByTestId("salty-line")).toContainText("I'm Salty");
  expect(await act(page, { type: "goggles" })).toBeNull();
  await act(page, { type: "boat", on: true });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  expect(await act(page, { type: "tare" })).toBeNull();
  await act(page, { type: "to_balance", sample: 0 });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  await record(page, "balance", (await state(page)).balance.showing.toFixed(2));
  await record(page, "cylinder", (await state(page)).level.toFixed(1));
  // As a student does it: click the sample (still in its boat on the balance), then "Drop it in".
  await picks(page, "activate", "sample-1");
  await page.getByTestId("choice-drop").click();
  const line = page.getByTestId("salty-line");
  await expect(line).toContainText("Whoa, a splash!");
  // It isn't replaced by the next step's line a moment later.
  await page.waitForTimeout(1500);
  await expect(line).toContainText("Whoa, a splash!");
});

test("the computer shows the readings, and a close-up says when the next step is back at the bench", async ({ page }) => {
  test.setTimeout(240_000);
  await openLab(page, "guided");
  await expect(page.getByTestId("salty-line")).toContainText("I'm Salty");
  expect(await act(page, { type: "goggles" })).toBeNull();
  for (const line of ["I'm Salty", "which metal"]) {
    await expect(page.getByTestId("salty-line")).toContainText(line);
    await page.getByTestId("lab-3d").focus();
    // Once to finish the line, once to move on.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
  }
  const back = page.getByTestId("view-back");
  // The boat isn't on yet: from the cylinder, the way back is next.
  await view(page, "cylinder");
  await expect(back).toContainText("Your turn");
  // On the balance, with the boat on: Tare is here, so it isn't.
  await act(page, { type: "boat", on: true });
  await view(page, "balance");
  await expect(back).toBeVisible();
  await expect(back).not.toContainText("Your turn");
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  await act(page, { type: "tare" });
  await act(page, { type: "to_balance", sample: 0 });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  const g = (await state(page)).balance.showing.toFixed(2);
  await record(page, "balance", g);

  // 4: the computer, as in titration, with what's been read.
  await page.getByTestId("lab-3d").focus();
  await page.keyboard.press("4");
  await expect(page.getByTestId("results-screen")).toBeVisible();
  await expect(page.getByTestId("screen-massG-1")).toHaveText(g);
  await expect(page.getByTestId("screen-initialML-1")).toHaveText("");
  await expect(back).toContainText("Your turn");
  await back.click();
  await expect(page.getByTestId("results-screen")).toHaveCount(0);
  expect(await picks(page, "label", "computer")).toBe("Go to the computer: your readings");
});

test("a wet sample is dried from the marked towel, by the hand holding that sample; no label stays after a click", async ({ page }) => {
  test.setTimeout(240_000);
  await openLab(page, "free");
  await act(page, { type: "goggles" });
  expect(await picks(page, "label", "towel")).toBeNull();
  await act(page, { type: "slide", sample: 1, tilted: true });
  await act(page, { type: "empty" });
  // The sample is on the towel, wet: the towel does what the sample does.
  await expect.poll(() => picks(page, "label", "towel")).toBe("Dry sample 2 on the paper towel");
  expect(await picks(page, "label", "sample-2")).toBe("Dry sample 2 on the paper towel");
  // As a mouse does it: over the towel, its label shows; clicked, it goes while the hand works.
  await page.evaluate(() => (window as unknown as { __labPicks: { hover(id: string): void } }).__labPicks.hover("towel"));
  const label = page.getByTestId("pick-label");
  await expect(label).toHaveText("Dry sample 2 on the paper towel");
  await picks(page, "activate", "towel");
  await expect.poll(async () => (await state(page) as unknown as { action: string | null; inHand: number | null }).inHand).toBe(1);
  await expect(label).toHaveCount(0);
  await expect.poll(() => picks(page, "label", "sample-2"), { timeout: 15_000 }).toBe("Pick up sample 2");
  expect(await picks(page, "label", "towel")).toBeNull();
});

test("the notebook opens each tab at its top, and percent error says how many figures it wants", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 600 });
  await openLab(page, "free");
  await page.getByTestId("notebook-toggle").click();
  await page.getByTestId("notebook-tab-calculations").click();
  await expect(page.getByTestId("notebook-page")).toContainText("for the metal you named, to 2 significant figures.");
  await page.getByTestId("answer-percent_error").scrollIntoViewIfNeeded();
  const scrolled = () => page.getByTestId("notebook-page").evaluate((el) => el.scrollTop);
  expect(await scrolled()).toBeGreaterThan(0);
  await page.getByTestId("notebook-tab-questions").click();
  await expect(page.getByTestId("answer-q-slide-0")).toBeVisible();
  expect(await scrolled()).toBe(0);
});

test("at phone width, Back to bench can be pressed and the reading box sits under the water level", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, "free");
  await act(page, { type: "goggles" });
  await view(page, "cylinder");
  const box = page.getByTestId("reading-box");
  await expect(box).toBeVisible();
  // The level is at the middle of this view: once the camera is there, the box is all below it, on the screen.
  await expect.poll(async () => (await box.boundingBox())!.y).toBeGreaterThan(844 / 2 - 5);
  const b = (await box.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(390);
  // A real click: nothing lies over the button (the test panel, which students never see, is closed first).
  await page.getByTestId("toggle-panel").click();
  await page.getByTestId("view-back").click();
  await expect(page.getByTestId("view-back")).toHaveCount(0);
});

test("free play: no Salty, no score; the report shows the densities and the metal", async ({ page }) => {
  test.setTimeout(180_000);
  await openLab(page, "free");
  await expect(page.getByTestId("objective-tracker")).toHaveCount(0);
  await act(page, { type: "goggles" });
  await act(page, { type: "to_balance", sample: 0 });
  await expect.poll(async () => (await state(page)).balance.steady).toBe(true);
  await record(page, "balance", "1.00");
  // A wrong reading isn't refused in free play: it goes in the notebook as typed.
  await page.getByTestId("notebook-toggle").click();
  await expect(page.getByTestId("cell-massG-1")).toHaveText("1.00");
  await page.getByTestId("notebook-close").click();
  // Free play finishes from the Menu.
  await page.getByTestId("menu").click();
  await page.getByTestId("finish-free-play").click();
  await page.getByTestId("finish-yes").click();
  const report = page.getByTestId("lab-report");
  await expect(report).toContainText("Your free play results");
  await expect(report).toContainText("The metal was");
  await expect(report).toContainText("Free play isn't scored.");
  await expect(report.getByTestId("report-total")).toHaveCount(0);
  await expect(report.getByTestId("report-sample-1")).toContainText("1.00");
  await expect(report.getByTestId("report-average")).toHaveText("Measure all three samples to get an average density.");
  await page.getByTestId("report-close").click();
  await expect(page.getByTestId("open-report")).toHaveText("Your results");
});

test.describe("a student's saved attempt", () => {
  test.use({ storageState: authFile("student") });

  test("Coming soon: students don't see the lab, and its page isn't there", async ({ page }) => {
    await page.goto("/labs/density");
    await expect(page.getByText("This page could not be found")).toBeVisible();
    await expect(page.getByText("Density of an unknown metal")).toHaveCount(0);
  });

  test("Coming soon: the database refuses a student's attempt, even past the page", async ({ page }) => {
    test.setTimeout(120_000);
    // A development build shows a student the bench (lib/labs/access.ts); the attempt still isn't made.
    await page.goto("/labs/density/lab?mode=free&new=1");
    await page.getByTestId("enter-free-play").click();
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 90_000 });
    await page.getByTestId("lab-start").click();
    await expect(page.getByTestId("save-note")).toContainText("your progress isn't being saved");
  });
});

// Once the lab is open to students. While it's Coming soon, only a development
// build lets a student in (lib/labs/access.ts), and only with the gate opened.
test.describe("a student's saved attempt, with the lab opened", () => {
  test.use({ storageState: authFile("student") });
  test.beforeAll(() => void labGate("open"));
  test.afterAll(() => void labGate("close"));

  test("saved as it goes, back after a reload, and the metal only at the end", async ({ page }) => {
    test.setTimeout(240_000);
    const id = execFileSync("node", [path.join(__dirname, "assign-lab.mjs"), "density", seed.chem.periods[0].id]).toString().trim();
    const run = `/labs/density/lab?mode=guided&assignment=${id}&dev=1`;
    await page.goto(run);
    await page.getByTestId("enter-lab").click();
    const start = page.getByTestId("lab-start");
    await expect(start).toBeEnabled({ timeout: 90_000 });
    await start.click();
    await expect(page.getByTestId("save-status")).toContainText("All changes saved");
    await expect(page.getByTestId("save-note")).toHaveCount(0);

    await act(page, { type: "goggles" });
    const g = await weigh(page, 0);
    // Saved within 10 seconds: "Saving…", then saved (the first save also builds its route in the dev server).
    await expect(page.getByTestId("save-status")).toContainText("All changes saved", { timeout: 60_000 });
    await page.waitForTimeout(11_000);
    await expect(page.getByTestId("save-status")).toContainText("All changes saved");

    // The page holds the bench (masses, volumes) but no metal.
    const held = JSON.stringify(await page.evaluate(() => (window as unknown as { __labState(): unknown }).__labState())).toLowerCase();
    for (const metal of ["aluminum", "zinc", "iron", "copper", "lead", "metal"]) expect(held).not.toContain(`"${metal}"`);

    // Back after a reload: the same attempt, the sample still on the balance, the mass in the notebook.
    await page.goto(run);
    await page.getByTestId("enter-lab").click();
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 90_000 });
    await expect(page.getByText("Welcome back")).toBeVisible();
    await page.getByTestId("lab-start").click();
    await expect.poll(async () => (await state(page)).balance.showing).toBe(Number(g));
    await page.getByTestId("notebook-toggle").click();
    await expect(page.getByTestId("cell-massG-1")).toHaveText(g);

    await page.getByTestId("notebook-close").click();
    // The rest of the bench, then hand in: the server says what the metal was.
    await sink(page, 0);
    for (const n of [1, 2]) {
      await weigh(page, n);
      await sink(page, n);
    }
    await answerAll(page);
    await page.getByTestId("notebook-hand-in").click();
    await page.getByTestId("hand-in-yes").click();
    const report = page.getByTestId("lab-report");
    await expect(report).toContainText("The metal was");
    await expect(report.getByTestId("report-total")).toBeVisible();
    // As titration: the note still says it all saved (the report is the end).
    await expect(page.getByTestId("save-status")).toContainText("All changes saved");
    await page.getByTestId("report-leave").click();
    await expect(page).toHaveURL(new RegExp(`/labs/density\\?assignment=${id}$`));
  });
});
