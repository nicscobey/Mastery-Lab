import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Page, type Route } from "@playwright/test";
import { seedFamily } from "./family-seed";
import { closeTour, settled, unit } from "./helpers";
import { seedMaterialsClass, type MaterialsClass } from "./materials-seed";
import { seedNotesClass } from "./notes-seed";
import { seed } from "./seed-data";

// The library (docs/library-design.md; docs/review/library.md): search, item
// pages, adding to classes with a guess at the unit, Undo, the way in from
// Units, Materials and Find, and that only teachers can get to it. Its own
// classes (e2e/materials-seed.ts): Honors Chemistry, teaching "Unit 4:
// Chemical Composition" now, with a titration lab in no unit; and Physics.
test.describe.configure({ mode: "serial", timeout: 150_000 });

const RATIOS = "Introduction to Stoichiometry";
const BALANCING = "Balancing equations";
let c: MaterialsClass;
let page: Page;
test.beforeAll(async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  c = await seedMaterialsClass(`m97-${browserName}`);
  page = await as(browser, c.teacherEmail);
});

async function as(browser: Browser, email: string) {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto("/login");
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(seed.password);
  await p.locator('form button[type="submit"]').click();
  await expect(p).not.toHaveURL(/\/login/);
  return p;
}
// The app keeps the page before this one, hidden.
const see = (p: Page, testId: string) => p.getByTestId(testId).filter({ visible: true });
const items = (p: Page = page) => see(p, "library-item");
const item = (name: string, p: Page = page) => items(p).filter({ has: p.getByRole("link", { name, exact: true }) });
const names = () => items().getByRole("heading", { level: 3 }).allTextContents();
const search = (p: Page = page) => p.getByRole("searchbox", { name: "Search the library" }).filter({ visible: true });
const box = () => see(page, "library-add-box");
const inBox = (name: string) => box().getByTestId("library-add-class").filter({ hasText: name });
const toast = () => see(page, "toast");
const button = (name: string | RegExp, p: Page = page) => p.getByRole("button", { name }).filter({ visible: true });
// `whole`: not with a pop-up open. Chromium stretches the page for it, and once stood still for good.
const shot = (name: string, p: Page = page, whole = true) => p.screenshot({ path: `test-results/${name}.png`, fullPage: whole });
const noSideways = async (p: Page = page) => expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const plainWords = async (p: Page = page) => {
  await expect(p.locator("main").filter({ visible: true })).not.toContainText(/master|assignment/i);
};

test("1. Library is in the menu; its first page says what fits the unit being taught, and only what's real", async () => {
  await page.goto("/");
  await closeTour(page);
  await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Library");
  const rec = see(page, "library-recommended");
  await expect(rec).toContainText(`Because ${c.courseName} is on “Unit 4: Chemical Composition”.`);
  await expect(rec.getByTestId("library-item")).toHaveCount(1);
  await expect(rec).toContainText("Moles, particles and mass");
  // A class whose name says physics isn't guessed at.
  await expect(rec.getByRole("button", { name: c.otherName })).toHaveCount(0);
  await expect(button(/^Lessons/)).toContainText("2");
  await expect(button(/^Labs/)).toContainText("21");
  await expect(button(/^Practice/)).toContainText("2");
  await expect(button(/^Checks/)).toContainText("2");
  await expect(button(/^Notes/)).toContainText("2");
  await plainWords();
  await noSideways();
  await shot("library");
});

