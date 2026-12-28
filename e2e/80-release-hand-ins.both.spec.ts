import { expect, test, type Page } from "@playwright/test";
import { closeTour, material, unit } from "./helpers";
import { authFile, seed } from "./seed-data";

// The Dec 20 release (docs/review/release-dec20.md): a hand-in in the units
// line's world. In its own unit per browser, so Chromium and WebKit don't meet:
// 1. A new hand-in starts hidden on the Units board, with the Hand-in tag; its
//    eye shows it to every period, and Hand-ins in Materials lists it.
// 2. The student (Period 2) finds it in its unit on the class page, opens it
//    and gets back to the page they came from.
// 3. The unit's eye hides the unit: the student no longer sees the hand-in,
//    nor opens it by its link. Shown again, it's back.
// Lane b.
const { chem } = seed;
const units = `/classes/${chem.id}/units`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

const unitName = (browserName: string) => `Hand-ins and the eye ${browserName}`;
const title = (browserName: string) => `Titration photos ${browserName} ${seed.tag}`;
let studentUrl = "";

/** The test's unit, opened (a unit after the current one starts closed). */
async function openHere(page: Page, browserName: string) {
  const toggle = unit(page, unitName(browserName)).getByRole("button", { name: unitName(browserName), exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

async function asStudent(page: Page) {
  const context = await page.context().browser()!.newContext({ storageState: authFile("student") });
  return { student: await context.newPage(), context };
}

test("1. a new hand-in starts hidden; its eye shows it to every period; Hand-ins in Materials lists it", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
  await page.getByLabel("New unit").fill(unitName(browserName));
  await page.getByRole("button", { name: "Add unit" }).click();
  const here = unit(page, unitName(browserName));
  await expect(here).toBeVisible();

  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByRole("menuitem", { name: /^Hand-in here/ }).click();
  // The page drops ?new=1 once it has selected the name (builder-shell), so either address is right here.
  await expect(page).toHaveURL(/\/classes\/[^/]+\/hand-ins\/[0-9a-f-]{36}(\?new=1)?$/);
  await page.getByTestId("handin-name").fill(title(browserName));
  await page.getByTestId("handin-name").press("Tab");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved");

  await page.goto(units);
  await openHere(page, browserName);
  const row = unit(page, unitName(browserName)).getByTestId("unit-row").filter({ has: page.getByRole("link", { name: title(browserName), exact: true }) });
  await expect(row).toContainText("Hand-in");
  await expect(row).toContainText("Hidden from students");
  await row.getByRole("button", { name: "Hidden from students. Click to show." }).click();
  const panel = page.getByTestId("show-panel");
  await expect(panel.getByRole("radio", { name: "All 3 periods, now" })).toBeChecked();
  await panel.getByRole("button", { name: "Show to 3 periods" }).click();
  await expect(panel).toBeHidden();
  await expect(row).not.toContainText("Hidden from students");
  await expect(row.getByRole("button", { name: "Shown to students. Click to hide." })).toBeVisible();

  await page.goto(`/classes/${chem.id}/materials`);
  await page.getByRole("button", { name: "Hand-ins", exact: true }).click();
  await expect(material(page, title(browserName))).toContainText(unitName(browserName));
  await expect(material(page, "Moles practice")).toHaveCount(0);
});

test("2. the student finds it in its unit and gets back to the unit from it", async ({ page, browserName }) => {
  const { student, context } = await asStudent(page);
  await student.goto(`/classes/${chem.id}/work`);
  await closeTour(student);
  // Its unit, opened (it may open on its own: it has open work).
  const group = student.locator("details").filter({ has: student.locator("summary", { hasText: unitName(browserName) }) });
  await expect(group).toHaveCount(1);
  if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
  await expect(group).toHaveAttribute("open", "");
  const link = student.getByRole("link", { name: title(browserName) }).filter({ visible: true }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(student.getByRole("heading", { level: 1, name: title(browserName) })).toBeVisible();
  studentUrl = new URL(student.url()).pathname;
  // The page they came from, with the unit still open.
  await student.getByTestId("item-unit-link").filter({ visible: true }).click();
  await expect(student).toHaveURL(new RegExp(`/classes/${chem.id}/work`));
  await expect(group).toHaveAttribute("open", "");
  await expect(link).toBeVisible();
  await context.close();
});

test("3. the unit's eye hides the hand-in from the student; shown again, it's back", async ({ page, browserName }) => {
  await page.goto(units);
  await closeTour(page);
  const here = unit(page, unitName(browserName));
  await here.getByRole("button", { name: "Unit shown to students. Click to hide." }).click();
  await expect(page.getByTestId("toast")).toContainText("Unit hidden from students");

  const { student, context } = await asStudent(page);
  await student.goto(`/classes/${chem.id}/work`);
  await expect(student.getByText(unitName(browserName))).toHaveCount(0);
  await expect(student.getByText(title(browserName))).toHaveCount(0);
  await student.goto(studentUrl);
  await expect(student.getByRole("heading", { level: 1, name: title(browserName) })).toHaveCount(0);

  await unit(page, unitName(browserName)).getByRole("button", { name: "Unit hidden from students. Click to show." }).click();
  await page.getByTestId("unit-show-panel").getByRole("button", { name: "Show unit" }).click();
  await expect(unit(page, unitName(browserName)).getByRole("button", { name: "Unit shown to students. Click to hide." })).toBeVisible();
  await student.goto(studentUrl);
  await expect(student.getByRole("heading", { level: 1, name: title(browserName) })).toBeVisible();
  await context.close();
});
