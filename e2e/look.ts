import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { settled } from "./helpers";
import { screenshotDir } from "./seed-data";

// Measures a page's look at four sizes (88-look.spec.ts says what for).
// LOOK_SHOTS=1 also saves a picture of each page.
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
export async function check(page: Page, name: string, url?: string) {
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
  if (cdp) {
    await cdp.detach();
    // The page goes back to its window's size. Wait until it's there and has stopped moving:
    // a click before that lands on the wrong thing.
    const [last] = Object.values(SIZES).at(-1)!;
    await expect.poll(() => page.evaluate(() => innerWidth)).not.toBe(last);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const places = () => JSON.stringify([...document.querySelectorAll("label, button, a")].map((el) => Math.round(el.getBoundingClientRect().top)));
          const before = places();
          await new Promise((r) => setTimeout(r, 200));
          return before === places();
        }),
      )
      .toBe(true);
  }
}
