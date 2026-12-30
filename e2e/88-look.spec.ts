import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { seedChoicesClass } from "./choices-seed";
import { seedFamily } from "./family-seed";
import { seedGraderClass } from "./grader-seed";
import { acceptConfirm, cancelConfirm, closeTour, settled, unit, unitMenu } from "./helpers";
import { check } from "./look";
import { authFile, screenshotDir, seed } from "./seed-data";
import { seedWeeksClass } from "./weeks-seed";

// The look (docs/ux-principles.md §11), measured on real pages at four sizes:
// words stand out from what's behind them (4.5 to 1; 3 to 1 for large ones),
// nothing is smaller than 13 px, and nothing runs off the side of the screen.
// The measuring itself is in look.ts, for other files to use on their pages.
const { alg, chem, earth } = seed;
const c = `/classes/${chem.id}`;
const teacherPages: [string, string][] = [
  ["home", "/"],
  ["classes", "/classes"],
  ["dashboard", c],
  ["overview", `${c}/overview`],
  ["units", `${c}/units`],
  ["grades", `/classes/${earth.id}/grades`],
  ["students", `${c}/students`],
  ["student", `/classes/${earth.id}/students/${earth.students.mo.id}`],
  ["periods", `${c}/periods`],
  ["settings", `${c}/settings`],
  ["syllabus", `${c}/syllabus`],
  ["skill", `${c}/skills/${chem.skills.moleConv}`],
  ["new-skill", `${c}/skills/new`],
  ["practice", `${c}/practice/${chem.practice.molesPractice}`],
  ["practice-settings", `${c}/practice/${chem.practice.molesPractice}?tab=settings`],
  ["practice-periods", `${c}/practice/${chem.practice.molesPractice}?tab=periods`],
  ["lab", `${c}/labs/${chem.labs.gasLab}`],
  ["import", `${c}/skills/import`],
  ["calendar", "/profile/school-calendar"],
  ["library", "/library"],
  ["library-search", "/library?q=balancing"],
  ["library-lab", "/library/gas-laws"],
  ["profile", "/profile"],
  ["needs-attention", "/needs-attention"],
  ["needs-grading", "/needs-grading"],
  ["coming-up", "/coming-up"],
  ["still-open", "/still-open"],
  ["class-news", "/class-news"],
  ["new-class-news", "/class-news/new"],
  ["news-settings", "/profile/news"],
];
const studentPages: [string, string][] = [
  ["student-home", "/"],
  ["student-my-work", "/my-work"],
  ["student-class-news", "/class-news"],
  ["student-news-settings", "/profile/news"],
  ["student-class", c],
  ["student-work", `${c}/work`],
  ["student-week", `/classes/${alg.id}/work`],
  ["student-skills", `/classes/${alg.id}/skills`],
  ["student-grades", `${c}/grades`],
  ["student-practice", `/assignments/${chem.assignments.molesP2}`],
  ["student-lab-not-assigned", "/labs/titration"],
];

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });
  for (const [name, url] of teacherPages)
    test(`${name}: easy to see at every size`, async ({ page }) => {
      await check(page, name, url);
    });

  // Sizes and grays on paper stay as they were before the look, so they aren't measured here.
  test("printing a page: black words on white, no menu", async ({ page }) => {
    await page.goto(`/classes/${earth.id}/grades`);
    await settled(page);
    await page.emulateMedia({ media: "print" });
    const top = page.getByTestId("page-top");
    await expect(top).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(top).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(top).toHaveCSS("border-image-source", "none");
    await expect(page.locator(".app-nav").first()).toBeHidden();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))).then(() => null));
    if (process.env.LOOK_SHOTS) await page.screenshot({ path: path.join(screenshotDir, "look", "grades-printed.png"), fullPage: true });
    // Paper has no background colors, so white words would vanish; nothing covers a row.
    const lost = await page.getByRole("main").evaluate((main) =>
      [...main.querySelectorAll("a, button, th, td, h1, h2, p, span")]
        .filter((e) => e.textContent!.trim() && e.checkVisibility() && getComputedStyle(e).color === "rgb(255, 255, 255)" && !e.closest(".sr-only"))
        .map((e) => e.textContent!.trim().slice(0, 40)),
    );
    expect(lost).toEqual([]);
    await expect(page.locator(".grades-table tfoot th").first()).toHaveCSS("position", "static");
  });

  test("Cancel in the site's own pop-up changes nothing; so does Escape", async ({ page }) => {
    await page.goto(`${c}/units`);
    const empty = unit(page, "Unit 9: Empty");
    await page.locator("summary", { hasText: "+ New" }).click();
    await page.getByRole("menuitem", { name: "Unit", exact: true }).click();
    await page.getByLabel("New unit").fill("Unit 9: Empty");
    await page.getByRole("button", { name: "Add unit" }).click();
    await unitMenu(page, "Unit 9: Empty", "Delete unit");
    await expect(page.getByTestId("confirm-cancel")).toBeFocused();
    await cancelConfirm(page, /^Delete Unit 9: Empty\?/);
    await expect(empty).toBeVisible();
    await unitMenu(page, "Unit 9: Empty", "Delete unit");
    await expect(page.getByTestId("confirm")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("confirm")).toHaveCount(0);
    // A unit with things in it asks where they go; leaving that changes nothing either.
    const gases = unit(page, "Unit 3: Gases");
    const asks = page.getByTestId("delete-unit");
    await unitMenu(page, "Unit 3: Gases", "Delete unit");
    await expect(asks).toBeVisible();
    await asks.getByRole("button", { name: "Cancel" }).click();
    await expect(asks).toHaveCount(0);
    await unitMenu(page, "Unit 3: Gases", "Delete unit");
    await expect(asks).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(asks).toHaveCount(0);
    await page.reload();
    await expect(gases).toBeVisible();
    await expect(empty).toBeVisible();
    await unitMenu(page, "Unit 9: Empty", "Delete unit");
    await acceptConfirm(page);
    await expect(empty).toHaveCount(0);
  });
});

