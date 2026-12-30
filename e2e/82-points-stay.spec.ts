import { expect, test, type Page, type Route } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// "Grade answers" on a slow connection (docs/review/points-stay.md): points
// clicked a moment ago are never replaced on the page by the ones before them,
// and closing or reloading the page before they're saved asks first.
test.describe.configure({ timeout: 40_000 });

let c: NumberClass;
let page: Page;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(150_000);
  c = await seedNumberClass("s82", { quiz: true, graded: true });
  // A paper to grade.
  const student = await (await browser.newContext()).newPage();
  await signIn(student, c.studentEmail);
  await student.goto(`/tests/${c.periodQuizId}`);
  const main = student.getByRole("main");
  await main.getByTestId("start-test").click();
  // One more answer, which stays to be graded: the way back to this page is on the results.
  await main.getByTestId("test-question").filter({ hasText: "Explain why molarity" }).getByRole("textbox").click();
  await student.keyboard.type("The volume grows as it warms.");
  await main.getByTestId("test-question").filter({ hasText: "Draw the particles" }).getByLabel("I did this one").check();
  await expect(main.getByTestId("save-status")).toContainText("2 of 4 answered");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await main.getByRole("button", { name: "Submit now" }).click();
  await expect(main.getByTestId("test-done")).toBeVisible();
  await student.context().close();
  page = await (await browser.newContext()).newPage();
  await signIn(page, c.teacherEmail);
  await page.goto(address());
  await closeTour(page);
});
test.afterEach(() => page.unrouteAll({ behavior: "ignoreErrors" }));

async function signIn(p: Page, email: string) {
  await p.goto("/login");
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(seed.password);
  await p.locator('form button[type="submit"]').click();
  await expect(p).not.toHaveURL(/\/login/);
}

const address = () => `/classes/${c.courseId}/tests/${c.quizId}/periods/${c.periodId}/grade`;
const card = () => page.getByTestId("grading-card").filter({ visible: true, hasText: "Draw the particles" });
const points = (n: number) => card().getByRole("button", { name: new RegExp(`^${n} of 3 points`) });
/** Really saved: the words "✓ Saved" are on the page all along, see-through until then. */
const saved = () => expect(card().getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
const isSave = (route: Route) => route.request().method() === "POST" && !!route.request().headers()["next-action"];
async function open() {
  await page.goto(address());
  await page.getByRole("button", { name: "One student at a time" }).click();
  await expect(card()).toBeVisible();
}
function gate() {
  let open = () => {};
  const opened = new Promise<void>((go) => (open = go));
  return { open, opened };
}

test("1. away and back while points are being saved: the page shows the new points, not the ones before", async () => {
  await open();
  await points(3).click();
  await saved();

  const save = gate();
  const read = gate();
  const read3 = gate();
  await page.route("**/*", async (route) => {
    if (isSave(route)) {
      await save.opened;
      return route.continue();
    }
    const url = route.request().url();
    if (url.includes(address()) && url.includes("_rsc=") && !route.request().headers()["next-router-prefetch"]) {
      // The page is read while 3 is still what's saved, and arrives after the 2.
      const response = await route.fetch();
      read3.open();
      await read.opened;
      return route.fulfill({ response });
    }
    return route.fallback();
  });
  await points(2).click();
  await page.getByTestId("page-top").getByRole("link").filter({ visible: true }).first().click();
  await expect(page).not.toHaveURL(/\/grade$/);
  await page.locator(`main a[href*="/grade?"], main a[href$="/grade"]`).filter({ visible: true }).first().click({ timeout: 8000 });
  await read3.opened;
  const done = page.waitForResponse((r) => r.request().method() === "POST" && !!r.request().headers()["next-action"]);
  save.open();
  await (await done).finished();
  await page.waitForTimeout(300);
  read.open();
  await expect(card()).toBeVisible();
  await expect(points(2)).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(500);
  await expect(points(2)).toHaveAttribute("aria-pressed", "true");
  // And it's what's saved.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await open();
  await expect(points(2)).toHaveAttribute("aria-pressed", "true");
});

test("2. reloading before the points are saved asks first", async () => {
  await open();
  await points(3).click();
  await saved();
  const save = gate();
  await page.route("**/*", async (route) => {
    if (!isSave(route)) return route.fallback();
    await save.opened;
    return route.continue();
  });
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await points(1).click();
  await page.evaluate(() => window.location.reload());
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  // They stayed: the points finish saving, and then nothing asks.
  save.open();
  await saved();
  await page.reload();
  expect(asked).toHaveLength(1);
  await page.getByRole("button", { name: "One student at a time" }).click();
  await expect(points(1)).toHaveAttribute("aria-pressed", "true");
});
