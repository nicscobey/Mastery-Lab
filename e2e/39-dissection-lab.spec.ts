import { execFileSync } from "node:child_process";
import path from "node:path";
import { countOf, STANDARD, type BoneList } from "../lib/labs/dissection/bones";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { actionsOf, boneThing, doesTheSame, drawPractical, type Station } from "../lib/labs/dissection/practical";
import type { Region } from "../lib/labs/dissection/region";
import { regionOn } from "../lib/labs/dissection/regions";
import { closeTour, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// The dissection table (docs/labs/dissection-lab.md), on the shared lab
// shell. The checks every lab must pass (39-every-lab.spec.ts), in this lab's
// own things: it has no goggles or bench, and nothing on the table refuses a
// move. As a student: peel every layer, reload, take the lab practical, hand
// in, and see the score. As a teacher's preview: free play by keyboard, the
// male/female switch, the credits, and phone width.

test.use({
  // The 3D labs need the GPU (as e2e/30).
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

const script = (file: string, ...args: string[]) => execFileSync("node", [path.join(__dirname, file), ...args]).toString().trim();
const card = (page: Page) => page.getByTestId("live-controls");
const lab3d = (page: Page) => page.getByTestId("lab-3d");

async function enter(page: Page, mode: "guided" | "free") {
  await page.getByTestId(mode === "guided" ? "enter-lab" : "enter-free-play").click();
  await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
  await page.getByTestId("lab-start").click();
  await expect(page.getByTestId("lab-loading")).toHaveCount(0);
}
/** Salty's opening, to the first task. */
async function hearSalty(page: Page) {
  await expect(async () => {
    if (!(await card(page).count())) await page.keyboard.press("Enter");
    await expect(card(page)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
}
/** A class's own list: Essentials, with a bone and a part added and a bone left out. */
const OWN: BoneList = { list: "essentials", add: ["vomer", "mandible condyle"], drop: ["zygomatic"] };
const giveOwn = (id: string) => script("bone-list.mjs", id, OWN.list, OWN.add.join(","), OWN.drop.join(","));
/** Gone in to the skull: exactly that list's bones, each with that list's number of parts. */
async function hasOwnList(page: Page) {
  const says = (l: BoneList) => regionOn("male", "skull-bones", l).set!.map((b) => `${b.name}${b.parts.length ? `, ${countOf(b.parts)}` : ""}`);
  expect(says(OWN)).not.toEqual(says({ ...OWN, add: [], drop: [] }));
  await expect(page.getByTestId("bones-card")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("bones-card").getByRole("list", { name: "Bones" }).getByRole("listitem")).toHaveText(says(OWN));
}
/** Tab until the label over the body says it, then Enter. */
async function use(page: Page, label: RegExp) {
  const shown = page.getByTestId("pick-label");
  await lab3d(page).focus();
  // It's only there to use once it's in view: the view may still be on its way back to the whole body.
  for (let i = 0; i < 40; i += 1) {
    await page.waitForTimeout(150);
    await page.keyboard.press("Tab");
    if ((await shown.count()) && label.test((await shown.first().textContent()) ?? "")) return page.keyboard.press("Enter");
    if (!(await lab3d(page).evaluate((el) => el === document.activeElement))) await lab3d(page).focus();
  }
  throw new Error(`Tab never reached ${label}`);
}
/** Peel every layer with N, answering each quick check. */
async function peelAll(page: Page, region: Region, from = 0) {
  for (const l of region.layers.slice(from)) {
    await lab3d(page).focus();
    await page.keyboard.press("n");
    await expect(lab3d(page)).toHaveAttribute("aria-label", new RegExp(`${region.layers.indexOf(l) + 1} of ${region.layers.length} layers open`));
    if (l.check) {
      await page.getByTestId("quick-check").getByRole("button", { name: l.check.choices[0], exact: true }).click();
      await expect(page.getByTestId("quick-check")).toContainText(`✓ ${l.check.choices[0]}`);
    }
  }
}
async function answer(page: Page, region: Region, s: Station) {
  if (region.set) {
    if (s.skill === "job") await page.getByTestId("station").locator(`[data-answer="${s.muscle}"]`).click();
    else await page.getByTestId("station").getByRole("textbox").fill(boneThing(region, s.muscle).name);
    return;
  }
  const m = region.muscles.find((x) => x.id === s.muscle)!;
  if (s.skill === "name") await page.getByTestId("station").getByRole("textbox").fill(m.name);
  else await page.getByTestId("station").locator(`[data-answer="${s.skill === "action" ? actionsOf(region).find((x) => doesTheSame(region, x.id, m.id))!.id : m[s.skill === "origin" ? "origin" : "insertion"][0]}"]`).click();
}

/** How much of the picture, left of the card, is the red of a muscle; and how much is the dark inside of the body. */
async function looker(page: Page, context: BrowserContext) {
  const reader = await context.newPage();
  await reader.goto("about:blank");
  const look = async () => {
    const png = (await page.screenshot({ clip: { x: 0, y: 60, width: 700, height: 500 } })).toString("base64");
    return reader.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement("canvas"), g = c.getContext("2d")!;
      c.width = img.width; c.height = img.height;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let red = 0, dark = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 80 && d[i] > 2.4 * d[i + 1] && d[i] > 2.4 * d[i + 2]) red++;
        if (d[i] > 30 && d[i] < 80 && d[i] > d[i + 2] + 6) dark++;
      }
      return { red: red / (d.length / 4), dark: dark / (d.length / 4) };
    }, png);
  };
  return { look, red: async () => (await look()).red };
}

test.describe("as a student", () => {
  test.use({ storageState: authFile("student") });

  test("peel, reload, the lab practical, hand in, and the score", async ({ page }) => {
    test.setTimeout(420_000);
    const region = regionOn("male", "abs", STANDARD);
    const id = script("assign-lab.mjs", "dissection-abs", seed.chem.periods[0].id);
    const run = `/labs/dissection-abs/lab?mode=guided&assignment=${id}`;
    await page.goto(run);
    await expect(page.getByTestId("lab-briefing")).toBeVisible();
    await enter(page, "guided");
    await hearSalty(page);
    await expect(page.getByTestId("save-status")).toContainText("All changes saved");

    // In to the region, by keyboard. The practical isn't offered until every layer is open.
    await use(page, /^Go in: the abs/);
    await expect(page.getByTestId("objective-tracker")).toContainText("Peel back: skin");
    await peelAll(page, region);
    await expect(page.getByTestId("practical-start")).toBeVisible();

    // Back to the whole body and in again: the layers are as they were.
    await lab3d(page).focus();
    await page.keyboard.press("b");
    await expect(page.getByTestId("view-back")).toHaveCount(0);
    await use(page, /^Go in: the abs/);
    await expect(page.getByTestId("practical-start")).toBeVisible();
    await expect(page.getByTestId("save-status")).toContainText("All changes saved", { timeout: 30_000 });

    // A reload brings it back.
    await page.goto(run);
    await page.getByTestId("enter-lab").click();
    await expect(page.getByText("Welcome back")).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
    await page.getByTestId("lab-start").click();
    await page.getByTestId("practical-start").click();

    // The practical: no names, no colors, no way back to the layers. The last question is left out, then answered.
    const stations = drawPractical(region, script("lab-attempt-id.mjs", id));
    for (const [i, s] of stations.entries()) {
      await expect(page.getByTestId("station")).toHaveAttribute("data-station", String(i + 1));
      await expect(card(page).getByRole("button", { name: /Labels|Show me/ })).toHaveCount(0);
      if (i < stations.length - 1) await answer(page, region, s);
      await page.getByTestId("station-next").click();
    }
    await expect(page.getByTestId("practical-review")).toContainText("1 question isn’t answered yet");
    await page.getByTestId("practical-review").getByRole("button", { name: /^10\./ }).click();
    await answer(page, region, stations[9]);
    await page.getByTestId("station-next").click();
    await expect(page.getByTestId("practical-review")).not.toContainText("answered yet");

    // Handing in asks first; then the report, scored by the server.
    await page.getByTestId("hand-in-open").click();
    await expect(page.getByTestId("hand-in-confirm")).not.toContainText("readings");
    await page.getByTestId("hand-in-yes").click();
    await expect(page.getByTestId("report-total")).toHaveText("100 / 100", { timeout: 30_000 });
    await page.getByTestId("report-leave").click();
    await expect(page).toHaveURL(/\/labs\/dissection-abs/);

    // The same report on the attempt's own page.
    await page.goto(`/labs/dissection-abs/attempts/${script("lab-attempt-id.mjs", id)}`);
    await expect(page.getByTestId("report-total")).toHaveText("100 / 100");
    await expect(page.getByTestId("report-practical").getByRole("listitem")).toHaveCount(10);
    await expect(page.locator("body")).not.toContainText(/master/i);
  });
});

/** Pick up every bone that's left with N, answering its quick check. */
async function pickUpAll(page: Page, region: Region, from = 0) {
  for (const [i, b] of region.set!.entries()) {
    if (i < from) continue;
    await lab3d(page).focus();
    await page.keyboard.press("n");
    await expect(page.getByTestId("bone-card")).toHaveAttribute("data-bone", b.id);
    await expect(lab3d(page)).toHaveAttribute("aria-label", new RegExp(`${i + 1} of ${region.set!.length} bones picked up`));
    if (b.check) {
      await page.getByTestId("quick-check").getByRole("button", { name: b.check.choices[0], exact: true }).click();
      await expect(page.getByTestId("quick-check")).toContainText(`✓ ${b.check.choices[0]}`);
    }
  }
}

test.describe("the bones, as a student", () => {
  test.use({ storageState: authFile("student") });

  test("pick up every bone, reload, the practical, hand in, and the score", async ({ page }) => {
    test.setTimeout(420_000);
    const region = regionOn("male", "arm-bones", STANDARD);
    const id = script("assign-lab.mjs", "dissection-arm-bones", seed.chem.periods[0].id);
    const run = `/labs/dissection-arm-bones/lab?mode=guided&assignment=${id}`;
    await page.goto(run);
    await enter(page, "guided");
    await hearSalty(page);
    await use(page, /^Go in: the shoulder and arm bones/);
    await expect(page.getByTestId("objective-tracker")).toContainText("Pick up a bone (0 of 8 so far)");
    await expect(page.getByTestId("bones-card")).toBeVisible({ timeout: 60_000 });
    await lab3d(page).focus();
    await page.keyboard.press("n");
    await expect(page.getByTestId("bone-card")).toHaveAttribute("data-bone", "clavicle");
    await page.keyboard.press("m");
    await expect(page.getByTestId("bones-card")).toContainText("picked up");
    await expect(page.getByTestId("save-status")).toContainText("All changes saved", { timeout: 30_000 });

    // A reload keeps what was picked up.
    await page.goto(run);
    await page.getByTestId("enter-lab").click();
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
    await page.getByTestId("lab-start").click();
    await expect(lab3d(page)).toHaveAttribute("aria-label", /1 of 8 bones picked up/, { timeout: 60_000 });
    await pickUpAll(page, region, 1);
    await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();
    await page.getByTestId("practical-start").click();

    const stations = drawPractical(region, script("lab-attempt-id.mjs", id));
    for (const [i, s] of stations.entries()) {
      await expect(page.getByTestId("station")).toHaveAttribute("data-station", String(i + 1));
      await expect(card(page).getByRole("button", { name: /Labels|Key parts/ })).toHaveCount(0);
      // Nothing over the picture gives a name away.
      await expect(page.locator("[data-label]:visible")).toHaveCount(0);
      await answer(page, region, s);
      await page.getByTestId("station-next").click();
    }
    await page.getByTestId("hand-in-open").click();
    await page.getByTestId("hand-in-yes").click();
    await expect(page.getByTestId("report-total")).toHaveText("100 / 100", { timeout: 30_000 });
    await expect(page.getByTestId("lab-report")).toContainText("Bones");
    await expect(page.locator("body")).not.toContainText(/master/i);
  });

  // The other tests here use the list a class starts with.
  let changed: string | null = null;
  test.afterEach(() => {
    if (changed) script("bone-list.mjs", changed);
    changed = null;
  });
  test("a class on Essentials: only its bones, even when the class's list changes halfway", async ({ page }) => {
    test.setTimeout(420_000);
    const region = regionOn("male", "skull-bones", { ...STANDARD, list: "essentials" });
    const id = script("assign-lab.mjs", "dissection-skull-bones", seed.chem.periods[0].id);
    const run = `/labs/dissection-skull-bones/lab?mode=guided&assignment=${id}`;
    changed = id;
    script("bone-list.mjs", id, "essentials");
    await page.goto(run);
    await enter(page, "guided");
    await hearSalty(page);
    await use(page, /^Go in: the skull/);
    await expect(page.getByTestId("objective-tracker")).toContainText("Pick up a bone (0 of 7 so far)");
    await expect(page.getByTestId("bones-card")).toBeVisible({ timeout: 60_000 });
    // The vomer is on Extended, and the sphenoid on Standard.
    await expect(page.getByTestId("bones-card")).not.toContainText(/Vomer|Sphenoid/);
    await lab3d(page).focus();
    await page.keyboard.press("n");
    await expect(page.getByTestId("bone-card")).toHaveAttribute("data-bone", region.set![0].id);
    const first = region.set![0].check!.choices[0];
    await page.getByTestId("quick-check").getByRole("button", { name: first, exact: true }).click();
    await expect(page.getByTestId("quick-check")).toContainText(`✓ ${first}`);
    await lab3d(page).focus();
    await page.keyboard.press("m");
    await expect(page.getByTestId("save-status")).toContainText("All changes saved", { timeout: 30_000 });

    // The class moves to Extended: work that's started keeps its own list.
    script("bone-list.mjs", id, "extended");
    await page.goto(run);
    await page.getByTestId("enter-lab").click();
    await expect(page.getByTestId("lab-start")).toBeEnabled({ timeout: 120_000 });
    await page.getByTestId("lab-start").click();
    await expect(lab3d(page)).toHaveAttribute("aria-label", /1 of 7 bones picked up/, { timeout: 60_000 });
    await pickUpAll(page, region, 1);
    await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();
    await page.getByTestId("practical-start").click();
    const stations = drawPractical(region, script("lab-attempt-id.mjs", id));
    expect(stations).toHaveLength(9);
    for (const [i, s] of stations.entries()) {
      await expect(page.getByTestId("station")).toHaveAttribute("data-station", String(i + 1));
      await answer(page, region, s);
      await page.getByTestId("station-next").click();
    }
    await page.getByTestId("hand-in-open").click();
    await page.getByTestId("hand-in-yes").click();
    await expect(page.getByTestId("report-total")).toHaveText("100 / 100", { timeout: 30_000 });
  });

  test("a class's own list, with single names added and left out, is what its student gets", async ({ page }) => {
    test.setTimeout(180_000);
    const id = script("assign-lab.mjs", "dissection-skull-bones", seed.chem.periods[0].id);
    changed = id;
    giveOwn(id);
    // From the lab's page, as a student gets there.
    await page.goto(`/labs/dissection-skull-bones?assignment=${id}`);
    await page.getByTestId("lab-enter").click();
    await enter(page, "guided");
    await hearSalty(page);
    await use(page, /^Go in: the skull/);
    await hasOwnList(page);
  });
});

test.describe("the class's bone list, on its unit", () => {
  test.use({ storageState: authFile("teacher") });
  let id: string | null = null;
  test.afterEach(() => { if (id) script("bone-list.mjs", id); id = null; });

  test("the line says the list; Change says what's assigned, and saves a new one", async ({ page }) => {
    id = script("assign-lab.mjs", "dissection-arm-bones", seed.chem.periods[0].id, "ungraded", seed.chem.units.moles);
    script("bone-list.mjs", id);
    await page.goto(`/classes/${seed.chem.id}/units`);
    const line = unit(page, "Unit 2: Moles").getByTestId("bone-list-line");
    await expect(line).toContainText("Bone list: Standard (45 bones and 56 parts)");
    // Only on a unit with a bone lab.
    await expect(page.getByTestId("bone-list-line")).toHaveCount(1);

    await line.getByRole("button", { name: "Change the bone list" }).click();
    const pop = page.getByTestId("change-bone-list");
    await expect(pop.getByTestId("bone-list-change-note")).toContainText(/bone labs? (is|are) assigned in this class/);
    await expect(pop.getByRole("button", { name: "No changes yet" })).toBeDisabled();
    await pop.getByRole("radio", { name: /Essentials/ }).check();
    await expect(pop.getByTestId("bone-list-picker")).toContainText("30 bones and 22 parts on this list.");
    await expect(pop).toContainText("Checked names are on this list. Unchecked names are left out.");
    // One bone off, by keyboard.
    await pop.locator("summary").first().press("Enter");
    const first = pop.getByRole("checkbox").first();
    await expect(first).toBeChecked();
    await first.press("Space");
    await expect(first).not.toBeChecked();
    await expect(pop.getByRole("button", { name: "Undo the changes to Essentials" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/master/i);
    await pop.getByRole("button", { name: "Save the new list" }).click();
    await expect(pop).toHaveCount(0);
    await expect(line).toContainText("✓ Saved");
    await expect(line).toContainText(/Essentials.*29 bones/);

    // Still there after a reload, and at phone width nothing hangs over the side.
    await page.setViewportSize({ width: 375, height: 760 });
    await page.reload();
    await expect(line).toContainText(/Essentials.*29 bones/);
    await line.getByRole("button", { name: "Change the bone list" }).click();
    await pop.locator("summary").first().click();
    await expect(pop.getByRole("checkbox").first()).not.toBeChecked();
    expect(await pop.evaluate((el) => [el, ...el.querySelectorAll("*")].filter((e) => getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
    await page.keyboard.press("Escape");
    await expect(pop).toHaveCount(0);
  });
});

test.describe("adding one bone lab: which list it will use", () => {
  test.use({ storageState: authFile("teacher") });
  const units = `/classes/${seed.chem.id}/units`;
  const pick = async (page: Page, lab: string) => {
    await page.goto(units);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByText("+ Add to unit").click();
    await page.getByRole("button", { name: /^Lab here/ }).click();
    const picker = page.getByTestId("lab-picker");
    await picker.getByTestId("lab-picker-show-all").check();
    await picker.getByTestId("lab-picker-card").filter({ hasText: lab }).getByTestId("lab-picker-add").click();
    return page.getByTestId("add-bone-lab");
  };
  test.beforeEach(() => { script("bone-list.mjs", seed.chem.id); });
  test.afterEach(() => { script("bone-list.mjs", seed.chem.id); });

  test("no list yet: it's picked once, and someone else's pick isn't replaced", async ({ page, context }) => {
    test.setTimeout(120_000);
    script("assign-lab.mjs", "dissection-arm-bones", seed.chem.periods[0].id, "ungraded", seed.chem.units.moles);
    await page.setViewportSize({ width: 375, height: 760 });
    const box = await pick(page, "Bones: the skull");
    await expect(box).toContainText("It goes in Unit 2: Moles.");
    await expect(box).toContainText("This class has no bone list yet. Pick it once, here.");
    await expect(box).toContainText("In this lab, Standard is 15 bones and 13 parts.");
    // Bone labs already assigned have used Standard: moving off it says what happens to them.
    await expect(box.getByTestId("bone-list-change-note")).toHaveCount(0);
    await box.getByRole("radio", { name: /Essentials/ }).check();
    await expect(box.getByTestId("bone-list-change-note")).toContainText(/assigned in this class/);
    await expect(box).toContainText("In this lab, Essentials is 7 bones");
    expect(await box.evaluate((el) => [el, ...el.querySelectorAll("*")].filter((e) => getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1).length)).toBe(0);

    // Meanwhile, in another window, the class gets Extended.
    const other = await context.newPage(), theirs = await pick(other, "Bones: the spine and chest");
    await theirs.getByRole("radio", { name: /Extended/ }).check();
    await theirs.getByRole("button", { name: "Add with the Extended list" }).click();
    await expect(theirs).toHaveCount(0);
    await expect(other.getByTestId("bone-list-line")).toContainText("Bone list: Extended");
    await other.close();

    await box.getByRole("button", { name: "Add with the Essentials list" }).click();
    await expect(box.getByRole("alert")).toContainText("Someone just picked Extended for this class");
    await expect(box.getByTestId("bone-list-has")).toContainText("This class uses Extended, so this lab will too.");
    await expect(box.getByTestId("bone-list-picker")).toHaveCount(0);
    await box.getByRole("button", { name: "Add with the Extended list" }).press("Enter");
    await expect(box).toHaveCount(0);
    await expect(page.getByTestId("toast")).toContainText("It uses the class’s bone list: Extended.");
    await expect(unit(page, "Unit 2: Moles").locator("li").filter({ hasText: "Bones: the skull" }).first()).toBeVisible();
    await expect(unit(page, "Unit 2: Moles").getByTestId("bone-list-line")).toContainText("Bone list: Extended (55 bones and 81 parts)");
    await expect(page.locator("body")).not.toContainText(/master/i);
  });

  test("the class has a list: it's said, nothing is asked; a muscle lab has no step; Cancel adds nothing", async ({ page }) => {
    script("bone-list.mjs", seed.chem.id, "essentials");
    const box = await pick(page, "Bones: the hip and leg");
    await expect(box.getByTestId("bone-list-has")).toContainText("This class uses Essentials, so this lab will too.");
    await expect(box.getByRole("radio")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(page.getByTestId("lab-picker")).toBeVisible();
    const thigh = page.getByTestId("lab-picker-card").filter({ hasText: "Dissection: the thigh" });
    await thigh.getByTestId("lab-picker-add").click();
    await expect(page.getByTestId("lab-picker")).toHaveCount(0);
    await expect(box).toHaveCount(0);
    await page.reload();
    await expect(unit(page, "Unit 2: Moles").locator("li").filter({ hasText: "Bones: the hip and leg" })).toHaveCount(0);
  });
});

test.describe("as a teacher's preview", () => {
  test.use({ storageState: authFile("teacher") });
  test.afterEach(() => { script("bone-list.mjs", seed.chem.id); });

  test("Preview on a bone lab's page in a class has that class's own list", async ({ page }) => {
    test.setTimeout(180_000);
    script("assign-lab.mjs", "dissection-skull-bones", seed.chem.periods[0].id, "ungraded", seed.chem.units.moles);
    giveOwn(seed.chem.id);
    await page.goto(`/classes/${seed.chem.id}/units`);
    await closeTour(page);
    await unit(page, "Unit 2: Moles").getByRole("link", { name: /Bones: the skull/ }).first().click();
    await page.getByTestId("lab-preview").click();
    await enter(page, "guided");
    await hearSalty(page);
    await use(page, /^Go in: the skull/);
    await hasOwnList(page);
    await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");
  });

  test("free play by keyboard: every region, the bodies, the credits, finishing and leaving ask first", async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto("/labs/dissection-arm/lab?mode=free&preview=1");
    await enter(page, "free");
    await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");
    // One of six skins, kept while the lab is open.
    const skin = () => page.evaluate(() => (window as { __labSkin?: number }).__labSkin);
    const first = await skin();
    expect([1, 2, 3, 4, 5, 6]).toContain(first);
    // The other body.
    await card(page).getByRole("button", { name: "Female" }).click();
    await expect(card(page).getByRole("button", { name: "Female" })).toHaveAttribute("aria-pressed", "true");
    // Any region.
    await use(page, /^Go in: the forearm/);
    await expect(card(page)).toContainText("palm up", { timeout: 60_000 });
    await expect(card(page).getByRole("button", { name: "Practice these muscles" })).toBeVisible({ timeout: 60_000 });
    await use(page, /^Peel back: skin/);
    await expect(lab3d(page)).toHaveAttribute("aria-label", /1 of 10 layers open/);
    await page.keyboard.press("m");
    await expect(lab3d(page)).toHaveAttribute("aria-label", /0 of 10 layers open/);
    await expect(page.getByTestId("practical-start")).toHaveCount(0);

    await page.keyboard.press("?");
    await expect(page.getByTestId("controls-help")).toBeVisible();
    await page.getByTestId("controls-help-close").click();
    await page.keyboard.press("b");
    await expect(page.getByTestId("view-back")).toHaveCount(0);
    // The same skin after the other body, another region and coming back.
    expect(await skin()).toBe(first);

    await page.getByTestId("menu").click();
    await expect(page.getByTestId("credit-line")).toContainText("BodyParts3D");
    await page.getByTestId("credit-line").getByRole("button", { name: "More" }).click();
    await expect(page.getByTestId("credits")).toContainText("CC BY 4.0");
    await page.getByTestId("credits-close").click();

    await page.getByTestId("menu").click();
    await page.getByTestId("finish-free-play").click();
    await page.getByTestId("finish-yes").click();
    await expect(page.getByTestId("free-results")).toContainText("The forearm: 1 of 10 layers opened");
    await page.getByTestId("report-close").click();
    await page.getByTestId("menu").click();
    await page.getByTestId("leave-lab").click();
    await expect(page.getByTestId("leave-confirm")).toBeVisible();
    await page.getByTestId("leave-yes").click();
    await expect(page).toHaveURL(/\/labs\/dissection-arm$/);
  });

  test("the body stays whole from every side until its skin is peeled", async ({ page, context }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-thigh/lab?mode=free&preview=1&tone=3");
    await enter(page, "free");
    await hearSalty(page);
    const { red } = await looker(page, context);
    for (const sex of ["Male", "Female"]) {
      await card(page).getByRole("button", { name: sex, exact: true }).click();
      await card(page).getByRole("button", { name: "The thigh", exact: true }).click();
      await expect(card(page).getByRole("button", { name: "Peel back: skin and fat" })).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(4000);
      await lab3d(page).focus();
      for (let i = 0; i < 6; i++) {
        expect(await red(), `${sex}, turned ${i} times`).toBeLessThan(0.0005);
        for (let k = 0; k < 3; k++) await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(1000);
      }
      await page.getByRole("button", { name: "Best view" }).click();
      await card(page).getByRole("button", { name: "Peel back: skin and fat" }).click();
      await expect.poll(red, { timeout: 15_000 }).toBeGreaterThan(0.001);
      await lab3d(page).focus();
      await page.keyboard.press("b");
      await expect(page.getByTestId("view-back")).toHaveCount(0);
    }
  });

  test("turned over, the arm's skin still meets the chest: no hole at the shoulder", async ({ page, context }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-arm/lab?mode=free&preview=1&tone=3");
    await enter(page, "free");
    await hearSalty(page);
    const { look } = await looker(page, context);
    for (const sex of ["Male", "Female"]) {
      await card(page).getByRole("button", { name: sex, exact: true }).click();
      await card(page).getByRole("button", { name: "The upper arm", exact: true }).click();
      await expect(card(page).getByRole("button", { name: "Peel back: skin and fat" })).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(4000);
      await page.getByRole("button", { name: "Flip the body" }).click();
      await page.waitForTimeout(3000);
      await lab3d(page).focus();
      // Round to the chest, which is where the hole was.
      for (const turns of [12, 3, 3, 6]) {
        for (let k = 0; k < turns; k++) await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(1200);
        const seen = await look();
        expect(seen.red, `${sex}, ${turns} more turns: muscle`).toBeLessThan(0.0002);
        expect(seen.dark, `${sex}, ${turns} more turns: the inside`).toBeLessThan(0.001);
      }
      await page.keyboard.press("b");
      await expect(page.getByTestId("view-back")).toHaveCount(0);
    }
  });

  test("the thigh: every layer, front and back, then the practical", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-thigh/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "Female" }).click();
    await card(page).getByRole("button", { name: "The thigh" }).click();
    await expect(card(page).getByRole("button", { name: "Peel back: skin and fat" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("practical-start")).toHaveCount(0);
    await peelAll(page, regionOn("female", "thigh", STANDARD));
    await page.getByTestId("practical-start").click();
    await expect(page.getByTestId("station")).toHaveAttribute("data-station", "1");
    // Twelve dots, and they stay in their box.
    for (const width of [1280, 1024, 800, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const over = await page.getByTestId("objective-tracker").evaluate((el) => { const r = el.getBoundingClientRect(); return Math.max(...[...el.querySelectorAll("li")].map((d) => d.getBoundingClientRect().right - r.right)); });
      expect(over, `dots at ${width}`).toBeLessThanOrEqual(0);
    }
  });

  test("one bone in the hand: its key parts, labels on and off, and practice", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-arm-bones/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "The shoulder and arm bones" }).click();
    await page.getByTestId("bones-card").getByRole("button", { name: /^Humerus/ }).click({ timeout: 60_000 });
    const labels = page.locator("[data-label]:visible");
    for (const name of ["Head of the humerus", "Trochlea", "Capitulum"]) await expect(labels.filter({ hasText: name })).toBeVisible({ timeout: 30_000 });
    await card(page).getByRole("button", { name: "Labels" }).click();
    await expect(labels).toHaveCount(0);
    await card(page).getByRole("button", { name: "Labels" }).click();
    // A part that faces away: it says so, and only turns when asked.
    await page.locator('[data-part="humerus capitulum"]').click();
    await expect(page.locator('[data-part="humerus capitulum"]')).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Turn it over" }).click();
    await page.getByRole("button", { name: "Show me" }).click();
    await expect(page.getByRole("button", { name: "Show me" })).toHaveCount(0);
    await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();

    await card(page).getByRole("button", { name: "Practice these bones" }).click();
    await card(page).getByRole("button", { name: "Start: 12 questions" }).click();
    await expect(page.getByTestId("question")).toHaveAttribute("data-skill", "bone");
    await expect(labels).toHaveCount(0);
    const region = regionOn("male", "arm-bones", STANDARD), of = (await page.getByTestId("question").getAttribute("data-muscle"))!;
    await page.getByTestId("question").getByRole("textbox").fill(boneThing(region, of).name);
    await card(page).getByRole("button", { name: "Check" }).click();
    await expect(page.getByTestId("question")).toContainText(`✓ ${boneThing(region, of).name}`);
  });

  test("the leg's bones on the other body: every bone, the hip's key parts, then the practical", async ({ page }) => {
    test.setTimeout(300_000);
    const region = regionOn("female", "leg-bones", STANDARD);
    await page.goto("/labs/dissection-leg-bones/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "Female" }).click();
    await card(page).getByRole("button", { name: "The hip and leg bones" }).click();
    await page.getByTestId("bones-card").getByRole("button", { name: /^Hip bone/ }).click({ timeout: 60_000 });
    await expect(page.locator("[data-part]")).toHaveCount(8);
    // A hole is a part too.
    await page.locator('[data-part="hip foramen"]').click();
    await expect(page.locator('[data-part="hip foramen"]')).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();
    await pickUpAll(page, region, 1);
    await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();
    await page.getByTestId("practical-start").click();
    await expect(page.getByTestId("station")).toHaveAttribute("data-station", "1");
  });

  test("the spine and chest: what's hidden behind another bone has no label until it's seen", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-trunk-bones/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "The spine and chest bones" }).click();
    await page.getByTestId("bones-card").getByRole("button", { name: /^Lumbar vertebrae/ }).click({ timeout: 60_000 });
    const labels = page.locator("[data-label]:visible");
    await expect(labels.filter({ hasText: "Body of a vertebra" })).toBeVisible({ timeout: 30_000 });
    await expect(labels.filter({ hasText: "Spinous process" })).toHaveCount(0);
    await page.getByRole("button", { name: "Turn it over" }).click();
    await expect(labels.filter({ hasText: "Spinous process" })).toBeVisible();
    await expect(labels.filter({ hasText: "Body of a vertebra" })).toHaveCount(0);
  });

  test("the thigh on a narrow phone, every layer open: the task box covers no button", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-thigh/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "The thigh" }).click();
    await expect(card(page).getByRole("button", { name: "Peel back: skin and fat" })).toBeVisible({ timeout: 60_000 });
    await peelAll(page, regionOn("male", "thigh", STANDARD));
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.getByTestId("tracker-task")).toHaveText("Practice, then start the lab practical");
    const task = (await page.getByTestId("objective-tracker").boundingBox())!;
    for (const b of [page.getByTestId("view-back"), page.getByRole("button", { name: "Flip the body" }), page.getByRole("button", { name: "Best view" })]) expect((await b.boundingBox())!.y).toBeGreaterThanOrEqual(task.y + task.height);
  });

  test("the arm's bones: names stay clear of the view's buttons, and on a narrow phone so does the task", async ({ page }) => {
    test.setTimeout(300_000);
    const region = regionOn("male", "arm-bones", STANDARD), boxOf = async (l: Locator) => (await l.boundingBox())!;
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto("/labs/dissection-arm-bones/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "The shoulder and arm bones" }).click();
    for (const b of region.set!) {
      await page.getByTestId("bones-card").getByRole("button", { name: new RegExp(`^${b.name}`) }).click({ timeout: 60_000 });
      await expect(page.getByTestId("bone-card")).toBeVisible();
      if (b.parts.length) {
        await expect(page.locator("[data-label]:visible").first()).toBeVisible({ timeout: 30_000 });
        // The bone has come to rest.
        await page.waitForTimeout(1500);
        await expect.poll(async () => {
          const v = await boxOf(page.getByTestId("view-buttons")), over: string[] = [];
          for (const l of await page.locator("[data-label]:visible").all()) { const q = await l.boundingBox(); if (q && q.x < v.x + v.width && q.x + q.width > v.x && q.y < v.y + v.height && q.y + q.height > v.y) over.push((await l.textContent())!); }
          return over.join();
        }, { message: b.name }).toBe("");
      }
      await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();
    }
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByTestId("practical-start").click();
    await expect(page.getByTestId("tracker-stage")).toHaveText("Lab practical");
    const task = await boxOf(page.getByTestId("objective-tracker"));
    expect((await boxOf(page.getByTestId("view-buttons"))).y).toBeGreaterThanOrEqual(task.y + task.height);
  });

  test("the skull on the other body: a bone with no key parts, then a seam", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/labs/dissection-skull-bones/lab?mode=guided&preview=1");
    await enter(page, "guided");
    await hearSalty(page);
    await card(page).getByRole("button", { name: "Female" }).click();
    await card(page).getByRole("button", { name: "The skull bones" }).click();
    await page.getByTestId("bones-card").getByRole("button", { name: /^Sphenoid bone/ }).click({ timeout: 60_000 });
    await expect(page.locator("[data-part]")).toHaveCount(0);
    await page.getByTestId("bone-card").getByRole("button", { name: /Put it back/ }).click();
    await page.getByTestId("bones-card").getByRole("button", { name: /^Frontal bone/ }).click();
    await expect(page.locator("[data-part]")).toHaveCount(3);
    await page.locator('[data-part="frontal coronal"]').click();
    await expect(page.locator('[data-part="frontal coronal"]')).toHaveAttribute("aria-pressed", "true");
  });

  test("a model that doesn't load says so, and Try again gets it", async ({ page }) => {
    test.setTimeout(240_000);
    await page.route("**/labs/dissection/forearm.bin", (r) => r.abort());
    await page.goto("/labs/dissection-arm/lab?mode=free&preview=1");
    await enter(page, "free");
    await use(page, /^Go in: the forearm/);
    await expect(page.getByTestId("model-failed")).toBeVisible();
    await page.unroute("**/labs/dissection/forearm.bin");
    await page.getByTestId("model-failed").getByRole("button", { name: "Try again" }).click();
    await expect(card(page).getByRole("button", { name: "Practice these muscles" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("model-failed")).toHaveCount(0);
  });

  test("phone width: the body, Salty, the Menu and the card fit without overlapping", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/labs/dissection-abs/lab?mode=guided&preview=1&dev=1");
    await enter(page, "guided");
    await hearSalty(page);
    const apart = async (extra: Record<string, Locator>) => {
      const all = { ...Object.fromEntries(["salty-panel", "menu", "live-controls", "objective-tracker", "dev-panel"].map((id) => [id, page.getByTestId(id)])), "Flip the body": page.getByRole("button", { name: "Flip the body" }), ...extra };
      const boxes = await Promise.all(Object.entries(all).map(async ([id, at]) => ({ id, box: (await at.boundingBox())! })));
      for (const { id, box } of boxes) {
        expect(box.x, id).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, id).toBeLessThanOrEqual(391);
      }
      const clear = (a: number, b: number, c: number, d: number) => a + b <= c + 1 || c + d <= a + 1;
      for (const a of boxes) for (const b of boxes) if (a.id < b.id) expect(clear(a.box.y, a.box.height, b.box.y, b.box.height) || clear(a.box.x, a.box.width, b.box.x, b.box.width), `${a.id} and ${b.id} apart`).toBe(true);
    };
    await apart({});
    await page.getByTestId("live-controls").getByRole("button", { name: "The abs" }).click();
    await expect(page.getByRole("button", { name: "Best view" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("live-controls").getByRole("button", { name: "Peel back: skin and fat" })).toBeVisible({ timeout: 60_000 });
    await apart({ "Whole body": page.getByTestId("view-back"), "Best view": page.getByRole("button", { name: "Best view" }) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });
});