const navy = "rgb(0, 50, 96)";
const white = "rgb(255, 255, 255)";
const gray = "rgb(238, 240, 242)";
const fill = (e: Element) => getComputedStyle(e).backgroundColor;

test.describe("levels and rows", () => {
  test.use({ storageState: authFile("teacher") });

  test("an open unit has a navy bar, a closed one is white, and weeks run edge to edge", async ({ page }) => {
    await page.goto(`${c}/units`);
    await settled(page);
    const moles = unit(page, "Unit 2: Moles");
    const toggle = moles.getByRole("button", { name: "Unit 2: Moles", exact: true });
    const bar = toggle.locator("xpath=../..");
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(bar).toHaveCSS("background-color", navy);
    await expect(moles.getByRole("heading", { name: "Unit 2: Moles" })).toHaveCSS("color", white);
    await expect(moles).toHaveCSS("border-top-color", navy);
    const row = moles.getByTestId("unit-row").first();
    const [box, whole] = [(await row.boundingBox())!, (await moles.boundingBox())!];
    expect(Math.abs(box.width - (whole.width - 2))).toBeLessThan(1.5);
    // The bar's menu opens white, with dark words.
    await moles.getByLabel("Options for Unit 2: Moles", { exact: true }).click();
    await expect(moles.getByRole("menu").filter({ visible: true })).toHaveCSS("background-color", white);
    await expect(moles.getByRole("menuitem", { name: "Rename", exact: true })).toHaveCSS("color", "rgb(26, 31, 38)");
    await moles.getByLabel("Options for Unit 2: Moles", { exact: true }).click();
    // On paper: black on white.
    await page.emulateMedia({ media: "print" });
    await expect(moles.getByRole("heading", { name: "Unit 2: Moles" })).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(bar).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.emulateMedia({ media: "screen" });
    await toggle.click();
    await expect(bar).toHaveCSS("background-color", white);
    await expect(moles.getByRole("heading", { name: "Unit 2: Moles" })).toHaveCSS("color", navy);
  });

  test("the gradebook: navy period rows, and white and gray rows that start again after each", async ({ page }) => {
    await page.goto(`/classes/${earth.id}/grades?unit=all`);
    await settled(page);
    const bodies = await page.locator(".grades-table tbody").evaluateAll((all) =>
      all.map((b) => [...b.querySelectorAll("tr")].map((r) => ({ key: r.classList.contains("grades-bar"), fills: [...new Set([...r.children].filter((x) => !(x as HTMLElement).dataset.status).map((x) => getComputedStyle(x).backgroundColor))] }))),
    );
    expect(bodies.length).toBeGreaterThan(0);
    for (const rows of bodies) {
      // One solid color across each row (but for Late, Missing and Excused cells, which have their own), so scores can't show through the names that stay in view.
      for (const r of rows.filter((x) => x.key)) expect(r.fills).toEqual([navy]);
      rows.filter((x) => !x.key).forEach((r, i) => expect(r.fills).toEqual([i % 2 ? gray : white]));
    }
    expect(bodies.flat().some((r) => r.key)).toBe(true);
    expect(bodies.some((rows) => rows.filter((x) => !x.key).length > 1)).toBe(true);
  });

  test("a table with no key rows: navy headings, white and gray rows, also after a search", async ({ page }) => {
    await page.goto(`${c}/students`);
    await settled(page);
    const heading = page.getByRole("columnheader", { name: "Student", exact: true });
    await expect(heading).toHaveCSS("background-color", navy);
    await expect(heading).toHaveCSS("color", white);
    const rows = page.locator(".site-table tbody tr");
    const right = async () => (await rows.evaluateAll((all) => all.map((r) => getComputedStyle(r).backgroundColor))).every((x, i) => x === (i % 2 ? gray : white));
    expect(await rows.count()).toBeGreaterThan(1);
    expect(await right()).toBe(true);
    await page.getByLabel("Search students").fill("e");
    expect(await right()).toBe(true);
  });

  test("a table with unit names in it: those rows are navy, and the headings stay white", async ({ page }) => {
    await page.goto(`${c}/students/${seed.students.lena.id}?unit=all`);
    await settled(page);
    const key = page.locator(".site-table .key-row").first();
    await expect(key).toHaveCSS("background-color", navy);
    expect(await page.locator(".site-table:has(.key-row) thead th").first().evaluate(fill)).toBe(white);
  });
});

