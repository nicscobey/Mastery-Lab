import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { seedChoicesClass } from "./choices-seed";
import { seedFamily } from "./family-seed";
import { seedGraderClass } from "./grader-seed";
import { cancelConfirm, closeTour, settled, unit, unitMenu } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// The look (docs/ux-principles.md §11), measured on real pages at four sizes:
// words stand out from what's behind them (4.5 to 1; 3 to 1 for large ones),
// nothing is smaller than 13 px, and nothing runs off the side of the screen.
// LOOK_SHOTS=1 also saves a picture of each page.
const { alg, chem, earth } = seed;
const SIZES = { computer: [1440, 900], tablet: [1024, 768], phone: [390, 844], sideways: [844, 390] } as const;

/** What's hard to see on the page, in words. Runs in the page. */
const problems = (page: Page) =>
  page.evaluate(() => {
    type C = [number, number, number, number];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const known = new Map<string, C>();
    const rgba = (css: string): C => {
      const had = known.get(css);
      if (had) return had;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      const c: C = [r, g, b, a / 255];
      known.set(css, c);
      return c;
    };
    const over = (top: C, under: C): C => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as C;
    const light = (c: C) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: C, b: C) => {
      const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    const behind = (el: Element): C | null => {
      const layers: C[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.backgroundImage !== "none" && e.tagName !== "SELECT") return null;
        const bg = rgba(s.backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] === 1) break;
      }
      return layers.reduceRight<C>((under, top) => over(top, under), [255, 255, 255, 1]);
    };
    const found = new Set<string>();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const words = n.textContent!.trim();
      const el = n.parentElement!;
      if (!words || el.closest("script, style, option, svg, .rich-text, sup, sub, .sr-only, [disabled], [aria-disabled=true]")) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const s = getComputedStyle(el);
      const size = parseFloat(s.fontSize);
      const name = `"${words.slice(0, 40)}"`;
      if (size < 12.9) found.add(`${name} is ${size}px`);
      const bg = behind(el);
      if (bg) {
        const need = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
        const has = ratio(over(rgba(s.color), bg), bg);
        if (has < need - 0.02) found.add(`${name} is ${has.toFixed(2)} to 1`);
      }
      // Off the side, unless it's in something that scrolls or cuts long words short.
      if (box.right > innerWidth + 1) {
        let scrolls = false;
        for (let e: Element | null = el; e && !e.classList.contains("app-content"); e = e.parentElement) {
          const o = getComputedStyle(e);
          if (/auto|scroll/.test(o.overflowX) || o.textOverflow === "ellipsis") scrolls = true;
        }
        if (!scrolls) found.add(`${name} runs off the side`);
      }
    }
    const wide = document.documentElement.scrollWidth - innerWidth;
    if (wide > 1) found.add(`the page slides ${wide}px sideways`);
    return [...found];
  });

/** Checks the page at four sizes. Without an address: the page as it stands, with whatever is open. */
async function check(page: Page, name: string, url?: string) {
  const cdp = url ? null : await page.context().newCDPSession(page);
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    if (url) {
      await page.setViewportSize({ width, height });
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await settled(page);
      await page.waitForLoadState("networkidle");
    } else {
      // setViewportSize refuses while the page is full screen; this only changes the page's own size.
      await cdp!.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
    }
    // A button that has just woken up is still changing color: let it finish.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => null)),
      ).then(() => null),
    );
    if (process.env.LOOK_SHOTS) {
      mkdirSync(path.join(screenshotDir, "look"), { recursive: true });
      const file = path.join(screenshotDir, "look", `${name}-${size}.png`);
      // page.screenshot would put the page back to its last viewport size.
      if (cdp) writeFileSync(file, Buffer.from((await cdp.send("Page.captureScreenshot")).data, "base64"));
      else await page.screenshot({ path: file, fullPage: size !== "sideways" });
    }
    // The page moves things for its new size a moment after it changes (Salty beside or under the question),
    // later on a busy computer: a problem counts when it's still there after a few seconds.
    let wrong = await problems(page);
    for (let i = 0; i < 10 && wrong.length > 0; i++) {
      await page.waitForTimeout(500);
      wrong = await problems(page);
    }
    expect.soft(wrong, `${name}, ${size}`).toEqual([]);
  }
  await cdp?.detach();
}

const c = `/classes/${chem.id}`;
const teacherPages: [string, string][] = [
  ["home", "/"],
  ["classes", "/classes"],
  ["overview", c],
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
  ["profile", "/profile"],
];
const studentPages: [string, string][] = [
  ["student-home", "/"],
  ["student-class", c],
  ["student-week", `/classes/${alg.id}`],
  ["student-skills", `/classes/${alg.id}/skills`],
  ["student-grades", `${c}/grades`],
  ["student-practice", `/assignments/${chem.assignments.molesP2}`],
  ["student-labs", "/labs"],
];

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });
  for (const [name, url] of teacherPages)
    test(`${name}: easy to see at every size`, async ({ page }) => {
      await check(page, name, url);
    });

  // Sizes and grays on paper stay as they were before the look, so they aren't measured here.
  test("printing a page: black words on white, no menu and no navy bar", async ({ page }) => {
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
    const gases = unit(page, "Unit 3: Gases");
    await unitMenu(page, "Unit 3: Gases", "Delete unit");
    await expect(page.getByTestId("confirm-cancel")).toBeFocused();
    await cancelConfirm(page, /^Delete Unit 3: Gases\?/);
    await expect(gases).toBeVisible();
    await unitMenu(page, "Unit 3: Gases", "Delete unit");
    await expect(page.getByTestId("confirm")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("confirm")).toHaveCount(0);
    await page.reload();
    await expect(gases).toBeVisible();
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
  await main.getByTestId("enter-fullscreen").click();
  await expect(main.getByTestId("test-question").first()).toBeVisible();
  await check(page, "sitting");
  await main.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(main.getByTestId("submit-confirm")).toBeVisible();
  await check(page, "sitting-submit");
});

test("a parent's pages and a class with hand-ins: easy to see at every size", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  const f = await seedFamily(`k88f-${browserName}`);
  await signIn(page, f.parent.email);
  await closeTour(page);
  await check(page, "family", "/family");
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
