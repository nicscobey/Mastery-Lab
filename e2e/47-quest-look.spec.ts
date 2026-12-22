import { expect, test, type Locator, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// Game mode, step 2: the Quest look (docs/game-mode-design.md, GQ1). Practice
// only, on by default: a start screen, the mission header with its steps,
// Salty's reactions and a results screen. Each student can switch to the
// plain look (kept with them, not the device); the teacher can switch the
// Quest look off for the class. Chromium only, like the other practice specs
// (practice needs full screen). Runs last in its lane and puts every switch
// back.
const { chem } = seed;
const practiceUrl = `/assignments/${chem.assignments.molesP2}`;

test.use({ storageState: authFile("student") });

async function openPractice(page: Page) {
  await page.goto(practiceUrl);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
}

/** The names of every movement on Salty right now. */
const moving = (face: Locator) =>
  face.evaluate((el) => [el, ...el.querySelectorAll("*")].map((x) => getComputedStyle(x).animationName).filter((n) => n !== "none"));

async function answerFirst(page: Page) {
  await page.getByTestId("practice-area").locator("fieldset label").first().click();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByRole("button", { name: "Next card" })).toBeFocused();
}

test("a run: today's skills, Start run, the mission's steps, Salty's reaction, and the results", async ({ page }) => {
  await openPractice(page);
  const start = page.getByTestId("quest-start");
  await expect(start.getByRole("heading", { name: "Today’s run: Moles practice" })).toBeVisible();
  // Every skill with its status in words, and Salty's one line.
  const skills = page.getByTestId("quest-skills").getByRole("listitem");
  expect(await skills.count()).toBeGreaterThan(0);
  for (const text of await skills.allTextContents()) expect(text).toMatch(/(Not started|Developing( · \d+ more right)?|Proficient)$/);
  await expect(page.getByTestId("salty-says-line")).not.toBeEmpty();
  // His face matches the moment, and it's his practice picture (no lab goggles), drawn.
  await expect(page.getByTestId("salty-says")).toHaveAttribute("data-mood", /^(confident|happy)$/);
  const face = page.getByTestId("salty-says-face");
  const picture = face.locator("img").first();
  await expect(picture).toHaveAttribute("src", /\/practice\/salty-(confident|happy)\.webp$/);
  // A strip of three squares: as he is, eyes shut, mid-word.
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && [img.naturalWidth, img.naturalHeight])).toEqual([1440, 480]);
  await expect(page.locator("body")).not.toContainText(/master|points/i);

  await page.getByRole("button", { name: "Start run" }).click();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null))
    .toBe("practice-area");
  await expect(page.getByTestId("mission-header")).toContainText("Mission");
  await expect(page.getByTestId("mission-title")).toHaveText(/^(Reach Proficient in|Keep) .+/);
  await expect(page.getByTestId("mission-steps")).toHaveAccessibleName(/steps done|Every step done/);
  // The step 1 meter stays.
  await expect(page.getByTestId("next-goal")).toBeVisible();
  // Salty is beside the question, large, and quiet: he blinks, but doesn't sway or talk while it's read.
  await expect(page.getByTestId("salty-says")).toHaveAttribute("data-mood", "focused");
  await expect(page.getByTestId("salty-says-line")).toHaveCount(0);
  await expect(face).toHaveAttribute("data-idle", "calm");
  const [salty, question] = [(await face.boundingBox())!, (await page.getByTestId("question-card").boundingBox())!];
  expect(salty.width).toBeGreaterThan(200);
  expect(salty.x + salty.width).toBeLessThanOrEqual(question.x);
  expect(await moving(face)).toEqual(["salty-blink"]);

  await answerFirst(page);
  // One Salty, now reacting.
  await expect(page.getByTestId("salty-says")).toHaveCount(1);
  await expect(face).toHaveAttribute("data-idle", "lively");
  expect(await moving(face)).toEqual(expect.arrayContaining(["salty-blink", "salty-sway", "salty-talk"]));
  await expect(page.getByTestId("salty-says-line")).toHaveText(
    /^Salty: (That's right\. Nice work!|Nice comeback!.*|You reached Proficient in .+!|Not quite\..*)$/,
  );
  // Right: pleased or thrilled; wrong: thinking it through (never worried).
  const line = await page.getByTestId("salty-says-line").textContent();
  await expect(page.getByTestId("salty-says")).toHaveAttribute("data-mood", line?.includes("Not quite") ? "thinking" : /^(happy|excited)$/);
  await page.getByRole("button", { name: "End session" }).click();
  const results = page.getByTestId("quest-results");
  await expect(results.getByRole("heading", { name: "Run complete!" })).toBeVisible();
  await expect(results.getByTestId("attempt-score")).toContainText("Answered1");
  await expect(results.getByTestId("salty-says-line")).not.toBeEmpty();
  await expect(results.getByRole("button", { name: "Practice again" })).toBeVisible();
});

