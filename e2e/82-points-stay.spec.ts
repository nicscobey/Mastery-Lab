import { expect, test, type Dialog, type Page, type Route } from "@playwright/test";
import { closeTour } from "./helpers";
import { addDraftQuestion, seedNumberClass, type NumberClass } from "./number-seed";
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
const card = (p = page) => p.getByTestId("grading-card").filter({ visible: true, hasText: "Draw the particles" });
const points = (n: number, p = page) => card(p).getByRole("button", { name: new RegExp(`^${n} of 3 points`) });
/** Really saved: the words "✓ Saved" are on the page all along, see-through until then. */
const saved = (p = page) => expect(card(p).getByTestId("saved-check")).toHaveAttribute("data-visible", "true");
const isSave = (route: Route) => route.request().method() === "POST" && !!route.request().headers()["next-action"];
async function open(p = page) {
  await p.goto(address());
  await p.getByRole("button", { name: "One student at a time" }).click();
  await expect(card(p)).toBeVisible();
}
/** Opened with `n` already saved. */
async function openAt(n: number) {
  await open();
  if ((await points(n).getAttribute("aria-pressed")) === "true") return;
  await points(n).click();
  await saved();
  await open();
  await expect(points(n)).toHaveAttribute("aria-pressed", "true");
}
const shows = (n: number) => expect(points(n)).toHaveAttribute("aria-pressed", "true");
async function away() {
  await page.getByTestId("page-top").getByRole("link").filter({ visible: true }).first().click();
  await expect(page).not.toHaveURL(/\/grade$/);
}
async function back() {
  await page.locator(`main a[href*="/grade?"], main a[href$="/grade"]`).filter({ visible: true }).first().click({ timeout: 8000 });
  await expect(card()).toBeVisible();
}
/** Far enough away that the page isn't kept, then back to it. */
async function farAwayAndBack() {
  await away();
  for (const name of ["Students", "Grades", "Materials", "Units", "Syllabus"]) {
    const was = page.url();
    await page.getByRole("navigation", { name: "Class" }).getByRole("link", { name: new RegExp(`^${name}`) }).filter({ visible: true }).click();
    await expect(page).not.toHaveURL(was);
    await expect(page.getByRole("main").filter({ visible: true }).first()).toBeVisible();
  }
  for (let i = 0; i < 6; i++) {
    const was = page.url();
    await page.goBack();
    await expect(page).not.toHaveURL(was);
  }
  await expect(page).toHaveURL(/\/grade$/);
  await page.getByRole("button", { name: "One student at a time" }).click();
  await expect(card()).toBeVisible();
}
/** Saves wait until the gate opens. `lose`: then they fail. */
async function holdSaves(lose = false) {
  const save = gate();
  const reached = gate();
  await page.route("**/*", async (route) => {
    if (!isSave(route)) return route.fallback();
    reached.open();
    await save.opened;
    return lose ? route.abort() : route.continue();
  });
  return { ...save, reached: reached.opened };
}
/** Tries to reload, and stays if it asks: whether it asked. */
async function reloadAsks() {
  let asked = false;
  const answer = (d: Dialog) => {
    asked = true;
    void d.dismiss();
  };
  page.on("dialog", answer);
  await page.evaluate(() => {
    (window as unknown as { stayed: boolean }).stayed = true;
    window.setTimeout(() => window.location.reload(), 0);
  });
  // Asked, or loaded again.
  await expect.poll(async () => asked || !(await page.evaluate(() => "stayed" in window).catch(() => true))).toBe(true);
  page.off("dialog", answer);
  return asked;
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
  const save = await holdSaves();
  await points(1).click();
  expect(await reloadAsks()).toBe(true);
  // They stayed: the points finish saving, and then nothing asks.
  save.open();
  await saved();
  expect(await reloadAsks()).toBe(false);
  await open();
  await shows(1);
});

test("3. points put back to what the page opened with, in another tab: back on the page shows them", async () => {
  await openAt(3);
  await points(1).click();
  await saved();
  const second = await page.context().newPage();
  await open(second);
  await points(3, second).click();
  await saved(second);
  await away();
  await back();
  await shows(3);
  // And with the browser's Back, which doesn't read the page by itself.
  await points(2).click();
  await saved();
  await open(second);
  await points(3, second).click();
  await saved(second);
  await second.close();
  await away();
  await page.goBack();
  await expect(card()).toBeVisible();
  await shows(3);
});

test("4. a few other pages while points save: the page opened again shows them, and once saved too", async () => {
  await openAt(3);
  const save = await holdSaves();
  await points(1).click();
  await save.reached;
  await farAwayAndBack();
  await shows(1);
  await expect(card().getByText("Saving…")).toBeVisible();
  // Nothing more can be given on it until they're in.
  await expect(points(2)).toBeDisabled();
  expect(await reloadAsks()).toBe(true);
  save.open();
  await expect(points(2)).toBeEnabled();
  await shows(1);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // Its next points save without asking whose are newer.
  await points(2).click();
  await saved();
  await open();
  await shows(2);
});

test("5. a few other pages, and the points didn't save: the page says so, and shows what's saved", async () => {
  await openAt(3);
  const save = await holdSaves(true);
  await points(1).click();
  await save.reached;
  await farAwayAndBack();
  await shows(1);
  save.open();
  await expect(card().getByText("Couldn't save. Check your connection and try again.")).toBeVisible();
  await shows(3);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  expect(await reloadAsks()).toBe(false);
});

test("6. a comment or points still in their box: reloading asks first, and not once they're saved", async () => {
  await openAt(3);
  expect(await reloadAsks()).toBe(false);
  await open();
  const comment = card().getByTestId("answer-comment");
  await card().getByRole("button", { name: "Add a comment" }).click();
  await comment.fill("Label the ions");
  expect(await reloadAsks()).toBe(true);
  await expect(comment).toHaveValue("Label the ions");
  await comment.press("Tab");
  await saved();
  expect(await reloadAsks()).toBe(false);
  await open();
  await expect(comment).toHaveValue("Label the ions");
  const box = card().getByRole("textbox", { name: /points/i }).first();
  await box.fill("2.5");
  expect(await reloadAsks()).toBe(true);
  // Back to what it was: nothing to lose.
  await box.fill("3");
  expect(await reloadAsks()).toBe(false);
});

test("7. ordinary decimals like 1.1 save, as points for an answer and as what a question is worth", async () => {
  await openAt(3);
  const box = card().getByRole("textbox", { name: /points/i }).first();
  await box.fill("1.234");
  await box.press("Tab");
  await expect(card().getByText("Use at most 2 decimals.")).toBeVisible();
  await box.fill("1.1");
  await box.press("Tab");
  await saved();
  await open();
  await expect(box).toHaveValue("1.1");

  await addDraftQuestion(c, "Which is a metal?");
  await page.goto(`/classes/${c.courseId}/tests/${c.draftQuizId}`);
  const worth = page.getByRole("main").getByRole("spinbutton").filter({ visible: true }).and(page.locator('[max="100"]')).first();
  await worth.fill("2.2");
  await worth.press("Tab");
  await expect(worth).toHaveValue("2.2");
  // Saved: it's there on the page opened again.
  await expect(async () => {
    await page.reload();
    await expect(worth).toHaveValue("2.2", { timeout: 2000 });
  }).toPass({ timeout: 15_000 });
});
