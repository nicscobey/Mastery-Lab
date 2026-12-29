import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { seedAfterScore, type AfterScore } from "./after-score-seed";
import { closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";
import { serveClip } from "./video-clip";

// Tabs and their line (docs/review/tabs-meet-the-line.md), read from the pixels:
// a class's open tab runs into the white page with nothing between them, at any
// zoom; and an editor's tabs are closed off while the page is under them, and
// only then. TABS_SHOTS=folder saves pictures; TABS_ZOOMS=1 tries every zoom.

let f: AfterScore;
let editors: [name: string, url: string, steps: number][];
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedAfterScore(`t89-${browserName}`);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-tabs-line");
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [f.teacherEmail]);
    const [{ id: practice }] = await s.owner("select id from public.reviews where teacher_id = $1 and title = 'Moles practice'", [t]);
    const [{ id: handIn }] = await s.as(t, "select public.new_hand_in($1, null, null, 'Balancing worksheet') as id", [f.courseId]);
    const [{ id: video }] = await s.as(t, "select public.new_video($1, null, null, 'file', 'https://media.example.org/clips/forces.webm', null, 'Forces', null, 14, null, null) as id", [f.courseId]);
    const c = `/classes/${f.courseId}`;
    editors = [
      ["assessment", `${c}/tests/${f.quizId}?tab=settings`, 3],
      ["practice", `${c}/practice/${practice}?tab=settings`, 3],
      ["video", `${c}/videos/${video}?tab=settings`, 4],
      ["hand-in", `${c}/hand-ins/${handIn}?tab=settings`, 4],
    ];
  } finally {
    await s.close();
  }
});

/** The window at a browser zoom: fewer, larger CSS pixels. */
async function open(browser: Browser, email: string, width: number, height: number, zoom: number) {
  const ctx = await browser.newContext({ viewport: { width: Math.round(width / zoom), height: Math.round(height / zoom) }, deviceScaleFactor: zoom });
  await serveClip(ctx);
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
  return page;
}

async function shot(page: Page, name: string) {
  const dir = process.env.TABS_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${name}.png`) });
}

/** The colors down one line of the screen, each once, as "r,g,b". From a picture of the whole window: a narrow one is blurred at zooms like 90%. */
async function colorsDown(page: Page, x: number, from: number, to: number): Promise<string[]> {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ([data, x, from, to]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const by = img.width / window.innerWidth;
      const top = Math.round(from * by);
      const d = ctx.getImageData(Math.round(x * by), top, 1, Math.round(to * by) - top).data;
      const out: string[] = [];
      for (let i = 0; i < d.length; i += 4) {
        const c = `${d[i]},${d[i + 1]},${d[i + 2]}`;
        if (out.at(-1) !== c) out.push(c);
      }
      return out;
    },
    [png, x, from, to] as const,
  );
}
const box = async (l: Locator) => (await l.boundingBox())!;
const WHITE = "255,255,255";
const BAR = "226,228,231";

/** The open tab is white down into the page, and no gray of the bar shows under a closed one. */
async function meetsTheLine(page: Page, what: string) {
  const strip = page.getByTestId("class-strip").filter({ visible: true });
  const current = strip.locator('.page-tab[aria-current="page"]');
  await expect(current).toBeVisible();
  const [bar, tab] = [await box(strip), await box(current)];
  expect(await colorsDown(page, tab.x + 7, tab.y + 10, bar.y + bar.height + 3), `${what}: the open tab, down into the page`).toEqual([WHITE]);
  const other = strip.locator(".page-tab:not([aria-current])").first();
  if (await other.count()) {
    const b = await box(other);
    const down = await colorsDown(page, b.x + 7, b.y + 10, bar.y + bar.height + 3);
    expect(down, `${what}: a closed tab, down into the page`).not.toContain(BAR);
    expect(down.at(-1)).toBe(WHITE);
  }
}

for (const zoom of process.env.TABS_ZOOMS ? [1, 0.9, 1.1, 1.25, 1.5, 1.75, 2] : [1, 0.9, 1.25])
  test(`a class's open tab runs into the page, at ${Math.round(zoom * 100)}%`, async ({ browser }) => {
    test.setTimeout(120_000);
    const everyone: [string, string, string][] = [
      ["teacher", f.teacherEmail, `/classes/${f.courseId}`],
      ["student", f.student.email, `/classes/${f.courseId}`],
      ["family", f.parent.email, `/family/${f.student.id}/classes/${f.courseId}`],
    ];
    for (const [who, email, url] of everyone) {
      const page = await open(browser, email, 2100, 1300, zoom);
      await page.goto(url);
      await expect(page.getByTestId("class-strip").filter({ visible: true })).toBeVisible();
      await shot(page, `class-${who}-${Math.round(zoom * 100)}`);
      await meetsTheLine(page, who);
      await page.context().close();
    }
  });