test("motion: a right or wrong answer moves a little, and never with reduced motion", async ({ page }) => {
  await openPractice(page);
  await page.getByRole("button", { name: "Start run" }).click();
  await answerFirst(page);
  const chosen = page.getByTestId("practice-area").locator("fieldset label").first();
  expect(await chosen.evaluate((el) => getComputedStyle(el).animationName)).toMatch(/^quest-(pop|shake)$/);
  await page.getByRole("button", { name: "Next card" }).click();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await answerFirst(page);
  expect(await chosen.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  expect(await moving(page.getByTestId("salty-says-face"))).toEqual([]);
  // The words are still there.
  await expect(page.getByTestId("salty-says-line")).not.toBeEmpty();
});

test("question size: the buttons and a trackpad pinch make it bigger, it's remembered, and the question still counts", async ({ page }) => {
  await openPractice(page);
  await page.getByRole("button", { name: "Start run" }).click();
  const card = page.getByTestId("question-card");
  const now = page.getByTestId("question-size-now");
  const choice = card.locator("fieldset label").first();
  await expect(now).toHaveText("100%");
  // How tall a line of the first choice is drawn, whatever makes it bigger.
  const badge = () => choice.locator("span").first().evaluate((el) => el.getBoundingClientRect().height);
  const before = await badge();

  await page.getByRole("button", { name: "Bigger question" }).click();
  await expect(now).toHaveText("120%");
  expect(await badge()).toBeCloseTo(before * 1.2, 0);

  // A pinch arrives as scrolling with Ctrl down; plain scrolling never changes the size.
  await choice.hover();
  await page.mouse.wheel(0, -60);
  await expect(now).toHaveText("120%");
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -8);
  await page.keyboard.up("Control");
  await expect.poll(async () => parseInt((await now.textContent()) ?? "", 10)).toBeGreaterThan(140);

  // The biggest size: nothing slides off the side.
  while (await page.getByRole("button", { name: "Bigger question" }).isEnabled()) await page.getByRole("button", { name: "Bigger question" }).click();
  await expect(now).toHaveText("240%");
  expect(await page.getByTestId("practice-area").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

  // Changing the size isn't leaving: the question is still there and counts.
  await answerFirst(page);
  await expect(page.getByTestId("session-tally")).not.toContainText("didn’t count");

  // Kept on this computer; the middle button goes back to normal.
  await page.reload();
  await closeTour(page);
  await page.getByRole("button", { name: "Start run" }).click();
  await expect(now).toHaveText("240%");
  await now.click();
  await expect(now).toHaveText("100%");
});

test("Plain look: the student's own switch, saved with them, back to today's page", async ({ page }) => {
  await openPractice(page);
  const plain = page.getByTestId("plain-look");
  await expect(plain).not.toBeChecked();
  await plain.check();
  await expect(page.getByTestId("plain-look-state")).toHaveText("✓ Saved");
  // Today's practice page: the full-screen gate, no start screen, no Salty.
  await expect(page.getByTestId("quest-start")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Enter full screen" })).toBeVisible();

  // Kept with the student: a new page load is still plain.
  await page.reload();
  await closeTour(page);
  await expect(page.getByTestId("plain-look")).toBeChecked();
  await page.getByRole("button", { name: "Enter full screen" }).click();
  await expect(page.getByTestId("mission-header")).toHaveCount(0);
  await answerFirst(page);
  await expect(page.getByTestId("salty-says")).toHaveCount(0);
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByRole("heading", { name: "Session complete" })).toBeVisible();

  // Back to the Quest look.
  await openPractice(page);
  await page.getByTestId("plain-look").uncheck();
  await expect(page.getByTestId("plain-look-state")).toHaveText("✓ Saved");
  await expect(page.getByTestId("quest-start")).toBeVisible();
});

test("the teacher switches the Quest look off for the class: students get today's page, with no switch", async ({ page, browser }) => {
  const teacher = await (await browser.newContext({ storageState: authFile("teacher") })).newPage();
  const setQuest = async (on: boolean) => {
    await teacher.goto(`/classes/${chem.id}/settings`);
    await closeTour(teacher);
    const game = teacher.getByTestId("game-mode-settings");
    await expect(game).toContainText("Quest look and stars");
    const sw = teacher.getByTestId("game-quest");
    await expect(sw).toBeEnabled();
    if (on) await sw.check();
    else await sw.uncheck();
    await expect(game.getByTestId("not-default")).toHaveCount(on ? 0 : 1);
    // Saved: a fresh load shows it.
    await expect(async () => {
      await teacher.reload();
      await expect(teacher.getByTestId("game-quest")).toBeChecked({ checked: on, timeout: 2_000 });
    }).toPass();
  };

  await setQuest(false);
  await openPractice(page);
  await expect(page.getByTestId("quest-start")).toHaveCount(0);
  await expect(page.getByTestId("plain-look")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Enter full screen" })).toBeVisible();

  await setQuest(true);
  await openPractice(page);
  await expect(page.getByTestId("quest-start")).toBeVisible();
  await teacher.context().close();
});

test("phone width: the start screen and the mission fit, nothing to scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openPractice(page);
  await expect(page.getByTestId("quest-start")).toBeVisible();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await wide()).toBe(0);
  await page.getByRole("button", { name: "Start run" }).click();
  await expect(page.getByTestId("mission-steps")).toBeVisible();
  const area = page.getByTestId("practice-area");
  const over = () => area.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(await over()).toBe(0);
  // No room for Salty beside the question here: he comes with the answer.
  await expect(page.getByTestId("salty-says")).toHaveCount(0);
  await answerFirst(page);
  const face = (await page.getByTestId("salty-says-face").boundingBox())!;
  expect(face.width).toBeGreaterThan(100);
  expect(await over()).toBe(0);
});
