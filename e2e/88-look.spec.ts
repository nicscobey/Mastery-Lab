import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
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
        // The blue behind a page's top is drawn by its ::before.
        const bg = rgba(e.classList.contains("page-top") ? getComputedStyle(e, "::before").backgroundColor : s.backgroundColor);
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
      if (!words || el.closest("script, style, option, svg, .rich-text, .sr-only, [disabled], [aria-disabled=true]")) continue;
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
        for (let e: Element | null = el; e && !e.classList.contains("app-content"); e = e.parentElement)
          if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowX)) scrolls = true;
        if (!scrolls) found.add(`${name} runs off the side`);
      }
    }
    return [...found];
  });

async function check(page: Page, name: string, url: string) {
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.setViewportSize({ width, height });
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await settled(page);
    await page.waitForLoadState("networkidle");
    if (process.env.LOOK_SHOTS) {
      mkdirSync(path.join(screenshotDir, "look"), { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, "look", `${name}-${size}.png`), fullPage: size !== "sideways" });
    }
    expect.soft(await problems(page), `${name}, ${size}`).toEqual([]);
  }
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