const SIZES: [string, number, number, number][] = [
  ["computer", 1280, 640, 1],
  ["computer at 200%", 1280, 800, 2],
  ["phone", 390, 844, 1],
];
for (const [size, width, height, zoom] of SIZES)
  test(`the four editors' tabs are closed off only while the page is under them: ${size}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const page = await open(browser, f.teacherEmail, width, height, zoom);
    for (const [name, url, steps] of editors) {
      await page.goto(url);
      const tabs = page.locator('.editor-top > [role="tablist"]');
      const current = tabs.locator('[aria-selected="true"]');
      await expect(tabs.getByRole("tab")).toHaveCount(steps);
      await expect(page.getByTestId("builder-controls")).toBeEnabled();
      await closeTour(page);
      const pic = `${name}-${size.replace(/\W+/g, "-")}`;
      const look = () => current.evaluate((e) => { const c = getComputedStyle(e); return [c.borderBottomColor, c.borderRadius]; });

      await expect(tabs).not.toHaveAttribute("data-over-page");
      const [before, tall, long] = [await look(), (await box(tabs)).height, await page.evaluate(() => document.documentElement.scrollHeight)];
      await shot(page, `${pic}-top`);

      await page.evaluate(() => window.scrollTo(0, Math.min(430, document.documentElement.scrollHeight)));
      await expect(tabs, `${name}: scrolled`).toHaveAttribute("data-over-page");
      expect(await look()).toEqual(["rgb(154, 164, 175)", "8px"]);
      // The way back and the Unit box are all the way off, and the name is whole.
      const [way, title] = [page.locator(".editor-back"), page.locator(".editor-top").getByRole("textbox").first()];
      if (size === "computer") {
        const row = await way.evaluate((e) => Math.max(e.getBoundingClientRect().bottom, ...[...e.querySelectorAll("*")].map((c) => c.getBoundingClientRect().bottom)));
        expect(row, `${name}: the way back, scrolled off`).toBeLessThanOrEqual(0);
        expect((await box(title)).y, `${name}: the name, whole`).toBeGreaterThanOrEqual(0);
      }
      // Nothing moves when the look changes.
      expect((await box(tabs)).height).toBe(tall);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(long);
      // Under the open tab: its edge, white, the bar's line; the page starts only after that.
      const tab = await box(current);
      const bar = await box(tabs);
      const down = await colorsDown(page, tab.x + 20, tab.y + tab.height - 4, bar.y + bar.height + 7);
      expect(down[0], `${name}: inside the open tab`).toBe(WHITE);
      expect(down.at(-1), `${name}: white under the tabs`).toBe(WHITE);
      expect(down.length, `${name}: the open tab's edge, ${down.join(" ")}`).toBeGreaterThanOrEqual(3);
      await shot(page, `${pic}-scrolled`);

      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(tabs, `${name}: back at the top`).not.toHaveAttribute("data-over-page");
      expect(await look()).toEqual(before);
    }
    await page.context().close();
  });
