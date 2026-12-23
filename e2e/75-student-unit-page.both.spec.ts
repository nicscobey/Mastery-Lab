import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// The student's class page (docs/units-page-design.md §4, U4), in a class of
// its own per browser (e2e/student-page-fixture.mjs):
// 1. Up next answers "what's due tomorrow?" at a glance (timed: the design's
//    target is 10 seconds), with each item's status and one button. The unit
//    shows its items in the teacher's order, practice that opens later as
//    "Opens …", and each row is one big link.
// 2. Next / Previous walk the class in order (crossing units, skipping what
//    isn't open yet); ← Unit goes back with that unit open; an opened
//    resource says "✓ Opened".
// 3. At phone width Up next comes first and nothing runs off the side.
// Lane b, after 72.

test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("student") });

const fixtures = new Map<string, { courseId: string; unitA: string; unitB: string }>();
function classFor(browserName: string) {
  if (!fixtures.has(browserName)) {
    const out = execFileSync("node", ["e2e/student-page-fixture.mjs", seed.oneTeacher.email, seed.student.email, `Page ${browserName}`], { encoding: "utf8" });
    fixtures.set(browserName, JSON.parse(out));
  }
  return fixtures.get(browserName)!;
}
const name = (browserName: string, what: string) => `Page ${browserName} ${what}`;
const steps = (page: Page) => page.getByTestId("item-steps").filter({ visible: true });
const unitLink = (page: Page) => page.getByTestId("item-unit-link").filter({ visible: true });
const unitA = (page: Page, browserName: string) => page.getByTestId("student-unit").filter({ hasText: name(browserName, "Unit A") });

test("1. Up next shows what's due tomorrow at a glance; the unit lists its items in order, later work as Opens …", async ({ page, browserName }) => {
  const { courseId } = classFor(browserName);
  const started = Date.now();
  await page.goto(`/classes/${courseId}/work`);
  const upNext = page.getByTestId("up-next");
  await expect(upNext.getByTestId("up-next-item").first()).toContainText(name(browserName, "tomorrow"));
  const seconds = (Date.now() - started) / 1000;
  test.info().annotations.push({ type: "find what's due tomorrow", description: `${seconds.toFixed(2)} s` });
  console.log(`[U4 timing] ${browserName}: what's due tomorrow found in ${seconds.toFixed(2)} s`);
  expect(seconds).toBeLessThan(10);
  await closeTour(page);

  // Soonest due first, then work with no due date; never what isn't open yet.
  await expect(upNext.getByTestId("up-next-item").locator("a").first()).toHaveText(name(browserName, "tomorrow"));
  await expect(upNext.getByTestId("up-next-item")).toHaveCount(3);
  await expect(upNext.getByTestId("up-next-item").nth(1)).toContainText(name(browserName, "friday"));
  await expect(upNext.getByTestId("up-next-item").nth(2)).toContainText(name(browserName, "no date"));
  await expect(upNext).not.toContainText(name(browserName, "later"));
  const first = upNext.getByTestId("up-next-item").first();
  await expect(first.getByTestId("up-next-status")).toHaveText("Not started");
  await expect(first).toContainText("Due ");
  await expect(first.getByRole("link", { name: "Start" })).toBeVisible();

  // The unit: in the teacher's order, the later practice as "Opens …" (not a link).
  const unit = unitA(page, browserName);
  await expect(unit).toHaveAttribute("open", "");
  const rows = unit.locator('[data-testid="student-assignment"], [data-testid="student-resource"], [data-testid="student-upcoming"]');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText(name(browserName, "tomorrow"));
  await expect(rows.nth(0).getByTestId("practice-progress")).toHaveText("Not started");
  await expect(rows.nth(1)).toContainText(name(browserName, "notes"));
  await expect(rows.nth(2)).toHaveAttribute("data-testid", "student-upcoming");
  await expect(rows.nth(2)).toContainText(name(browserName, "later"));
  await expect(rows.nth(2)).toContainText(/Opens [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+/);
  await expect(rows.nth(2).getByRole("link")).toHaveCount(0);
  await expect(rows.nth(3)).toContainText(name(browserName, "no date"));

  // The whole row is the link: a tap away from the title still opens it.
  // (Scrolled into view first: the click is at a fixed point in the window.)
  await rows.nth(0).scrollIntoViewIfNeeded();
  const box = (await rows.nth(0).boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height - 4);
  await expect(page).toHaveURL(/\/assignments\/[0-9a-f-]{36}$/);
});

test("2. Next and Previous walk the class in order, across units; ← Unit goes back; an opened resource says so", async ({ page, browserName }) => {
  const { courseId, unitA: unitAId } = classFor(browserName);
  await page.goto(`/classes/${courseId}/work`);
  await closeTour(page);
  await unitA(page, browserName).getByRole("link", { name: name(browserName, "tomorrow") }).click();
  await expect(page).toHaveURL(/\/assignments\//);
  await expect(unitLink(page)).toHaveText(`← ${name(browserName, "Unit A")}`);
  await expect(steps(page).getByTestId("item-previous")).toHaveCount(0);
  await expect(steps(page).getByTestId("item-next")).toContainText(name(browserName, "notes"));

  // Next: the resource (it's now opened), then the practice with no date
  // (the one that opens later is skipped), then across into Unit B.
  await steps(page).getByTestId("item-next").click();
  await expect(page.getByTestId("resource-read-title").filter({ visible: true })).toHaveText(name(browserName, "notes"));
  await expect(steps(page).getByTestId("item-previous")).toContainText(name(browserName, "tomorrow"));
  await steps(page).getByTestId("item-next").click();
  await expect(page).toHaveURL(/\/assignments\//);
  await expect(steps(page).getByTestId("item-previous")).toContainText(name(browserName, "notes"));
  await expect(steps(page).getByTestId("item-next")).toContainText(name(browserName, "friday"));
  await steps(page).getByTestId("item-next").click();
  await expect(unitLink(page)).toHaveText(`← ${name(browserName, "Unit B")}`);
  await expect(steps(page).getByTestId("item-next")).toHaveCount(0);

  // ← Unit A from the resource: the class page, with Unit A open, and the resource marked Opened.
  await steps(page).getByTestId("item-previous").click();
  await expect(steps(page).getByTestId("item-next")).toContainText(name(browserName, "friday"));
  await expect(steps(page).getByTestId("item-previous")).toContainText(name(browserName, "notes"));
  await steps(page).getByTestId("item-previous").click();
  await expect(page.getByTestId("resource-read-title").filter({ visible: true })).toHaveText(name(browserName, "notes"));
  await unitLink(page).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${courseId}/work\\?unit=${unitAId}`));
  const resource = unitA(page, browserName).getByTestId("student-resource");
  await expect(resource.getByTestId("resource-opened")).toHaveText("✓ Opened");
  await expect(resource.getByRole("link", { name: "Read again →" })).toBeVisible();
});

test("3. at phone width Up next leads and nothing runs off the side", async ({ page, browserName }) => {
  const { courseId } = classFor(browserName);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/classes/${courseId}/work`);
  await closeTour(page);
  const upNext = page.getByTestId("up-next");
  await expect(upNext.getByTestId("up-next-item").first()).toBeVisible();
  const upTop = (await upNext.boundingBox())!.y;
  const unitTop = (await unitA(page, browserName).boundingBox())!.y;
  expect(upTop).toBeLessThan(unitTop);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