test("2. search: plain words, slips, mistakes and minutes; Back from an item comes back to it", async () => {
  await search().fill("titation");
  await expect(items()).toHaveCount(1);
  await expect(item("Acid–base titration")).toContainText(`In ${c.courseName}, no unit`);
  await search().fill("balancing");
  await expect.poll(async () => (await names()).slice(0, 2)).toEqual([BALANCING, BALANCING]);
  await search().fill("students flip the ratio");
  await expect(items().first()).toContainText("Goal: Write the mole ratio");
  await search().fill("lab under 30 min");
  await expect(page.getByText("We read that as: 30 minutes or less, Labs.")).toBeVisible();
  await search().fill("unit 6 gases");
  await expect(page.getByText(/numbers its units differently/)).toBeVisible();
  await expect(items().first()).toContainText("Gas laws");
  await shot("library-search");

  await items().first().getByRole("link", { name: "Gas laws", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Gas laws");
  await page.getByRole("link", { name: "← Library" }).filter({ visible: true }).click();
  await expect(search()).toHaveValue("unit 6 gases");
  await expect(items().first()).toContainText("Gas laws");

  await search().fill("photosynthesis");
  await expect(see(page, "library-nothing")).toContainText("The library has chemistry and biology so far.");
  await button("Browse the library").click();
  await expect(search()).toHaveValue("");

  // A part of the subject, then the browser's Back.
  await button(/^Reactions/).click();
  await expect(see(page, "library-count")).toHaveText("6 results");
  await button("Can be added now").click();
  await expect.poll(names).toEqual([BALANCING, "The unlabeled jar"]);
  await page.goBack();
  await expect(see(page, "library-recommended")).toBeVisible();
});

test("3. a lab that's only a preview can be tried and not added", async () => {
  await search().fill("vsepr");
  const lab = item("Molecular shape, polarity and IMFs");
  await expect(lab).toContainText("Preview only");
  await expect(lab.getByTestId("library-add")).toHaveCount(0);
  await expect(lab.getByRole("link", { name: /^Preview/ })).toHaveAttribute("href", "/labs/molecular-polarity/lab?mode=guided&preview=1");
  await lab.getByRole("link", { name: "Molecular shape, polarity and IMFs", exact: true }).click();
  await expect(page.getByText("You can try this one, but not add it to a class yet.").filter({ visible: true })).toBeVisible();
  await expect(see(page, "library-add")).toHaveCount(0);
  await expect(see(page, "library-preview")).toBeVisible();
  await plainWords();
  await noSideways();
  await shot("library-preview-only");
  // Only planned: not here at all.
  await page.goto("/library/boyles-law");
  await expect(page.getByText("This page could not be found").filter({ visible: true })).toBeVisible();
});

test("4. add to two classes: the unit whose name fits is filled in, a new unit is made, and Undo takes both back", async () => {
  await page.goto("/library/lesson-balancing-equations");
  await expect(page.getByTestId("lesson-inside")).toBeVisible();
  await shot("library-lesson");
  await see(page, "library-add").click();
  // Both classes are saved as chemistry, so neither is ticked for them.
  await expect(box().getByTestId("library-add-go")).toHaveText("Choose a class");
  await inBox(c.courseName).getByRole("checkbox").check();
  await expect(inBox(c.courseName).getByRole("combobox").locator("option:checked")).toHaveText("Unit 5: Chemical Reactions");
  await expect(inBox(c.courseName)).toContainText("Picked because the unit’s name fits.");
  await inBox(c.otherName).getByRole("checkbox").check();
  await inBox(c.otherName).getByRole("combobox").selectOption({ label: "A new unit" });
  await box().getByRole("button", { name: "Add 2 items to 2 classes" }).click();
  await expect(inBox(c.otherName).getByRole("alert")).toHaveText("Enter a name for the new unit.");
  await inBox(c.otherName).getByLabel("Name of the new unit").fill("Extra chemistry");
  await expect(box().getByRole("checkbox", { name: /^Its practice/ })).toBeChecked();
  await expect(box().getByRole("checkbox", { name: /^Its check/ })).not.toBeChecked();
  // A check means "will be added": in the heading, in the count, on each row and on the button.
  const what = box().getByTestId("library-what");
  const extra = (name: RegExp) => what.getByTestId("what-to-add-row").filter({ has: page.getByText(name) });
  await expect(what).toContainText("Checked items will be added. Unchecked items are left out.");
  await expect(what.getByTestId("what-to-add-count")).toHaveText("2 of 4 items will be added");
  await expect(extra(/^The lesson,/).getByRole("checkbox")).toBeDisabled();
  await expect(extra(/^Its practice$/)).toContainText("Will be added");
  await expect(extra(/^Its check$/)).toContainText("Won’t be added");
  await extra(/^Its check$/).getByRole("checkbox").check();
  await expect(extra(/^Its check$/)).toContainText("Will be added");
  await expect(what.getByTestId("what-to-add-count")).toHaveText("3 of 4 items will be added");
  await expect(box().getByTestId("library-add-go")).toHaveText("Add 3 items to 2 classes");
  await extra(/^Its check$/).getByRole("checkbox").uncheck();
  await inBox(c.otherName).getByRole("checkbox").uncheck();
  await expect(inBox(c.otherName)).toContainText("Won’t be added here");
  await expect(box().getByTestId("library-add-go")).toHaveText("Add 2 items");
  await inBox(c.otherName).getByRole("checkbox").check();
  await shot("library-add", page, false);
  await box().getByRole("button", { name: "Add 2 items to 2 classes" }).click();
  await expect(box()).toHaveCount(0);
  await expect(toast()).toContainText(`Added “${BALANCING}” and its practice to 2 classes. Students can’t see it yet.`);
  await expect(see(page, "library-in-classes")).toContainText(`${c.courseName}, Unit 5: Chemical Reactions; ${c.otherName}, Extra chemistry`);

  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast()).toContainText("Undone.");
  await expect(see(page, "library-in-classes")).toHaveCount(0);
  await see(page, "library-add").click();
  await inBox(c.otherName).getByRole("checkbox").check();
  await expect(inBox(c.otherName).getByRole("combobox").locator("option", { hasText: "Extra chemistry" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(box()).toHaveCount(0);
});

test("4b. a unit deleted meanwhile, an Undo whose answer is lost, and two pages adding at once", async () => {
  // The unit picked is deleted in another tab: the box says so, picks again, and Add then works.
  const other = await page.context().newPage();
  await page.goto("/library/lesson-balancing-equations");
  await see(page, "library-add").click();
  await inBox(c.otherName).getByRole("checkbox").check();
  await inBox(c.otherName).getByRole("combobox").selectOption({ label: "A new unit" });
  await inBox(c.otherName).getByLabel("Name of the new unit").fill("Short lived");
  await box().getByTestId("library-add-go").click();
  await expect(toast()).toContainText("Short lived in");
  // Pointing at it keeps it: what the other tab does can take longer than the 10 seconds it stays.
  await toast().hover();
  await other.goto("/library/lesson-mole-ratios");
  await see(other, "library-add").click();
  const there = other.getByTestId("library-add-class").filter({ hasText: c.otherName, visible: true });
  await there.getByRole("checkbox").check();
  await there.getByRole("combobox").selectOption({ label: "Short lived" });
  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast()).toContainText("Undone.");
  await see(other, "library-add-go").click();
  await expect(there.getByRole("alert")).toHaveText("The unit you picked was deleted. Check where it goes now, then choose Add again.");
  await expect(there.getByRole("combobox").locator("option:checked")).toHaveText("No unit. Keep it in Materials");
  await see(other, "library-add-go").click();
  await expect(see(other, "library-add-box")).toHaveCount(0);
  await expect(see(other, "library-in-classes")).toContainText(c.otherName);

  // Undo works, but its answer never arrives: the page still ends up right.
  let lost = 0;
  await other.route("**/*", async (route) => {
    const r = route.request();
    if (lost === 0 && r.method() === "POST" && r.headers()["next-action"] && (r.postData() ?? "").includes("madeUnitId")) {
      lost++;
      await route.fetch();
      return route.abort();
    }
    return route.fallback();
  });
  await see(other, "toast").getByRole("button", { name: "Undo" }).click();
  await expect(see(other, "toast")).toContainText("Undone.");
  expect(lost).toBe(1);
  await expect(see(other, "library-in-classes")).toHaveCount(0);

  // Two pages at the same moment: it goes in once.
  await page.goto("/library/lesson-mole-ratios");
  const pages = [page, other];
  for (const p of pages) {
    await see(p, "library-add").click();
    await p.getByTestId("library-add-class").filter({ hasText: c.otherName, visible: true }).getByRole("checkbox").check();
  }
  await Promise.all(pages.map((p) => see(p, "library-add-go").click()));
  // One says it added it; the other, that it's there already.
  for (const p of pages) await expect(see(p, "toast").filter({ hasText: "Added" }).or(see(p, "library-add-class").filter({ hasText: "Already in Materials" })).first()).toBeVisible();
  const added = await Promise.all(pages.map((p) => see(p, "toast").filter({ hasText: "Added" }).count()));
  expect(added[0] + added[1]).toBe(1);
  await see(pages[added.indexOf(1)], "toast").getByRole("button", { name: "Undo" }).click();
  await expect(see(pages[added.indexOf(1)], "library-in-classes")).toHaveCount(0);
  await other.close();
});

test("5. from a unit: the library knows where it goes, Add asks nothing, and it arrives hidden", async () => {
  await page.goto(`/classes/${c.courseId}/units`);
  await closeTour(page);
  const five = unit(page, "Unit 5: Chemical Reactions");
  await five.getByText("+ Add to unit").click();
  await expect(five.getByRole("menuitem", { name: /^Look in the library/ })).toBeVisible();
  await shot("library-from-units");
  await five.getByRole("menuitem", { name: /^Look in the library/ }).click();
  const into = see(page, "library-into");
  await expect(into).toContainText(`Adding to ${c.courseName}`);
  await expect(into.getByRole("combobox").locator("option:checked")).toHaveText("Unit 5: Chemical Reactions");
  await expect(see(page, "library-recommended")).toContainText("Because " + c.courseName + " is on “Unit 5: Chemical Reactions”.");
  await search().fill("mole ratios lesson");
  await expect(item(RATIOS).getByTestId("library-add")).toHaveText("Add with its practice");
  // On its page there's room to choose.
  await item(RATIOS).getByRole("link", { name: RATIOS, exact: true }).click();
  const extras = see(page, "library-extras");
  await expect(extras).toContainText("Checked items will be added with the lesson:");
  await expect(extras.getByRole("checkbox", { name: "Its practice Will be added" })).toBeChecked();
  await expect(see(page, "library-add")).toHaveText("Add 2 items");
  await extras.getByRole("checkbox", { name: "Its practice" }).uncheck();
  await expect(extras.getByRole("checkbox", { name: "Its practice Won’t be added" })).not.toBeChecked();
  await expect(see(page, "library-add")).toHaveText("Add 1 item");
  await shot("library-extras");
  await page.getByRole("link", { name: "← Library" }).filter({ visible: true }).click();
  await item(RATIOS).getByTestId("library-add").click();
  await expect(toast()).toContainText(`Added “${RATIOS}” and its practice to Unit 5: Chemical Reactions in ${c.courseName}.`);
  await expect(item(RATIOS).getByRole("button", { name: "In this class" })).toBeDisabled();
  await shot("library-into");
  // The class stays known on an item's page.
  await item(RATIOS).getByRole("link", { name: RATIOS, exact: true }).click();
  await expect(button("In this class")).toBeDisabled();
  await page.getByRole("link", { name: "← Library" }).filter({ visible: true }).click();
  await into.getByRole("link", { name: "Done, back to the class" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/units$`));
  const row = five.getByTestId("unit-row").filter({ hasText: RATIOS }).filter({ hasNotText: "Practice: " });
  await expect(async () => {
    if (!(await row.isVisible())) await five.locator('button[aria-expanded="false"]').first().click({ timeout: 10_000 });
    await expect(row).toBeVisible({ timeout: 5_000 });
  }).toPass();
  await expect(row).toContainText("Hidden from students");
});

const PRACTICE = "Practice: Introduction to Stoichiometry";

test("5b. practice came with the lesson: right after it, the teacher's own, and nobody has it until it's assigned", async () => {
  const five = unit(page, "Unit 5: Chemical Reactions");
  const rows = five.getByTestId("unit-row");
  await expect(rows.filter({ hasText: PRACTICE })).toBeVisible();
  const text = await rows.allTextContents();
  expect(text.findIndex((x) => x.includes(PRACTICE))).toBe(text.findIndex((x) => x.includes(RATIOS) && !x.includes(PRACTICE)) + 1);
  await shot("library-practice-in-unit");
  await rows.filter({ hasText: PRACTICE }).getByRole("link", { name: PRACTICE }).click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toContainText(PRACTICE);
  await expect(page.locator("main").filter({ visible: true })).toContainText("Fill in a BCA table");
  await shot("library-practice-in-class");
});

test("5c. practice is found when it's asked for; its page shows every question and answer; it can be left out or added alone", async () => {
  await page.goto("/library?q=mole+ratios");
  await expect(item(PRACTICE)).toHaveCount(0);
  await expect(item(RATIOS)).toContainText("comes with practice, and you can add notes and a check");
  await button(/^Practice\s*1$/).click();
  await expect(items()).toHaveCount(1);
  await search().fill("bca table worksheet");
  await expect(page.getByText(/We read that as: Practice/)).toBeVisible();
  await expect(item(PRACTICE)).toContainText("4 skills, 58 questions");
  await item(PRACTICE).getByRole("link", { name: PRACTICE, exact: true }).click();
  const inside = see(page, "practice-inside");
  await inside.getByText("Fill in a BCA table").click();
  const first = inside.getByTestId("practice-question").filter({ visible: true }).first();
  await expect(first).toContainText("Right answer: −4.0, +6.0");
  await expect(first.getByRole("table")).toContainText("+6.0");
  await expect(see(page, "library-in-classes")).toContainText(`${c.courseName}, Unit 5: Chemical Reactions`);
  await plainWords();
  await noSideways();
  await shot("library-practice");

  // The lesson without its practice, then the practice by itself.
  await page.goto("/library/lesson-balancing-equations");
  await see(page, "library-add").click();
  await inBox(c.otherName).getByRole("checkbox").check();
  await inBox(c.otherName).getByRole("combobox").selectOption({ label: "No unit. Keep it in Materials" });
  await box().getByRole("checkbox", { name: /^Its practice/ }).uncheck();
  await see(page, "library-add-go").click();
  await expect(toast()).toContainText(`Added “${BALANCING}” to Materials in ${c.otherName}.`);
  await page.getByRole("link", { name: `Practice: ${BALANCING}`, exact: true }).filter({ visible: true }).click();
  // The new page, not the one being left.
  await expect(page.getByRole("heading", { name: `Practice: ${BALANCING}`, exact: true }).filter({ visible: true })).toBeVisible();
  await expect(see(page, "library-in-classes")).toHaveCount(0);
  await see(page, "library-add").click();
  await inBox(c.otherName).getByRole("checkbox").check();
  await expect(box().getByRole("checkbox", { name: /^Its practice/ })).toHaveCount(0);
  await see(page, "library-add-go").click();
  await expect(toast()).toContainText(`Added “Practice: ${BALANCING}” to`);
  await expect(see(page, "library-in-classes")).toContainText(c.otherName);
  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast()).toContainText("Undone.");
  await expect(see(page, "library-in-classes")).toHaveCount(0);

  // It's added, but the answer never arrives: adding again doesn't make a second copy.
  let lost = 0;
  const drop = async (route: Route) => {
    const r = route.request();
    if (lost > 0 || r.method() !== "POST" || !(r.postData() ?? "").includes("practice-balancing-equations")) return route.fallback();
    lost++;
    await route.fetch();
    return route.abort();
  };
  await page.route("**/*", drop);
  await see(page, "library-add").click();
  await inBox(c.otherName).getByRole("checkbox").check();
  await see(page, "library-add-go").click();
  await expect(box().getByRole("alert")).toBeVisible();
  expect(lost).toBe(1);
  await page.unroute("**/*", drop);
  await see(page, "library-add-go").click();
  // The refusal, or the refreshed list right after it.
  await expect(inBox(c.otherName)).toContainText(/in this class already|Already in Materials/);
  await page.goto("/library/practice-balancing-equations");
  await expect(see(page, "library-in-classes").getByRole("link").filter({ hasText: c.otherName })).toHaveCount(1);
});

test("5d. Undo after the practice was changed: the lesson goes, the practice stays, and the message says both", async () => {
  await page.goto("/library/lesson-mole-ratios");
  await see(page, "library-add").click();
  await inBox(c.otherName).getByRole("checkbox").check();
  await see(page, "library-add-go").click();
  await expect(toast()).toContainText(`Added “${RATIOS}” and its practice to`);
  await toast().hover(); // Keeps it there.
  const other = await page.context().newPage();
  await other.goto("/library/practice-mole-ratios");
  await see(other, "library-in-classes").getByRole("link").filter({ hasText: c.otherName }).click();
  const title = other.getByRole("textbox").and(other.locator(`[value="${PRACTICE}"]`)).filter({ visible: true });
  await title.fill("My mole ratios");
  await other.keyboard.press("Tab");
  await expect(other.getByText("Saved automatically").filter({ visible: true })).toBeVisible();
  await other.reload();
  await expect(other.getByRole("heading", { level: 1 }).filter({ visible: true })).toContainText("My mole ratios");
  await other.close();
  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast()).toHaveText(/The lesson was taken out\. The practice stays, because it’s been changed, assigned or used since you added it\./);
  await shot("library-undo-part", page, false);
  await page.reload();
  await expect(see(page, "library-in-classes")).not.toContainText(c.otherName);
  await page.goto("/library/practice-mole-ratios");
  await expect(see(page, "library-in-classes")).toContainText(c.otherName);
});

const CHECK = `Check: ${BALANCING}`;

test("5e. a check: offered and not ticked, found as a quiz, and arrives as the teacher's own quiz that Undo takes back", async () => {
  await page.goto("/library?q=balancing+equations");
  await expect(item(CHECK)).toHaveCount(0);
  await search().fill("balancing exit ticket");
  await expect(page.getByText("We read that as: Checks")).toBeVisible();
  await expect(items()).toHaveCount(1);
  await expect(item(CHECK)).toContainText("Check · 5 questions");
  await item(CHECK).getByRole("link", { name: CHECK, exact: true }).click();
  const inside = see(page, "check-inside").getByTestId("practice-question");
  await expect(inside).toHaveCount(5);
  await expect(inside.first()).toContainText("Right answer: −4.0, +6.0");
  await expect(page.getByText("15 minutes for 5 questions, unless you change it").filter({ visible: true })).toBeVisible();
  await plainWords();
  await noSideways();
  await shot("library-check");

  // With its lesson, in the class that has neither.
  await page.getByRole("link", { name: BALANCING, exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(BALANCING);
  await see(page, "library-add").click();
  if (await inBox(c.courseName).getByRole("checkbox").isEnabled()) await inBox(c.courseName).getByRole("checkbox").check();
  await box().getByRole("checkbox", { name: /^Its check/ }).check();
  await shot("library-add-check", page, false);
  await see(page, "library-add-go").click();
  await expect(toast()).toContainText(`Added “${BALANCING}”, its practice and check to Unit 5: Chemical Reactions in ${c.courseName}.`);
  await toast().hover();
  const other = await page.context().newPage();
  await other.goto("/library/check-balancing-equations");
  await see(other, "library-in-classes").getByRole("link").click();
  await expect(other).toHaveURL(/\/tests\//);
  await expect(other.locator("main").filter({ visible: true })).toContainText("Check: Balancing equations, question 2");
  await plainWords(other);
  await shot("library-check-in-class", other);
  await other.goto(`/classes/${c.courseId}/units`);
  const five = unit(other, "Unit 5: Chemical Reactions");
  const rows = five.getByTestId("unit-row");
  await expect(async () => {
    if ((await rows.count()) === 0) await five.locator('button[aria-expanded="false"]').first().click({ timeout: 10_000 });
    await expect(rows.last()).toContainText(CHECK, { timeout: 5_000 });
  }).toPass();
  await expect(rows.last()).toContainText("Hidden from students");
  await other.close();
  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast()).toContainText("Undone.");
  await page.goto("/library/check-balancing-equations");
  await expect(see(page, "library-in-classes")).toHaveCount(0);

  // By itself, from the class; twice is once.
  await page.goto(`/library/check-balancing-equations?class=${c.courseId}`);
  await see(page, "library-add").click();
  await expect(toast()).toContainText(`Added “${CHECK}” to`);
  await toast().getByRole("link", { name: "See it" }).click();
  await expect(page).toHaveURL(/\/tests\//);
  await page.goto(`/library/check-balancing-equations?class=${c.courseId}`);
  await expect(button("In this class")).toBeDisabled();
});

const NOTES = `Notes: ${BALANCING}`;

test("5f. notes: read them first, then they're the teacher's own, hidden, and Undo takes them back", async () => {
  await page.goto("/library?q=balancing+slides");
  await expect(page.getByText("We read that as: Notes")).toBeVisible();
  await expect(items()).toHaveCount(1);
  await expect(item(NOTES)).toContainText("Notes · 14 slides");
  await expect(item(NOTES).getByRole("link", { name: `See the slides: ${NOTES}` })).toHaveText("See the slides");
  await item(NOTES).getByRole("link", { name: NOTES, exact: true }).click();
  const slides = see(page, "library-slide");
  await expect(slides).toHaveCount(14);
  await expect(slides.nth(1)).toContainText("Because it is.");
  await expect(slides.nth(1)).toContainText("Teaching notes: Say this on slide 2");
  await see(page, "notes-inside").getByRole("button", { name: "Handout" }).click();
  const handout = see(page, "notes-inside").getByTestId("handout");
  await expect(handout.getByTestId("handout-row")).toHaveCount(14);
  await expect(handout).not.toContainText(/hidden word|Because|Say this/);
  await plainWords();
  await noSideways();
  await shot("library-notes-handout");
  await handout.getByRole("button", { name: "See slide 2", exact: true }).click();
  await expect(see(page, "notes-where")).toHaveText("Slide 2 of 14");
  await shot("library-notes");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways();
  await shot("library-notes-phone");
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto(`/library/notes-balancing-equations?class=${c.courseId}`);
  await see(page, "library-add").click();
  await expect(toast()).toContainText(`Added “${NOTES}” to`);
  await expect(toast()).toContainText("Students can’t see them yet.");
  await toast().hover();
  const other = await page.context().newPage();
  await other.goto("/library/notes-balancing-equations");
  await see(other, "library-in-classes").getByRole("link").click();
  await expect(other).toHaveURL(/\/notes\//);
  await expect(other.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(NOTES);
  await expect(other.locator("main").filter({ visible: true })).toContainText("Slide 14 of 14");
  await shot("library-notes-in-class", other);
  // Taken back, its page leaves Recent too.
  const made = new URL(other.url()).pathname;
  const inRecent = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("stemwise-recent:")).flatMap((k) => (JSON.parse(localStorage.getItem(k)!) as { href: string }[]).map((r) => r.href)));
  await expect.poll(inRecent).toContain(made);
  await other.close();
  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast()).toContainText("Undone.");
  expect(await inRecent()).not.toContain(made);
  await page.goto("/library/notes-balancing-equations");
  await expect(see(page, "library-in-classes")).toHaveCount(0);
});

test("5g. a lesson brings its notes when they're ticked, and what's been changed stays when it's undone", async () => {
  await page.goto("/library/lesson-mole-ratios");
  await see(page, "library-add").click();
  const mine = inBox(c.otherName).getByRole("checkbox");
  await mine.check();
  const notes = box().getByRole("checkbox", { name: /^Its notes/ });
  await expect(notes).not.toBeChecked();
  await notes.check();
  // This class kept the practice from before (5d), so it isn't added or counted again.
  const practice = box().getByRole("checkbox", { name: "Its practice Already in this class" });
  await expect(practice).toBeDisabled();
  await expect(practice).not.toBeChecked();
  await expect(box().getByTestId("what-to-add-count")).toHaveText("2 of 4 items will be added");
  await expect(box().getByTestId("library-add-go")).toHaveText("Add 2 items");
  await shot("library-add-notes", page, false);
  await see(page, "library-add-go").click();
  await expect(toast()).toContainText(`Added “${RATIOS}” and its notes to`);
  await toast().hover();
  const other = await page.context().newPage();
  await other.goto("/library/notes-mole-ratios");
  await see(other, "library-in-classes").getByRole("link").first().click();
  await expect(other).toHaveURL(/\/notes\//);
  await other.getByRole("button", { name: /^Show/ }).filter({ visible: true }).first().click();
  await expect(other.getByText(/Students can (see|open)|Shown/).filter({ visible: true }).first()).toBeVisible();
  await other.close();
  await toast().getByRole("button", { name: "Undo" }).click();
  await expect(toast().or(page.getByRole("main").getByRole("alert")).filter({ visible: true }).first()).toContainText("The notes stay, because they’ve been changed, assigned or used since you added them.");
});

test("6. the ways in: beside + New and first in it, on Materials too, and in Find after the class's own things", async () => {
  await page.goto(`/classes/${c.courseId}/materials`);
  await page.locator("summary", { hasText: "+ New" }).filter({ visible: true }).click();
  await expect(page.getByRole("menuitem").filter({ visible: true }).first()).toContainText("Look in the library");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Look in the library", exact: true }).filter({ visible: true }).click();
  await expect(see(page, "library-into").getByRole("combobox").locator("option:checked")).toHaveText("Unit 4: Chemical Composition");
  await see(page, "library-into").getByRole("link", { name: "Done, back to the class" }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.courseId}/materials$`));

  const find = see(page, "find").getByRole("combobox");
  await find.click();
  const panel = see(page, "find-panel");
  // Its first list is there before the words go in. Once, on GitHub in WebKit, `fill` put them in as the list
  // arrived and the box never got them (docs/review/find-keeps-words.md). Typing just then is in 85-early-typing.
  await expect(panel.getByRole("heading", { name: "What was changed last" })).toBeVisible();
  await find.fill("gas laws");
  await expect(find).toHaveValue("gas laws");
  await expect(panel.getByRole("heading", { name: "In the library" })).toBeVisible();
  await panel.getByRole("link", { name: /Gas laws/ }).click();
  await expect(page).toHaveURL(/\/library\/gas-laws\?/);
  await settled(page);
});

test("7. at phone width", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const address of ["/library", "/library?q=balancing", "/library/lesson-mole-ratios", "/library/practice-mole-ratios", "/library/check-mole-ratios", "/library/redox", `/library?class=${c.courseId}`]) {
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await noSideways();
  }
  await page.goto("/library?q=balancing");
  await item(BALANCING).first().getByTestId("library-add").click();
  await expect(box()).toBeInViewport({ ratio: 1 });
  await shot("library-phone-add", page, false);
  await page.keyboard.press("Escape");
  await page.goto("/library");
  await expect(search()).toBeVisible();
  await shot("library-phone");
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("7b. an item's page, opened from a class: its buttons end at the right edge, whatever the width", async () => {
  const actions = see(page, "library-actions");
  // Add, or "In this class".
  const last = actions.getByRole("button").last();
  for (const address of [`/library/titration?class=${c.otherId}`, `/library/lesson-mole-ratios?class=${c.otherId}`, `/library/lesson-mole-ratios?class=${c.courseId}`, "/library/lesson-mole-ratios"]) {
    await page.goto(address);
    for (const width of [660, 768, 900, 1024, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(last).toBeVisible();
      const gap = await last.evaluate((el) => {
        const main = el.closest("main")!;
        return main.getBoundingClientRect().right - parseFloat(getComputedStyle(main).paddingRight) - el.getBoundingClientRect().right;
      });
      expect(Math.abs(gap), `${address} at ${width}`).toBeLessThanOrEqual(1);
      await noSideways();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(actions).toBeVisible();
    await noSideways();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("7c. a bone lab says which bone list each class will use, or asks once", async () => {
  const setList = (id: string, list = "") => execFileSync("node", [path.join(__dirname, "bone-list.mjs"), id, ...(list ? [list] : [])]);
  setList(c.courseId, "essentials");
  setList(c.otherId);
  await page.goto("/library/dissection-skull-bones");
  await see(page, "library-add").click();
  const go = box().getByTestId("library-add-go"), step = box().getByTestId("bone-list-step");
  for (const name of [c.courseName, c.otherName]) await inBox(name).getByRole("checkbox").uncheck();
  await expect(go).toHaveText("Choose a class");
  await expect(step).toHaveCount(0);

  // A class with a list: it's said, and nothing is asked.
  await inBox(c.courseName).getByRole("checkbox").check();
  await expect(step.getByTestId("bone-list-has")).toContainText("This class uses Essentials, so this lab will too.");
  await expect(step.getByRole("radio")).toHaveCount(0);
  await expect(go).toHaveText("Add with the Essentials list");

  // And one without: it's picked here, for that class only.
  await inBox(c.otherName).getByRole("checkbox").check();
  await expect(step.getByTestId("bone-list-has")).toContainText(`${c.courseName} uses Essentials`);
  await expect(step).toContainText(`No bone list yet: ${c.otherName}. Pick it once, here.`);
  await step.getByRole("radio", { name: /Extended/ }).check();
  await expect(step).toContainText("In this lab, Extended is ");
  await expect(step.getByText("Checked names are on this list. Unchecked names are left out.")).toBeVisible();
  await step.locator("summary").first().click();
  await expect(step.getByTestId("what-to-add-row").first()).toContainText("On the list");
  await step.getByTestId("what-to-add-row").first().getByRole("checkbox").uncheck();
  await expect(step.getByTestId("what-to-add-row").first()).toContainText("Left out");
  await step.getByRole("button", { name: "Undo the changes to Extended" }).click();
  await expect(go).toHaveText("Add to 2 classes");
  await shot("library-bone-list", page, false);
  await page.setViewportSize({ width: 375, height: 760 });
  expect(await box().evaluate((el) => [el, ...el.querySelectorAll("*")].filter((e) => getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
  await shot("library-bone-list-phone", page, false);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Meanwhile someone picks one for it: theirs stays, the lab waits, and the other class has it already.
  setList(c.otherId, "standard");
  await go.click();
  await expect(inBox(c.otherName).getByRole("alert")).toContainText("Someone just picked Standard for this class");
  await expect(inBox(c.courseName)).toContainText("Already in ");
  await inBox(c.otherName).getByRole("checkbox").check();
  await expect(step.getByTestId("bone-list-has")).toContainText("This class uses Standard");
  await go.click();
  await expect(box()).toHaveCount(0);
  await expect(toast()).toContainText(`in ${c.otherName}`);
  await expect(toast()).toContainText("It uses the class’s bone list: Standard.");
  await plainWords();

  // From a class, it still says which list before it's added.
  await page.goto(`/library/dissection-arm-bones?class=${c.courseId}`);
  await see(page, "library-add").click();
  await expect(step.getByTestId("bone-list-has")).toContainText("This class uses Essentials");
  await expect(go).toHaveText("Add with the Essentials list");
  // The class's list is changed while the box is open: it goes in with the new one, and says so.
  setList(c.courseId, "extended");
  await go.click();
  await expect(box()).toHaveCount(0);
  await expect(toast()).toContainText("The class’s bone list was changed while you were adding it, so it uses Extended, not Essentials.");
});

test("8. a teacher who only helps in a class is told they have none to add to", async ({ browser }) => {
  const p = await as(browser, c.helperEmail);
  await p.goto("/library");
  await expect(see(p, "library-recommended")).toHaveCount(0);
  await search(p).fill("titration");
  await item("Acid–base titration", p).getByTestId("library-add").click();
  await expect(p.getByTestId("library-add-box")).toContainText("You don’t have a class to add it to yet.");
  await p.context().close();
});

test("8b. every class has it already: the button says so, and offers nothing to add", async ({ browser, browserName }) => {
  const f = await seedNotesClass(`m97b-${browserName}`);
  // With one class there's nothing to choose.
  const p = await as(browser, f.teacherEmail);
  await p.goto("/library/lesson-balancing-equations");
  const [open, go] = [see(p, "library-add"), see(p, "library-add-go")];
  await open.click();
  await expect(go).toHaveText("Add 2 items");
  await go.click();
  await expect(see(p, "toast")).toContainText(`Added “${BALANCING}” and its practice`);
  await expect(see(p, "library-in-classes")).toBeVisible();
  await open.click();
  await expect(go).toHaveText("Already in this class");
  await expect(go).toBeDisabled();
  const its = see(p, "library-add-box");
  await expect(its).toContainText("Where it is");
  // It may be assigned by now, so nothing is said about who sees it.
  await expect(its).not.toContainText("Students can’t see");
  await expect(its.getByTestId("library-add-class")).toContainText("Already in ");
  await expect(its.getByTestId("library-what")).toHaveCount(0);
  await shot("library-already-in", p, false);
  await its.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(its).toHaveCount(0);
  await p.context().close();

  await page.goto("/library/lesson-balancing-equations");
  await see(page, "library-add").click();
  // The other tests may have left it in one of them.
  for (const name of [c.courseName, c.otherName]) if (await inBox(name).getByRole("checkbox").isEnabled()) await inBox(name).getByRole("checkbox").check();
  await see(page, "library-add-go").click();
  await expect(box()).toHaveCount(0);
  await expect(see(page, "library-in-classes")).toContainText(c.otherName);
  await see(page, "library-add").click();
  await expect(see(page, "library-add-go")).toHaveText("Already in all your classes");
  await page.keyboard.press("Escape");
});

test("9. students, observers and admins who don't teach can't get to it", async ({ browser, browserName }) => {
  const f = await seedFamily(`m97-${browserName}`, true);
  for (const email of [f.student.email, f.parent.email, f.admin.email]) {
    const p = await as(browser, email);
    for (const address of ["/library", "/library/lesson-mole-ratios", "/library?q=titration"]) {
      await p.goto(address);
      await expect(p, `${email} at ${address}`).not.toHaveURL(/\/library/);
      await expect(p.getByRole("searchbox", { name: "Search the library" })).toHaveCount(0);
    }
    await expect(p.getByRole("link", { name: "Library", exact: true })).toHaveCount(0);
    if (email !== f.admin.email) {
      expect((await p.request.get("/api/find?q=titration")).status()).toBe(404);
      // A lesson or lab nobody assigned them: its page says so, and it doesn't open, also with a made-up attempt.
      const made = "00000000-0000-4000-8000-000000000000";
      for (const more of ["", "&preview=1", `&assignment=${made}`, `&attempt=${made}`, `&attempt=${made}&practice=ratio`]) {
        await p.goto(`/labs/lesson-mole-ratios/lab?mode=guided${more}`);
        await expect(p, `${email} with ${more}`).toHaveURL(/\/labs\/lesson-mole-ratios(\?|$)/);
        await expect(p.getByTestId("lab-not-assigned")).toBeVisible();
      }
      await p.goto("/labs/titration/lab?mode=free&preview=1");
      await expect(p.getByTestId("lab-not-assigned")).toBeVisible();
    }
    await p.context().close();
  }
  // The teacher as the Test student.
  await page.goto(`/classes/${c.courseId}/units`);
  await page.getByTestId("see-as-student").click();
  await expect(page.getByTestId("student-view-bar")).toBeVisible();
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveCount(0);
  await page.goto("/library");
  await expect(page).not.toHaveURL(/\/library/);
});
