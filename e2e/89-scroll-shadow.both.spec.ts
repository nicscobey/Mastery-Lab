import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seedObserverSchool, type ObserverSchool } from "./observer-seed";
import { authFile, seed } from "./seed-data";

// Bars that stay put get a soft shadow while the page is under them, and only
// then; and a switch has a soft line between two choices that aren't picked
// (docs/review/scroll-shadow.md). The editors' tabs are 89-tabs-line.
// SHADOW_SHOTS=folder saves pictures, each also as it was before.

const earth = seed.earth;
let f: ObserverSchool;
/** One for each size: closing a quiz counts as leaving it. */
let quiz: Record<"computer" | "phone", NumberClass>;
let [resource, notes] = ["", ""];
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  f = await seedObserverSchool(`s89-${browserName}`);
  quiz = { computer: await seedNumberClass(`s89-${browserName}`, { quiz: true }), phone: await seedNumberClass(`s89p-${browserName}`, { quiz: true }) };
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { linkObserver } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open("e2e-scroll-shadow");
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [f.teacherEmail]);
    const [{ id: parent }] = await s.owner("select id from auth.users where email = $1", [f.parent.email]);
    for (const student of [f.student.id, f.leo.id]) await linkObserver(s, parent, student);
    [{ id: resource }] = await s.as(t, "select public.new_resource($1, null, null, 'Moles study guide') as id", [f.courseId]);
    await s.as(t, "select public.save_resource($1, null, $2, 'A mole is a number of particles.')", [resource, "<h2>Moles</h2><p>A mole is a number of particles: 6.02 × 10²³ of them. Use it to go between grams and particles.</p>".repeat(14)]);
    const [{ id: unit }] = await s.as(t, "select public.create_unit($1, 'Unit 1') as id", [f.courseId]);
    [{ id: notes }] = await s.as(t, "select public.new_made_notes($1, $2, null, 'Tissues') as id", [f.courseId, unit]);
    for (let i = 1; i <= 8; i++) {
      const slide = { kind: "notes", section: "", title: `Tissue ${i}`, body_html: "<p>Cells that work together.</p>".repeat(4), blank_html: "<p>Cells that work together.</p>".repeat(4), answer_html: "", on_handout: true, teaching: "" };
      await s.as(t, "select public.save_notes_slide($1, null, null, $2::jsonb)", [notes, JSON.stringify(slide)]);
    }
  } finally {
    await s.close();
  }
});

async function open(browser: Browser, email: string, width: number, height: number) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
  return page;
}

/** The page now, and as it was before this change: without the shadow and the line, which are all it adds. */
async function shot(page: Page, name: string) {
  const dir = process.env.SHADOW_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const to = (when: string) => path.join(dir, `${test.info().project.name}-${name}-${when}.png`);
  await page.screenshot({ path: to("after") });
  const old = await page.addStyleTag({ content: "[data-over-page]:not(.step-tabs)::after, .grades-scroll[data-over-page] thead th::after, .grades-bar[data-over-page] > *::after, .segment::before { display: none !important } :is(.panel, .pretend-strip)[data-over-page] { box-shadow: none !important }" });
  await page.screenshot({ path: to("before") });
  await old.evaluate((e) => (e as Element).remove());
}

const shadow = (l: Locator) => l.evaluate((e) => { const c = getComputedStyle(e, "::after"); return c.content === "none" ? "" : `${c.height} ${c.backgroundImage.includes("gradient")}`; });

/** No shadow at the top; one once the page is under the bar; nothing moves; gone again at the top. */
async function closesOff(page: Page, name: string, bar: Locator, { stays = bar, box, drawn = bar, by = 260 }: { stays?: Locator; box?: Locator; drawn?: Locator; by?: number } = {}) {
  const scroll = (to: number) => (box ? box.evaluate((e, y) => e.scrollTo(0, y), to) : page.evaluate((y) => window.scrollTo(0, y), to));
  const long = () => (box ?? page.locator("html")).evaluate((e) => [e.scrollHeight, e.scrollWidth]);
  await scroll(0);
  await expect(bar, `${name}: at the top`).not.toHaveAttribute("data-over-page");
  expect(await shadow(drawn), `${name}: at the top`).toBe("");
  const [tall, all] = [(await stays.boundingBox())!.height, await long()];
  await scroll(by);
  await expect(bar, `${name}: scrolled`).toHaveAttribute("data-over-page");
  expect(await shadow(drawn), `${name}: scrolled`).toBe("7px true");
  expect((await stays.boundingBox())!.height, `${name}: as tall as before`).toBe(tall);
  expect(await long(), `${name}: the page is as long and wide as before`).toEqual(all);
  await shot(page, name);
  await scroll(0);
  await expect(bar, `${name}: back at the top`).not.toHaveAttribute("data-over-page");
}