test.describe("student's unit", () => {
  test.use({ storageState: authFile("student") });
  test("open is navy with white words; closed is white", async ({ page }) => {
    await page.goto(`${c}/work`);
    await closeTour(page);
    await settled(page);
    const open = page.locator('[data-testid="student-unit"][open] > summary').first();
    await expect(open).toHaveCSS("background-color", navy);
    await expect(open.locator(".unit-name")).toHaveCSS("color", white);
    await page.mouse.move(0, 0);
    await open.press("Enter");
    const closed = page.locator('[data-testid="student-unit"]:not([open]) > summary').first();
    await expect(closed).toHaveCSS("background-color", white);
    await expect(closed.locator(".unit-name")).toHaveCSS("color", navy);
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student") });
  test("student pages: easy to see at every size", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    await closeTour(page);
    for (const [name, url] of studentPages) await check(page, name, url);
  });
});

test("signing in: easy to see at every size", async ({ page }) => {
  await check(page, "login", "/login");
  await check(page, "signup", "/signup");
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("menus, a pop-up, practice and an assessment, while they're open: easy to see at every size", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  const k = await seedChoicesClass(`k88-${browserName}`);
  const cls = `/classes/${k.courseId}`;
  await signIn(page, k.teacherEmail);
  await page.goto("/");
  await closeTour(page);
  await check(page, "question", `${cls}/skills/${k.otherSkillId}/questions/new`);
  await check(page, "assessment", `${cls}/tests/${k.quizId}`);
  await check(page, "assessment-settings", `${cls}/tests/${k.quizId}?tab=settings`);
  await check(page, "assessment-results", `${cls}/tests/${k.quizId}?tab=results`);
  await check(page, "class-grades", `${cls}/grades?unit=all`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${cls}/grades?unit=all`);
  await settled(page);
  await page.getByRole("button", { name: /^Options for / }).first().click();
  await expect(page.getByTestId("column-menu")).toBeVisible();
  await check(page, "grades-menu");
  await page.goto(`${cls}/units`);
  await settled(page);
  await page.locator("summary", { hasText: "+ New" }).click();
  await check(page, "new-menu");
  // The two lists beside the slim menu; only computers have them.
  for (const [name, tour, list] of [["class-list", "nav-my-classes", "class-list"], ["person-menu", "nav-profile", "person-menu"]]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${cls}/units`);
    await settled(page);
    await page.locator(`aside [data-tour="${tour}"]`).click();
    await expect(page.getByTestId(list).filter({ visible: true })).toBeInViewport({ ratio: 1 });
    await check(page, name);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${cls}/units`);
  await settled(page);
  await page.locator('[data-tour="menu-button"]').click();
  await expect(page.locator('[data-tour="nav-profile"]').filter({ visible: true })).toBeVisible();
  await check(page, "phone-menu");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });

  // Student view: its bar stays below the page, the slim menu and the menu's lists.
  await page.goto(`${cls}/units`);
  await settled(page);
  await page.getByTestId("see-as-student").click();
  const bar = page.getByTestId("student-view-bar");
  await expect(bar).toBeVisible({ timeout: 30_000 });
  await closeTour(page);
  await check(page, "student-view");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('aside [data-tour="nav-profile"]').click();
  const person = page.getByTestId("person-menu").filter({ visible: true });
  await expect(person).toBeInViewport({ ratio: 1 });
  const [list, strip] = [(await person.boundingBox())!, (await bar.boundingBox())!];
  expect(list.y + list.height).toBeLessThanOrEqual(strip.y);
  await check(page, "student-view-menu");
  await page.setViewportSize({ width: 1440, height: 900 });
  await bar.getByRole("button", { name: "Leave student view" }).click();
  await expect(bar).toBeHidden({ timeout: 30_000 });

  await signIn(page, k.studentEmail);
  await page.goto(`/assignments/${k.assignmentId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  await expect(run.or(page.getByTestId("prompt")).first()).toBeVisible();
  if (await run.isVisible()) {
    await check(page, "practice-start");
    await run.click();
  }
  await expect(page.getByTestId("prompt")).toBeVisible();
  await check(page, "practice-question");
  await page.locator("label", { hasText: "Iron" }).getByRole("checkbox").check({ force: true });
  await page.locator("label", { hasText: "Neon" }).getByRole("checkbox").check({ force: true });
  await page.getByTestId("check-answer").click();
  await expect(page.getByTestId("answer-result")).toBeVisible();
  await check(page, "practice-wrong");

  const main = page.getByRole("main");
  await page.goto(`/tests/${k.periodQuizId}`);
  await expect(main.getByTestId("start-test")).toBeEnabled();
  await check(page, "sitting-start");
  await main.getByTestId("start-test").click();
  await expect(main.getByTestId("test-question").first()).toBeVisible();
  await check(page, "sitting");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(main.getByTestId("submit-confirm")).toBeVisible();
  await check(page, "sitting-submit");
});

test("a parent's pages and a class with hand-ins: easy to see at every size", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  const f = await seedFamily(`k88f-${browserName}`, true);
  await signIn(page, f.parent.email);
  await closeTour(page);
  await check(page, "family", "/family");
  await check(page, "family-coming", `/family/${f.student.id}/coming-up`);
  await check(page, "family-skills", `/family/${f.student.id}/skills`);
  // Pictures are of a big class (62 students); the everyday run needs only two.
  const g = await seedGraderClass({ students: process.env.LOOK_SHOTS ? 62 : 2, pages: 1, label: `k88g-${browserName}` });
  await signIn(page, g.teacherEmail);
  await page.goto("/");
  await closeTour(page);
  await check(page, "big-grades", `/classes/${g.courseId}/grades?unit=all`);
  await check(page, "big-students", `/classes/${g.courseId}/students`);
  await check(page, "hand-in", `/classes/${g.courseId}/hand-ins/${g.handInId}`);
  await check(page, "hand-in-results", `/classes/${g.courseId}/hand-ins/${g.handInId}?tab=results`);
});

test("units laid out in weeks, for a teacher and a student: gray headings edge to edge, no box around a week", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  const w = await seedWeeksClass(`k88w-${browserName}`);
  /** Each row's fill, side borders and top corners. */
  const rows = (list: Element) =>
    [...list.children]
      .filter((e) => (e as HTMLElement).offsetHeight > 0)
      .map((e) => {
        const css = getComputedStyle(e);
        return { heading: e.classList.contains("unit-heading"), fill: css.backgroundColor, sides: `${css.borderLeftWidth} ${css.borderRightWidth}`, corner: css.borderTopLeftRadius, line: css.borderBottomColor, gap: css.marginTop };
      });
  const right = (all: ReturnType<typeof rows>) => {
    expect(all.filter((r) => r.heading)).toHaveLength(3);
    for (const r of all) {
      expect(r).toMatchObject({ sides: "0px 0px", corner: "0px", gap: "0px", fill: r.heading ? "rgb(226, 228, 231)" : white });
      if (r.heading) expect(r.line).toBe("rgb(0, 144, 65)");
    }
  };
  await signIn(page, w.teacherEmail);
  await page.goto("/");
  await closeTour(page);
  await check(page, "weeks-teacher", `/classes/${w.courseId}/units`);
  right(await unit(page, "Unit 2: Moles").locator(".unit-list").evaluate(rows));
  // A week's whole name shows, on a phone too.
  for (const width of [1440, 1024, 768, 640, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const cut = await page.getByTestId("heading-title").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => (e as HTMLInputElement).value));
    expect(cut, `cut off at ${width}`).toEqual([]);
  }
  // Every unit open, with the long name, and rows being selected.
  await page.setViewportSize({ width: 1440, height: 900 });
  const closed = page.locator('main button[aria-expanded="false"]:has(.unit-name)');
  for (let left = await closed.count(); left > 0; left--) {
    await closed.first().click();
    await expect(closed).toHaveCount(left - 1);
  }
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByLabel("Select What is a mole?").click();
  await expect(page.getByTestId("unit-row").filter({ hasText: "What is a mole?" })).toHaveCSS("background-color", gray);
  const mover = (await page.getByLabel("Move selected items to").boundingBox())!;
  await check(page, "weeks-open");
  expect(mover.width).toBeLessThan(300);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/classes/${w.courseId}/units`);
  await settled(page);
  await page.getByRole("button", { name: "Week by week" }).click();
  await check(page, "weeks-by-week");

  await signIn(page, w.studentEmail);
  await page.goto(`/classes/${w.courseId}/work`);
  await closeTour(page);
  await check(page, "weeks-student", `/classes/${w.courseId}/work`);
  right(await page.locator('[data-testid="student-unit"][open] .unit-list').first().evaluate(rows));
});

test("the top is white; every tab has an outline, and the open one joins the page", async ({ page, browserName }) => {
  const k = await seedChoicesClass(`k88t-${browserName}`);
  await signIn(page, k.teacherEmail);
  await page.goto("/");
  await closeTour(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/classes/${k.courseId}/units`);
  await settled(page);
  await expect(page.getByTestId("page-top")).toHaveCSS("background-color", white);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("color", navy);
  const tab = page.locator(".page-tabs .page-tab");
  await expect(tab).toHaveCount(8);
  const looks = await tab.evaluateAll((all) =>
    all.map((e) => {
      const s = getComputedStyle(e);
      return { open: e.getAttribute("aria-current") === "page", fill: s.backgroundColor, side: s.borderLeftColor, top: s.borderTopColor, bottom: s.borderBottomColor, tall: e.getBoundingClientRect().height >= 38 };
    }),
  );
  const line = "rgb(154, 164, 175)";
  for (const t of looks)
    expect(t).toEqual(
      t.open
        ? { open: true, fill: white, side: line, top: "rgb(0, 144, 65)", bottom: white, tall: true }
        : { open: false, fill: gray, side: line, top: line, bottom: line, tall: true },
    );
  expect(looks.filter((t) => t.open)).toHaveLength(1);
  // The row of tabs cuts off what's outside it, so the keyboard's gold ring goes inside the tab.
  await tab.nth(1).focus();
  await page.keyboard.press("Tab");
  await expect(tab.nth(2)).toBeFocused();
  await expect(tab.nth(2)).toHaveCSS("outline", /rgb\(242, 161, 0\)/);
  await expect(tab.nth(2)).toHaveCSS("outline-offset", "-3px");

  // An editor's steps say how far each one is: a circle, and words for a screen reader.
  await page.goto(`/classes/${k.courseId}/tests/${k.quizId}?tab=questions`);
  await expect(page.getByTestId("tab-settings")).toBeEnabled();
  const settings = page.getByTestId("tab-settings");
  await expect(settings).toHaveAccessibleName(/^Settings \(done\)/);
  await expect(settings.getByTestId("step-circle")).toHaveCSS("background-color", white);
  await expect(page.getByTestId("tab-questions").getByTestId("step-circle")).toHaveCSS("background-color", navy);
  // On a phone, three steps go one per row, and no name is cut off at any size.
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const names = await page.locator(".step-name").evaluateAll((all) => all.map((e) => ({ y: Math.round(e.getBoundingClientRect().y), cut: e.scrollWidth > e.clientWidth })));
    expect(names.filter((n) => n.cut), `cut off at ${width}`).toEqual([]);
    expect(new Set(names.map((n) => n.y)).size).toBe(width === 390 ? 3 : 1);
  }

  // The Canvas import shows the same steps, but they don't open anything.
  await check(page, "canvas-import", `/classes/${k.courseId}/import`);
  const steps = page.getByRole("list", { name: "Steps" }).getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.first()).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("tab")).toHaveCount(0);
});

