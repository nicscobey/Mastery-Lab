import { expect, test, type Browser, type Page } from "@playwright/test";
import { acceptConfirm, settled, unit, unitMenu } from "./helpers";
import { seedMaterialsClass, type MaterialsClass } from "./materials-seed";
import { seed } from "./seed-data";

// Materials and the Find box (docs/materials-design.md;
// docs/review/materials.md): everything in a class in one list, sorted and
// filtered; Units with only units; a Unit box on every thing's page; and Find,
// which never ends at nothing. Its own class (e2e/materials-seed.ts).

// WebKit on a Mac can take two seconds for each click in these long lists.
test.describe.configure({ mode: "serial", timeout: 150_000 });

let c: MaterialsClass;
let page: Page;
test.beforeAll(async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  c = await seedMaterialsClass(`m90-${browserName}`);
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
const url = (rest: string) => `/classes/${c.courseId}${rest}`;
// The app keeps the page before this one, hidden.
const rows = (p: Page = page) => p.getByTestId("material").filter({ visible: true });
const row = (title: string) => rows().filter({ has: page.getByRole("rowheader", { name: title }) });
const names = async () => rows().locator('th[scope="row"]').evaluateAll((x) => x.map((e) => e.querySelector(".font-semibold")!.textContent!.replace(/ ?↗.*/, "").trim()));
const choose = (label: string, option: string) => page.getByRole("combobox", { name: label, exact: true }).filter({ visible: true }).selectOption({ label: option });
const count = () => page.getByTestId("materials-count").filter({ visible: true });
const finder = (p: Page = page) => p.getByTestId("find").filter({ visible: true }).getByRole("combobox");
const panel = (p: Page = page) => p.getByTestId("find-panel").filter({ visible: true });
const found = (title: string, p: Page = page) => panel(p).getByRole("listitem").filter({ hasText: title });
const rowMenu = async (title: string, item: string) => {
  await page.getByLabel(`More for ${title}`, { exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
const shot = (name: string, p: Page = page) => p.screenshot({ path: `test-results/${name}.png`, fullPage: true });
const noSideways = async (p: Page = page) => expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

test("1. everything in the class is in one list, whether or not it's in a unit or showing", async () => {
  await page.goto(url("/units"));
  await page.getByRole("navigation", { name: "Class", exact: true }).filter({ visible: true }).getByRole("link", { name: "Materials" }).click();
  await expect(rows()).toHaveCount(15);
  await settled(page);
  await expect(count()).toContainText("15 things in this class");
  // What was changed last is first, and says what students see of it.
  await expect(row("Molar mass hand-in")).toContainText("Unit 4: Chemical Composition");
  await expect(row("Molar mass hand-in")).toContainText("Only Period 2");
  await expect(row("Mole conversions practice")).toContainText("Yes");
  await expect(row("Hydrate lab report")).toContainText("From ");
  await expect(row("Percent composition quiz")).toContainText("No questions yet");
  await expect(row("Reactions packet")).toContainText("Assigned, but Unit 5 is hidden");
  await expect(row("Stoichiometry review game")).toContainText("No unit");
  await expect(row("Empirical formulas")).toContainText("6 of the 10 questions it needs");
  await expect(row("Lab safety reminder")).toContainText("Saved as a draft");
  await expect(row("Moles pretest")).toHaveCount(0);
  await shot("materials");
});

test("2. sorted by name, kind and unit, with the headings or the menu, and kept on reload", async () => {
  await page.getByRole("button", { name: "Name", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(async () => (await names()).slice(0, 2)).toEqual(["Acid–base titration", "Bonding simulation"]);
  await page.getByRole("button", { name: "Name", exact: true }).click();
  await expect.poll(async () => (await names())[0]).toBe("What a mole looks like");
  await page.reload();
  await expect(page.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "descending");

  await choose("Sort by", "Kind");
  await expect(page.getByTestId("materials").getByRole("rowheader", { name: /^Assessments 2/ })).toBeVisible();
  await shot("materials-kind");
  await choose("Sort by", "Unit");
  await expect(page.getByTestId("materials").getByRole("rowheader", { name: /^No unit 3/ })).toBeVisible();
  await expect(page.getByTestId("materials").getByRole("rowheader", { name: /^Rubrics and class news 2/ })).toBeVisible();
  await shot("materials-unit");
  await choose("Sort by", "Due date");
  await expect.poll(async () => (await names()).slice(0, 1)).toEqual(["Mole conversions practice"]);
});

test("3. in a unit or not, by state and by kind; nothing left says so, with a way out", async () => {
  await page.goto(url("/materials"));
  await choose("Unit", "Not in a unit");
  await expect.poll(async () => (await names()).sort()).toEqual(["Acid–base titration", "Periodic table online", "Stoichiometry review game"]);
  await expect(count()).toHaveText("3 things not in a unit");
  await choose("Unit", "In a unit");
  await expect(rows()).toHaveCount(10);
  await choose("Unit", "Any or none");
  await choose("Show", "Archived (1)");
  await expect.poll(names).toEqual(["Moles pretest"]);
  await page.getByRole("button", { name: "Rubrics", exact: true }).click();
  await expect(page.getByTestId("nothing-matches")).toBeVisible();
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(rows()).toHaveCount(15);
  // Questions show only when they're asked for.
  await page.getByRole("button", { name: "Questions", exact: true }).click();
  await expect(rows()).toHaveCount(18);
  await expect(row("Balance the combustion of propane.")).toContainText("In Unit 5 quiz: Balancing");
  // The old address of a filter on Units.
  await page.goto(url("/units?show=skills"));
  await expect(page).toHaveURL(/\/materials\?kind=skills$/);
  await expect(rows()).toHaveCount(2);
});

test("4. a row's menu: put in a unit, mark, show, archive and bring back", async () => {
  await page.goto(url("/materials"));
  await rowMenu("Stoichiometry review game", "Put in a unit…");
  const box = page.getByTestId("move-to");
  await shot("materials-move");
  await box.getByLabel(/^Where does/).selectOption({ label: "Unit 4: Chemical Composition" });
  await box.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByTestId("toast")).toContainText("“Stoichiometry review game” is now in Unit 4: Chemical Composition.");
  await expect(row("Stoichiometry review game")).toContainText("Unit 4: Chemical Composition");

  await rowMenu("Acid–base titration", "Put in a unit…");
  await box.getByLabel(/^Where does/).selectOption({ label: "Make a new unit…" });
  await box.getByRole("textbox", { name: "New unit" }).fill("Unit 6: Solutions");
  await box.getByRole("button", { name: "Make the unit and move" }).click();
  await expect(row("Acid–base titration")).toContainText("Unit 6: Solutions");

  await rowMenu("Acid–base titration", "Mark as not finished");
  await expect(row("Acid–base titration")).toContainText("You marked it");
  await rowMenu("Acid–base titration", "Mark as finished");
  await expect(row("Acid–base titration")).toContainText("Hidden");

  // A resource shows at once; graded work asks who and when.
  await rowMenu("Stoichiometry review game", "Show to students…");
  await expect(row("Stoichiometry review game")).toContainText("Yes");
  await rowMenu("Acid–base titration", "Show to students…");
  await page.getByTestId("show-panel").getByRole("button", { name: "Show to 2 periods" }).click();
  await expect(row("Acid–base titration")).toContainText("Yes");
  await rowMenu("Stoichiometry review game", "Hide from students");
  await expect(row("Stoichiometry review game")).toContainText("Hidden");
  await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
  await expect(row("Stoichiometry review game")).toContainText("Yes");

  await rowMenu("Lab report rubric", "Archive");
  await expect(row("Lab report rubric")).toHaveCount(0);
  await choose("Show", "Archived (2)");
  await rowMenu("Lab report rubric", "Bring back");
  await expect(row("Lab report rubric")).toHaveCount(0);
  await choose("Show", "Everything (15)");
  await expect(row("Lab report rubric")).toBeVisible();

  // A link has no page: it's changed here.
  await rowMenu("Periodic table online", "Edit link");
  await page.getByTestId("edit-link").getByTestId("link-title").or(page.getByTestId("link-title")).first().fill("Periodic table (web)");
  await page.getByTestId("edit-link").getByRole("button", { name: "Save", exact: true }).click();
  await expect(row("Periodic table (web)")).toBeVisible();
});

test("5. Select: move several, hide several", async () => {
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const bar = page.getByRole("region", { name: "Selected things" });
  await page.getByLabel("Select Bonding simulation").check();
  await page.getByLabel("Select Periodic table (web)").check();
  await expect(bar).toContainText("2 selected");
  await shot("materials-select");
  await bar.getByRole("button", { name: "Move to…" }).click();
  await page.getByTestId("move-to").getByLabel(/^Where do/).selectOption({ label: "No unit" });
  await page.getByTestId("move-to").getByRole("button", { name: "Move", exact: true }).click();
  await expect(row("Bonding simulation")).toContainText("No unit");
  await page.getByLabel("Select Bonding simulation").check();
  await page.getByLabel("Select Periodic table (web)").check();
  await bar.getByRole("button", { name: "Show to students…" }).click();
  await expect(row("Periodic table (web)")).toContainText("Yes");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(bar).toHaveCount(0);
});

test("6. Units has only units; + New starts with the one being taught and says where things went", async () => {
  await page.goto(url("/units"));
  await expect(unit(page, "Unit 4: Chemical Composition")).toBeVisible();
  await expect(unit(page, "No unit")).toHaveCount(0);
  await expect(page.getByText("Search this class")).toHaveCount(0);
  await shot("units-clean");
  await page.locator("summary", { hasText: "+ New" }).filter({ visible: true }).click();
  await expect(page.getByTestId("goes-in").locator("option:checked")).toHaveText("Unit 4: Chemical Composition");
  await shot("units-new");
  await page.getByRole("menuitem", { name: /^Link/ }).click();
  await page.getByTestId("link-url").fill("https://example.org/moles");
  await page.getByTestId("link-title").fill("Mole videos");
  await page.getByTestId("add-link").getByRole("button", { name: /^Add/ }).click();
  await expect(page.getByTestId("toast")).toContainText("“Mole videos” is in Unit 4: Chemical Composition, hidden from students.");
  await expect(unit(page, "Unit 4: Chemical Composition")).toContainText("Mole videos");
});

test("7. deleting a unit asks where its things go", async () => {
  await unitMenu(page, "Unit 6: Solutions", "Delete unit");
  const box = page.getByTestId("delete-unit");
  await expect(box).toContainText("It has 1 thing in it. Nothing in it is deleted.");
  await box.getByRole("button", { name: "Move it and delete the unit" }).click();
  await expect(box.getByRole("alert")).toHaveText("Choose where it goes.");
  await box.getByLabel("Move it to").selectOption({ label: "No unit (you’ll find it in Materials)" });
  await shot("units-delete");
  await box.getByRole("button", { name: "Move it and delete the unit" }).click();
  await expect(unit(page, "Unit 6: Solutions")).toHaveCount(0);
  // An empty one just asks.
  await unitMenu(page, "Unit 3: Bonding", "Delete unit");
  await acceptConfirm(page, "Delete Unit 3: Bonding? There's nothing in it.");
  await expect(unit(page, "Unit 3: Bonding")).toHaveCount(0);
  await page.goto(url("/materials?unit=none"));
  await expect(row("Acid–base titration")).toBeVisible();
});

test("8. a thing's own page says which unit it's in, and changes it", async () => {
  await row("Acid–base titration").getByRole("link", { name: "Acid–base titration" }).click();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).filter({ visible: true }).getByRole("link", { name: "Materials" })).toBeVisible();
  const box = page.getByTestId("unit-box").filter({ visible: true });
  await expect(box.locator("option:checked")).toHaveText("No unit");
  await box.selectOption({ label: "Unit 4: Chemical Composition" });
  await expect(page.getByText("Moved", { exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).filter({ visible: true }).getByRole("link", { name: "Units" })).toBeVisible();
  await shot("item-page");
  await page.goto(url("/materials"));
  await row("Molar mass hand-in").getByRole("link").click();
  await expect(page.getByTestId("unit-box").filter({ visible: true }).locator("option:checked")).toHaveText("Unit 4: Chemical Composition");
  await shot("item-page-builder");
});

test("9. Find: what changed last, names, words inside, other words, pages, students, other classes", async () => {
  await page.goto(url("/units"));
  await finder().click();
  await expect(panel()).toContainText("What was changed last");
  await expect(panel().getByRole("link", { name: "Not in a unit" })).toBeVisible();
  await shot("find-open");

  await finder().fill("molar");
  // Its questions come a moment later, and don't push the hand-in off the list.
  await expect(found("Molar mass question").first()).toBeVisible();
  await expect(found("Molar mass hand-in")).toBeVisible();
  await expect(found("Molar forces practice")).toContainText(c.otherName);
  await shot("find-molar");
  // Inside a hand-in's instructions and a question.
  await finder().fill("propane");
  await expect(found("Balance the combustion of propane.")).toBeVisible();
  await finder().fill("periodic table");
  await expect(found("Molar mass hand-in")).toContainText("In its instructions:");
  await finder().fill("worksheets");
  await expect(panel()).toContainText("Worksheets are called hand-ins here.");
  await expect(found("Molar mass hand-in")).toBeVisible();
  await finder().fill("titation");
  await expect(found("Acid–base titration").first()).toBeVisible();
  await finder().fill("late policy");
  await expect(found("Late work")).toBeVisible();
  await finder().fill("avery");
  await expect(found(c.studentName)).toContainText("Period 2");
  // A name brings students first.
  await expect(page.getByTestId("find-panel").getByRole("heading", { level: 3 }).first()).toHaveText("Students");
  await finder().fill("zzyzx");
  await expect(panel().getByTestId("find-nothing")).toContainText("Nothing has “zzyzx” in it");
  await expect(panel().getByRole("link", { name: "Everything" })).toBeVisible();
  await shot("find-nothing");
});

test("10. Find: archived things come back, keys work, and Enter shows it all in Materials", async () => {
  await finder().fill("pretest");
  await found("Moles pretest").getByRole("button", { name: "Bring back Moles pretest" }).click();
  await expect(found("Moles pretest").getByRole("button")).toHaveCount(0);
  await finder().fill("molar");
  await expect(found("Molar mass hand-in")).toBeVisible();
  await finder().press("ArrowDown");
  await expect(panel().locator("[data-found]").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel()).toHaveCount(0);
  await expect(finder()).toBeFocused();
  await finder().press("Enter");
  await expect(page).toHaveURL(/\/materials\?q=molar$/);
  await expect(count()).toContainText("with “molar”");
  await expect(row("Molar mass hand-in")).toBeVisible();
  await shot("materials-results");
  await page.getByRole("button", { name: /^Stop showing only results/ }).click();
  await expect(count()).toContainText("in this class");
  await page.goto("/");
  await finder().fill("molar forces");
  await expect(found("Molar forces practice")).toContainText(c.otherName);
  await shot("find-home");
});

test("11. on a phone: one column, nothing off the side, and Find", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url("/materials"));
  await expect(row("Molar mass hand-in")).toContainText("Period 2 sees it");
  await settled(page);
  await noSideways();
  await shot("materials-phone");
  await choose("Kind", "Labs");
  await expect(rows()).toHaveCount(1);
  await page.getByLabel("More for Acid–base titration", { exact: true }).filter({ visible: true }).click();
  await shot("materials-phone-menu");
  await page.keyboard.press("Escape");
  await finder().fill("molar");
  await expect(found("Molar mass hand-in")).toBeVisible();
  await noSideways();
  await page.screenshot({ path: "test-results/find-phone.png" });
  await page.goto(url("/units"));
  await expect(page.getByRole("region", { name: "Unit 4: Chemical Composition" })).toBeVisible();
  await shot("units-phone");
  await noSideways();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(url("/materials"));
  await expect(rows().first()).toBeVisible();
  await expect(finder()).toBeVisible();
  await noSideways();
  await page.screenshot({ path: "test-results/materials-sideways.png" });
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("12. a helper finds the work they grade, and not what's for making the class", async ({ browser }) => {
  const h = await as(browser, c.helperEmail);
  await h.goto(url("/units"));
  await expect(h.getByRole("link", { name: "Materials", exact: true })).toHaveCount(0);
  await finder(h).fill("molar");
  await expect(found("Molar mass hand-in", h)).toBeVisible();
  await expect(panel(h).locator('[data-kind="skill"], [data-kind="question"], [data-kind="rubric"]')).toHaveCount(0);
  await shot("find-helper", h);
  await h.goto(url("/materials"));
  await expect(h).toHaveURL(new RegExp(`/classes/${c.courseId}$`));
  const answer = await h.request.get(`/api/find?class=${c.courseId}&questions=1`);
  expect(await answer.json()).toEqual({ questions: [] });
  // Someone else's class isn't there at all.
  expect((await h.request.get(`/api/find?class=${seed.chem.id}`)).status()).toBe(404);
  await h.context().close();
});

test("13. an earlier year's closed class: Find says which year, and Materials only opens things", async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url("/units"));
  await finder().fill("sand");
  await expect(found("Density of sand practice")).toContainText(`${c.courseName}, 2024–25`);
  await page.goto(`/classes/${c.closedId}/materials`);
  await expect(page.getByTestId("closed-class-note").filter({ visible: true })).toContainText("Nothing here can change");
  await expect(rows()).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Select", exact: true }).filter({ visible: true })).toHaveCount(0);
  await expect(page.locator("summary", { hasText: "+ New" }).filter({ visible: true })).toHaveCount(0);
  await page.getByLabel("More for Density of sand practice").filter({ visible: true }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Open"]);
  await page.keyboard.press("Escape");
  await shot("materials-closed");
  // Find works there too, and a thing's page says its unit without a box to change it.
  await finder().fill("density");
  await found("Density of sand practice").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/classes/${c.closedId}/practice/`));
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).filter({ visible: true })).toContainText("Materials");
  await expect(page.getByTestId("unit-box").filter({ visible: true })).toHaveCount(0);
});

test("14. See as a student on work in a hidden unit says why it can't open", async () => {
  await page.goto(url("/materials"));
  await rowMenu("Mole conversions practice", "Move to another unit…");
  const box = page.getByTestId("move-to");
  await box.getByLabel(/^Where does/).selectOption({ label: "Unit 5: Chemical Reactions" });
  await box.getByRole("button", { name: "Move", exact: true }).click();
  await expect(row("Mole conversions practice")).toContainText("Unit 5 is hidden");
  for (const title of ["Mole conversions practice", "Reactions packet"]) {
    await page.goto(url("/materials"));
    await row(title).getByRole("link", { name: title }).click();
    await expect(page).not.toHaveURL(/\/materials/);
    await page.getByTestId("see-as-student").filter({ visible: true }).click();
    await expect(page.getByTestId("see-as-student-error").filter({ visible: true })).toHaveText("Students can’t see this: its unit, “Unit 5: Chemical Reactions”, is hidden. Show the unit first.");
    await expect(page.getByTestId("student-view-bar")).toHaveCount(0);
  }
});

test("14b. however long the unit's name, that message moves nothing on the page, at any width", async () => {
  const name = `Unit 5: Chemical Reactions, ${"with predicting products and net ionic equations ".repeat(2)}${"x".repeat(18)}`.slice(0, 120).trim();
  await page.goto(url("/units"));
  await unitMenu(page, "Unit 5: Chemical Reactions", "Rename");
  await page.getByLabel("Unit name").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).click();
  await expect(unit(page, name)).toBeVisible();
  await page.goto(url("/materials"));
  // Not assigned yet: its page has Assign… beside the button.
  await row("Unit 5 quiz: Balancing").getByRole("link", { name: "Unit 5 quiz: Balancing" }).click();
  await expect(page).toHaveURL(/\/tests\//);
  const assign = page.getByTestId("header-assign").filter({ visible: true });
  const status = page.getByTestId("save-status").filter({ visible: true });
  const press = page.getByTestId("see-as-student").filter({ visible: true });
  const box = page.getByRole("alertdialog", { name: "Student view didn’t open" });
  for (const width of [320, 390, 768, 1024, 1200, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(press).toBeEnabled();
    const places = async () => [await assign.boundingBox(), await status.boundingBox()];
    await settled(page);
    const before = await places();
    await press.click();
    await expect(box).toContainText(`its unit, “${name}”, is hidden`);
    expect(await places(), `at ${width}`).toEqual(before);
    const at = (await assign.boundingBox())!;
    expect(at.x + at.width, `Assign at ${width}`).toBeLessThanOrEqual(width);
    const over = (await box.boundingBox())!;
    expect(over.x).toBeGreaterThanOrEqual(0);
    expect(over.x + over.width).toBeLessThanOrEqual(width);
    await noSideways();
    if (width === 390 || width === 1024) await page.screenshot({ path: `test-results/student-view-hidden-${width}.png` });
    await box.getByRole("button", { name: "OK" }).click();
    await expect(box).toHaveCount(0);
    await expect(press).toBeFocused();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("15. a practice and its skill archived together, and brought back together, whichever is first in the list", async () => {
  // Not assigned: a skill a period is practicing stays.
  const list = `/classes/${c.otherId}/materials`;
  const both = ["Molar forces", "Molar forces practice"];
  const listed = (n: number) => expect.poll(async () => (await names()).filter((x) => both.includes(x)).length).toBe(n);
  const tick = async () => {
    await page.getByRole("button", { name: "Select", exact: true }).filter({ visible: true }).click();
    for (const title of both) await page.getByLabel(`Select ${title}`, { exact: true }).filter({ visible: true }).check();
    return page.getByRole("region", { name: "Selected things" });
  };
  const order = async (direction: "ascending" | "descending") => {
    const heading = page.getByRole("columnheader", { name: "Name" });
    await expect(async () => {
      if ((await heading.getAttribute("aria-sort")) !== direction) await page.getByRole("button", { name: "Name", exact: true }).click();
      await expect(heading).toHaveAttribute("aria-sort", direction, { timeout: 1_000 });
    }).toPass();
  };
  await page.goto(list);
  await order("ascending"); // the skill first
  await (await tick()).getByRole("button", { name: "Archive", exact: true }).click();
  await acceptConfirm(page);
  await listed(0);

  await page.goto(`${list}?show=archived`);
  await order("descending"); // the practice first
  await (await tick()).getByRole("button", { name: "Bring back", exact: true }).click();
  await listed(0);
  await page.goto(list);
  await listed(2);
});