test("a teacher's pages: a resource, notes to print and Help", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await open(browser, f.teacherEmail, 1280, 640);
  await page.goto(`/classes/${f.courseId}/resources/${resource}`);
  await expect(page.getByTestId("resource-editor")).toBeVisible();
  const top = page.getByTestId("resource-header");
  await closesOff(page, "resource", top);
  // The way back and the Unit box are all the way off, and the name is whole.
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(top).toHaveAttribute("data-over-page");
  expect(await top.evaluate((e) => Math.max(...[...e.firstElementChild!.querySelectorAll("*")].map((c) => c.getBoundingClientRect().bottom)))).toBeLessThanOrEqual(0);
  expect((await page.getByLabel("Resource title").boundingBox())!.y).toBeGreaterThanOrEqual(0);

  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto(`/print/notes/${notes}?part=slides`);
  await expect(page.getByTestId("printed-slide").first()).toBeVisible();
  await closesOff(page, "print", page.locator("div.sticky"));

  await page.goto(`/classes/${f.courseId}`);
  await page.setViewportSize({ width: 1280, height: 260 });
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const help = page.getByTestId("help-panel").filter({ visible: true });
  await expect(help).toBeVisible();
  await help.evaluate((e) => e.scrollTo(0, 40));
  await expect(help.locator("header")).toHaveAttribute("data-over-page");
  await help.evaluate((e) => e.scrollTo(0, 0));
  await expect(help.locator("header")).not.toHaveAttribute("data-over-page");
  await page.context().close();
});

for (const [size, width, height] of [["computer", 1280, 560], ["phone", 390, 700]] as const)
  test(`Grades, whose headings stay at the top of the table's own box: ${size}`, async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: authFile("teacher"), viewport: { width, height }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(`/classes/${earth.id}/grades`);
    const table = page.locator(".grades-scroll");
    await expect(table).toBeVisible();
    await closeTour(page);
    // This class is small: a shorter box makes it scroll, as a full one does.
    await page.addStyleTag({ content: ".grades-scroll { max-height: 280px !important }" });
    await table.scrollIntoViewIfNeeded();
    const heading = table.locator("thead th").first();
    await closesOff(page, `grades-${size}`, table, { box: table, stays: heading, drawn: heading, by: 90 });
    // The rows go under the period's bar, which stays under the headings.
    const bar = table.locator("tbody > .grades-bar").first();
    await expect(bar).not.toHaveAttribute("data-over-page");
    await table.evaluate((e) => e.scrollTo(0, 90));
    await expect(bar).toHaveAttribute("data-over-page");
    expect(await shadow(bar.locator("> *").first())).toBe("7px true");
    await ctx.close();
  });

for (const [size, width, height] of [["computer", 1280, 420], ["phone", 390, 700]] as const) {
  test(`an observer's students at the top: ${size}`, async ({ browser }) => {
    const page = await open(browser, f.parent.email, width, height);
    await page.goto(`/family/${f.student.id}/classes/${f.courseId}`);
    const strip = page.getByTestId("student-strip").filter({ visible: true });
    await expect(strip).toBeVisible();
    await closesOff(page, `observer-${size}`, strip);
    await page.context().close();
  });

  test(`a quiz's bar: ${size}`, async ({ browser }) => {
    const page = await open(browser, quiz[size].studentEmail, width, height);
    await page.goto(`/tests/${quiz[size].periodQuizId}`);
    await page.getByRole("main").getByTestId("start-test").click();
    const top = page.getByTestId("test-top");
    await expect(top).toBeVisible();
    const bar = top.locator("header");
    // In full screen the quiz scrolls by itself, not the window.
    const scroll = (y: number) => page.evaluate((to) => (document.fullscreenElement ?? document.documentElement).scrollTo(0, to), y);
    await scroll(0);
    await expect(bar).not.toHaveAttribute("data-over-page");
    await scroll(200);
    await expect(bar).toHaveAttribute("data-over-page");
    expect(await shadow(bar)).toBe("7px true");
    await shot(page, `quiz-${size}`);
    await scroll(0);
    await expect(bar).not.toHaveAttribute("data-over-page");
    await page.context().close();
  });

  test(`a soft line between two choices that aren't picked, and none beside the one that is: ${size}`, async ({ browser }) => {
    const page = await open(browser, f.teacherEmail, width, 800);
    await page.goto(`/classes/${f.courseId}/notes/${notes}`);
    const show = page.getByTestId("made-notes").getByRole("group", { name: "Show" });
    const choice = (name: string) => show.getByRole("button", { name });
    await expect(choice("Answer key")).toBeVisible();
    await closeTour(page);
    const line = (name: string) => choice(name).evaluate((e) => { const c = getComputedStyle(e, "::before"); return c.content === "none" ? "" : c.backgroundColor; });
    const wide = (await show.boundingBox())!.width;
    const SOFT = "rgb(201, 207, 214)";
    for (const [picked, lines] of [["Slides", ["", "", SOFT]], ["Handout", ["", "", ""]], ["Answer key", ["", SOFT, ""]]] as const) {
      await choice(picked).click();
      await expect(choice(picked)).toHaveAttribute("aria-pressed", "true");
      expect([await line("Slides"), await line("Handout"), await line("Answer key")], `${picked} is picked`).toEqual(lines);
      expect((await show.boundingBox())!.width).toBe(wide);
      await page.mouse.move(0, 0);
      await show.scrollIntoViewIfNeeded();
      await shot(page, `switch-${picked.split(" ")[0].toLowerCase()}-${size}`);
    }
    await page.context().close();
  });
}