test("editing an assessment: the tabs stay in view while the page scrolls, and a tab opens at its start", async ({ page, browserName }) => {
  const k = await seedChoicesClass(`k88s-${browserName}`);
  await signIn(page, k.teacherEmail);
  await page.goto("/");
  await closeTour(page);
  for (const [size, width, height] of [["computer", 1280, 720], ["phone", 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`/classes/${k.courseId}/tests/${k.quizId}?tab=settings`);
    await expect(page.getByTestId("tab-settings")).toBeEnabled();
    await settled(page);
    // Little by little, as a hand scrolls: every tab is whole and uncovered at each step.
    for (const y of [0, 20, 45, 70, 110, 200, 600]) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      const hidden = await page.getByRole("tab").evaluateAll((tabs) =>
        tabs
          .filter((t) => {
            const r = t.getBoundingClientRect();
            return [r.top + 4, r.bottom - 4].some((at) => !t.contains(document.elementFromPoint(r.left + 20, at)));
          })
          .map((t) => t.textContent),
      );
      expect(hidden, `${size}, ${y}px down`).toEqual([]);
    }
    // The More menu opens over the tabs, not under them.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId("more-menu").locator("summary").click();
    await expect(page.getByTestId("more-menu").getByRole("button").first()).toBeVisible();
    const covered = await page
      .getByTestId("more-menu")
      .getByRole("button")
      .evaluateAll((items) =>
        items
          .filter((b) => {
            const r = b.getBoundingClientRect();
            return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          })
          .map((b) => b.textContent),
      );
    expect(covered, `${size}, More menu`).toEqual([]);
    await page.getByTestId("more-menu").evaluate((menu) => menu.removeAttribute("open"));
    await page.getByTestId("tab-questions").click();
    await expect(page.getByTestId("panel-questions")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(20);
  }
});

test("sizes: slim with a mouse, easy to tap on a touch screen", async ({ page, browser }) => {
  const k = await seedChoicesClass(`k88s-${test.info().project.name}`);
  await signIn(page, k.teacherEmail);
  await page.goto("/");
  await closeTour(page);
  const state = await page.context().storageState();
  const tall = (p: Page, css: string) => p.locator(css).filter({ visible: true }).first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
  const units = `/classes/${k.courseId}/units`;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(units);
  await settled(page);
  expect(await tall(page, ".page-tab")).toBe(38);
  expect(await tall(page, "main .btn-main")).toBe(34);
  await page.goto(`/classes/${k.courseId}/materials`);
  await settled(page);
  expect(await tall(page, ".chip")).toBe(30);
  // + New opens in full, not under the menu at the left, also when the filters fill the first line.
  await page.locator("main summary, main button").filter({ hasText: "+ New", visible: true }).first().click();
  const item = page.getByText("A timed quiz or test").filter({ visible: true });
  await expect(item).toBeVisible();
  const menu = await page.locator("nav").first().evaluate((e) => e.getBoundingClientRect().right);
  expect((await item.boundingBox())!.x).toBeGreaterThan(menu);
  // A tablet as wide as a computer, but touched: everything keeps its full height.
  const tablet = await browser.newContext({ storageState: state, viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });
  const touch = await tablet.newPage();
  await touch.goto(units);
  await settled(touch);
  for (const css of [".page-tab", "main .btn-main"]) expect(await tall(touch, css), css).toBeGreaterThanOrEqual(44);
  await tablet.close();
});
