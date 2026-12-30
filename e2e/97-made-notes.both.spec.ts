import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, renewalDue, slowly, unit } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNotesClass, UNIT, type NotesClass } from "./notes-seed";
import { seed } from "./seed-data";

// Notes made in STEMwise (docs/made-notes-design.md), in a class of their own
// per browser: slides with blanks, the handout and answer key they turn into,
// Present, paper, and what a student and an observer get, and when.

test.describe.configure({ mode: "serial" });

let f: NotesClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedNotesClass(`n97-${browserName}`);
});

const TITLE = "Tissues";
let notesUrl = "";
const idOf = () => notesUrl.split("/").pop()!;

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
/** Pictures to look at by hand: NOTES_SHOTS=folder. */
async function shot(page: Page, name: string) {
  const dir = process.env.NOTES_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-made-${name}.png`), fullPage: true });
}
/** Nothing runs off the side on a phone; then back to a computer. */
async function onPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  // Sheets of paper are drawn again a moment after the window changes.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, `${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
}
const made = (page: Page) => page.getByTestId("made-notes");
const words = (page: Page) => page.getByTestId("slide-words").locator(".tiptap");
const view = (page: Page, name: string) => made(page).getByRole("group", { name: "Show" }).getByRole("button", { name }).click();
/** Puts the cursor in a word, and makes it a blank. */
async function blank(page: Page, word: string) {
  // The slide may still be gliding to its place under the bar.
  let last = -1;
  await expect.poll(async () => {
    const y = (await words(page).boundingBox())!.y;
    const still = y === last;
    last = y;
    return still;
  }, { intervals: [150] }).toBe(true);
  const at = await words(page).evaluate((el, w) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const i = n.textContent!.indexOf(w);
      if (i < 0) continue;
      const range = document.createRange();
      range.setStart(n, i);
      range.setEnd(n, i + w.length);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    return null;
  }, word);
  await page.mouse.dblclick(at!.x, at!.y);
  await page.getByRole("button", { name: "Make a blank" }).click();
}
/** Slide `n`, with what's under it. */
const block = (page: Page, n = 1) => made(page).getByTestId("slide").nth(n - 1);
const saved = (page: Page, n = 1) => expect(block(page, n).locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1);
async function openNotes(page: Page) {
  await page.goto(notesUrl);
  await closeTour(page);
  await expect(block(page).getByTestId("slide-heading")).toContainText("Slide 1 of");
}
/** Starts typing on slide `n`. */
async function change(page: Page, n = 1) {
  await block(page, n).getByRole("button", { name: "Change this slide" }).click();
  await expect(block(page, n).getByTestId("slide-words").locator(".tiptap")).toBeVisible();
}
const inMenu = async (page: Page, n: number, menu: "slide-move" | "slide-add", item: string) => {
  await block(page, n).getByTestId(menu).locator("summary").click();
  await block(page, n).getByTestId(menu).getByRole("button", { name: item }).click();
};
const slideButton = (page: Page, name: string): Locator => made(page).getByTestId("slide-list").getByRole("button", { name });

test("1. a teacher starts notes here, writes slides, and makes blanks", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(`/classes/${f.courseId}/units`);
  await closeTour(page);
  const here = unit(page, UNIT);
  const toggle = here.getByRole("button", { name: UNIT, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-notes-here").click();
  const form = page.getByTestId("add-notes");
  await form.getByText("Make them here").click();
  await expect(form.getByTestId("notes-part-slides")).toHaveCount(0);
  await form.getByTestId("add-notes-save").click();
  await expect(form.getByRole("alert")).toHaveText("Give the notes a name.");
  await form.getByTestId("notes-name").fill(TITLE);
  await shot(page, "start");
  await onPhone(page, "start");
  await form.getByTestId("add-notes-save").click();
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
  notesUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("notes-visible")).toContainText("Hidden from students");

  await page.getByTestId("slide-title").fill("What is a tissue?");
  await page.getByTestId("slide-section").fill("Warm-up");
  await page.getByTestId("slide-teaching").fill("Ask Period 2 about skin.");
  await words(page).click();
  await page.keyboard.type("A tissue is a group of similar cells.");
  await blank(page, "tissue");
  await expect(words(page).locator(".fill-word")).toHaveCount(1);
  // Again takes it off; by keyboard it goes back on.
  await page.getByRole("button", { name: "Make a blank" }).click();
  await expect(words(page).locator(".fill-word")).toHaveCount(0);
  await page.keyboard.press("Control+Alt+b");
  await expect(words(page).locator(".fill-word")).toHaveCount(1);
  await saved(page);

  await inMenu(page, 1, "slide-add", "Question for the class");
  await expect(block(page, 2).getByTestId("slide-heading")).toHaveText("Slide 2 of 2");
  await expect(page.getByTestId("notes-where")).toHaveText("Slide 2 of 2");
  await page.getByTestId("slide-title").fill("Which organ is the largest?");
  await expect(page.getByTestId("slide-section")).toHaveValue("Warm-up");
  await page.getByTestId("slide-answer").locator(".tiptap").click();
  await page.keyboard.type("The skin");
  // The one at the end of the page.
  await made(page).getByRole("group", { name: "Add a slide at the end" }).getByRole("button", { name: "Activity" }).click();
  await expect(block(page, 3).getByTestId("slide-heading")).toHaveText("Slide 3 of 3");
  await expect(block(page, 3).getByTestId("slide-on-handout")).not.toBeChecked();
  await page.getByTestId("slide-title").fill("Stand up and stretch");
  await saved(page, 3);

  await openNotes(page);
  await expect(made(page).getByTestId("slide-list").getByRole("listitem")).toHaveCount(3);
  // As the class sees it, with its blanks filled in, or empty.
  const first = block(page).locator(".slide-picture");
  await expect(first.getByRole("heading")).toHaveText("What is a tissue?");
  await expect(first.locator(".present-bar")).toHaveText("Warm-up");
  await expect(first.locator(".fill-word.open")).toHaveText("tissue");
  await page.getByTestId("blanks-empty").check();
  await expect(first.locator(".fill-word:not(.open)")).toHaveCount(1);
  await page.getByTestId("blanks-empty").uncheck();
  await change(page);
  await expect(words(page).locator(".fill-word")).toHaveCount(1);
  await shot(page, "editor");
  await onPhone(page, "editor");
});

test("2. slides move and go; the handout and the answer key make themselves", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await inMenu(page, 1, "slide-add", "Notes");
  await expect(page.getByTestId("notes-where")).toHaveText("Slide 2 of 4");
  await page.getByTestId("slide-title").fill("On its way out");
  await page.getByTestId("slide-done").click();
  await inMenu(page, 2, "slide-move", "Move down one");
  await expect(page.getByTestId("notes-where")).toHaveText("Slide 3 of 4");
  await expect(block(page, 3).getByRole("heading", { name: "On its way out" })).toBeVisible();
  await block(page, 3).getByRole("button", { name: "Remove slide 3" }).click();
  await acceptConfirm(page);
  await expect(made(page).getByTestId("slide-list").getByRole("listitem")).toHaveCount(3);

  await view(page, "Handout");
  const handout = made(page).getByTestId("handout");
  await expect(handout.getByTestId("handout-row")).toHaveCount(2);
  await expect(handout.getByRole("heading", { name: "Warm-up" })).toHaveCount(1);
  await expect(handout.locator(".fill-line")).toHaveCount(1);
  await expect(handout).not.toContainText("The skin");
  await shot(page, "handout");
  await onPhone(page, "handout");
  await view(page, "Answer key");
  await expect(handout.locator(".fill-word")).toHaveText(["tissue"]);
  await expect(handout).toContainText("The skin");
  await expect(handout).not.toContainText("Stand up");
  // A row goes to its slide, ready to change.
  await handout.getByRole("button", { name: "Change this on slide 2" }).click();
  await expect(page.getByTestId("slide-title")).toHaveValue("Which organ is the largest?");
  await expect(page.getByTestId("notes-where")).toHaveText("Slide 2 of 3");
});

test("2b. through the slides by scrolling, keys, arrows and pictures; while typing, keys stay on the slide", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  const where = page.getByTestId("notes-where");
  /** The slide is right under the bar that stays put. */
  const atTop = (n: number) =>
    expect
      .poll(async () => {
        const [bar, slide] = [await page.getByTestId("notes-bar").boundingBox(), await block(page, n).boundingBox()];
        return Math.abs(slide!.y - bar!.y - bar!.height - 16);
      })
      .toBeLessThan(4);
  await expect(where).toHaveText("Slide 1 of 3");
  for (const [key, n] of [["ArrowDown", 2], ["ArrowLeft", 1], ["ArrowRight", 2], ["Home", 1], ["PageDown", 2]] as const) {
    await page.keyboard.press(key);
    await expect(where).toHaveText(`Slide ${n} of 3`);
    await atTop(n);
  }
  await page.getByTestId("notes-previous").click();
  await expect(where).toHaveText("Slide 1 of 3");
  await page.getByTestId("notes-next").click();
  await atTop(2);
  await slideButton(page, "What is a tissue?").click();
  await atTop(1);
  await expect(slideButton(page, "What is a tissue?")).toHaveAttribute("aria-current", "true");
  // Still gliding the last bit, the page can miss a turn of the wheel.
  await page.waitForTimeout(500);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 900);
  await expect(where).toHaveText("Slide 2 of 3");
  await expect(page.getByTestId("notes-bar")).toHaveAttribute("data-over-page", "");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(where).toHaveText("Slide 3 of 3");

  // A double-click types; the arrow keys then move the cursor, not the slides. Esc finishes, and they move slides again.
  await page.keyboard.press("Home");
  await atTop(1);
  await block(page).locator(".slide-picture").dblclick();
  await expect(words(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(where).toHaveText("Slide 1 of 3");
  await page.keyboard.press("Escape");
  await expect(words(page)).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(where).toHaveText("Slide 2 of 3");
});

test("3. Present: Next fills in a blank, then the answer, then moves on", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: /^Present/ }).click();
  const show = await opened;
  const where = show.getByTestId("present-where");
  await expect(where).toHaveText("Slide 1 of 3");
  const word = show.locator(".fill-word");
  await expect(word).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  await expect(show.getByTestId("present-teaching")).toHaveCount(0);
  await shot(show, "present-covered");
  // The slide is there a moment before its keys work, on a busy computer.
  await expect(async () => {
    if (!(await word.getAttribute("class"))?.includes("open")) await show.keyboard.press("ArrowRight");
    await expect(word).toHaveClass(/open/, { timeout: 2_000 });
  }).toPass();
  await shot(show, "present-open");
  await show.getByRole("button", { name: "Teaching notes" }).click();
  await expect(show.getByTestId("present-teaching")).toContainText("Ask Period 2 about skin.");
  await show.getByTestId("present-next").click();
  await expect(where).toHaveText("Slide 2 of 3");
  await expect(show.getByTestId("present-teaching")).toHaveCount(0);
  await expect(show.getByTestId("present-answer")).toHaveCount(0);
  await show.getByRole("button", { name: "Show all the words" }).click();
  await expect(show.getByTestId("present-answer")).toContainText("The skin");
  await show.getByTestId("present-next").click();
  await expect(where).toHaveText("Slide 3 of 3");
  await show.keyboard.press("ArrowLeft");
  await expect(show.getByTestId("present-answer")).toContainText("The skin");
  await show.keyboard.press("PageDown");
  await show.keyboard.press("PageDown");
  await expect(show.getByTestId("present-over")).toBeVisible();
  await show.setViewportSize({ width: 375, height: 812 });
  expect(await show.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await show.close();
});

test("4. on paper: the handout, the answer key and the slides", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(`/print/notes/${idOf()}?part=student`);
  const paper = page.getByTestId("handout");
  await expect(paper).toContainText("Name ____");
  await expect(paper.locator(".fill-line")).toHaveCount(1);
  await expect(page.locator("body")).not.toContainText("The skin");
  await page.emulateMedia({ media: "print" });
  await shot(page, "paper");
  await page.emulateMedia({ media: "screen" });
  await page.goto(`/print/notes/${idOf()}?part=finished`);
  await expect(paper).toContainText("The skin");
  await page.goto(`/print/notes/${idOf()}?part=slides`);
  await expect(page.getByTestId("printed-slide")).toHaveCount(3);
});

test("5. hidden: a student can't open them. Shown: the handout with its blanks, and nothing more", async ({ page }) => {
  await signIn(page, f.student.email);
  for (const at of [`/notes/${idOf()}`, `/print/notes/${idOf()}?part=student`]) {
    await page.goto(at);
    await expect(page.locator("body")).not.toContainText("What is a tissue?");
  }
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Students can see them");

  await signIn(page, f.student.email);
  // The page as it was sent, not only what shows.
  const sent = async (at: string) => (await page.request.get(at)).text();
  await page.goto(`/notes/${idOf()}`);
  const body = await sent(`/notes/${idOf()}`);
  await expect(page.getByTestId("handout").getByTestId("handout-row")).toHaveCount(2);
  await expect(page.getByTestId("handout").getByRole("textbox", { name: "Blank 1" })).toHaveCount(1);
  for (const html of [body, await sent(`/print/notes/${idOf()}?part=student`), await sent(`/print/notes/${idOf()}?part=finished`), await sent(`/print/notes/${idOf()}?part=slides`), await sent(`/present/notes/${idOf()}`), await sent(`/notes/${idOf()}?show=finished`)]) {
    expect(html).not.toMatch(/The skin|Ask Period 2|Stand up|>tissue</);
  }
  await shot(page, "student");
  await onPhone(page, "student");
});

test("6. a student fills it in on screen: it saves, prints, and stays theirs", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  const box = page.getByTestId("handout").getByRole("textbox", { name: "Blank 1" });
  const answer = page.getByTestId("handout").getByRole("textbox", { name: "Your answer: Which organ is the largest?" });
  await box.fill("my <b> guess");
  await answer.fill("Maybe the skin?");
  await expect(page.locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1);
  await shot(page, "student-writes");
  await page.reload();
  await expect(box).toHaveValue("my <b> guess");
  await expect(answer).toHaveValue("Maybe the skin?");
  await page.goto(`/print/notes/${idOf()}?part=student`);
  await expect(page.getByTestId("handout")).toContainText("my <b> guess");
  await expect(page.getByTestId("handout")).toContainText("Maybe the skin?");
  // Typed, and away at once: it still saves, and coming back finds it.
  await page.goto(`/notes/${idOf()}`);
  await box.fill("tissue");
  await page.getByRole("link", { name: /Unit 1: Cells/ }).first().click();
  await expect(box).toHaveCount(0);
  await page.goBack();
  await expect(box).toHaveValue("tissue");
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}`);
  await expect(box).toHaveValue("");
});

test("6b. reloading before the last words are saved asks first; staying saves them, and then it doesn't ask", async ({ page }) => {
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}`);
  const box = page.getByTestId("handout").getByRole("textbox", { name: "Blank 1" });
  // The save can't get through until it's let go.
  let letGo = () => {};
  const held = new Promise<void>((go) => (letGo = go));
  await page.route(/\/notes\//, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await box.click();
  await page.keyboard.type("last words");
  await page.evaluate(() => setTimeout(() => location.reload()));
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await expect(box).toHaveValue("last words");
  letGo();
  await expect(page.locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1);
  await page.reload();
  await expect(box).toHaveValue("last words");
  expect(asked).toEqual(["beforeunload"]);
});

test("6c. words typed before the page's code is there: leaving asks, and they're saved", async ({ page }) => {
  await signIn(page, f.leo.email);
  const ready = await slowly(page, `/notes/${idOf()}`);
  const box = page.getByTestId("handout").getByRole("textbox", { name: "Blank 1" });
  const answer = page.getByTestId("handout").getByRole("textbox", { name: "Your answer: Which organ is the largest?" });
  await box.fill("early words");
  await answer.fill("An early answer");
  let letGo = () => {};
  const held = new Promise<void>((go) => (letGo = go));
  let onItsWay = () => {};
  const sent = new Promise<void>((go) => (onItsWay = go));
  await page.route(/\/notes\//, async (route) => {
    if (route.request().method() === "POST") {
      onItsWay();
      await held;
    }
    await route.fallback();
  });
  await ready();
  // By itself: nothing more is typed.
  await sent;
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await page.evaluate(() => setTimeout(() => location.reload()));
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  letGo();
  await expect(page.locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await expect(box).toHaveValue("early words");
  await expect(answer).toHaveValue("An early answer");
  expect(asked).toHaveLength(1);
});

// The handout checks who is signed in before it saves.
const handoutBoxes = (page: Page) => ({
  box: page.getByTestId("handout").getByRole("textbox", { name: "Blank 1" }),
  answer: page.getByTestId("handout").getByRole("textbox", { name: "Your answer: Which organ is the largest?" }),
  someoneElse: page.getByTestId("handout-someone-else"),
});

test("6d. words typed early: the page checks who is signed in before it saves", async ({ page, context }) => {
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}`);
  const mine = handoutBoxes(page);
  await mine.box.fill("leo's own");
  await mine.answer.fill("Leo's answer");
  await expect(page.locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1);

  await signIn(page, f.student.email);
  const ready = await slowly(page, `/notes/${idOf()}`);
  await mine.box.fill("not leo's");
  await mine.answer.fill("Not Leo's answer");
  const beside = await context.newPage();
  await signIn(beside, f.leo.email);
  await ready();
  await expect(mine.someoneElse).toContainText("isn’t being saved");
  // Words typed from here on too.
  await mine.box.fill("still not leo's");
  await mine.box.blur();
  await page.waitForTimeout(2_500);
  await expect(mine.someoneElse).toBeVisible();
  await beside.goto(`/notes/${idOf()}`);
  const leos = handoutBoxes(beside);
  await expect(leos.box).toHaveValue("leo's own");
  await expect(leos.answer).toHaveValue("Leo's answer");

  // Signed in again: it saves.
  await signIn(beside, f.student.email);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(mine.someoneElse).toHaveCount(0);
  await expect(page.locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1);
  await beside.goto(`/notes/${idOf()}`);
  await expect(leos.box).toHaveValue("still not leo's");
  await expect(leos.answer).toHaveValue("Not Leo's answer");
});

test("6e. signed out with words not saved yet: the page checks who is signed in before it saves", async ({ page, context }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  const mine = handoutBoxes(page);
  await expect(mine.box).toBeVisible();
  await context.clearCookies();
  await mine.box.fill("typed while signed out");
  await expect(page.getByTestId("field-error")).toBeVisible();
  let tries = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) tries += 1;
  });
  const beside = await context.newPage();
  await signIn(beside, f.leo.email);
  await expect(mine.someoneElse).toBeVisible({ timeout: 45_000 });
  const before = tries;
  await page.waitForTimeout(6_000);
  expect(tries).toBe(before);
  await beside.goto(`/notes/${idOf()}`);
  await expect(handoutBoxes(beside).box).toHaveValue("leo's own");
  // The page as the server has it.
  await page.getByRole("button", { name: "Open my own handout" }).click();
  await expect(mine.box).toHaveValue("leo's own");
  await expect(mine.someoneElse).toHaveCount(0);
});

test("6f. Back: the long answer box is as the server has it", async ({ page }) => {
  const saved = page.locator('[data-testid="saved-check"][data-visible="true"]');
  const mine = handoutBoxes(page);
  // A browser puts words back only in an empty box.
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  await mine.answer.fill("");
  await expect(saved).toHaveCount(1);
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}`);
  await mine.answer.fill("Private to Leo");
  await expect(saved).toHaveCount(1);
  await signIn(page, f.student.email);
  // On the way back is the Sign in page, which sends a signed-in student on: that can interrupt a Back.
  for (let i = 0; i < 8 && !page.url().includes(`/notes/${idOf()}`); i++) {
    await page.goBack({ waitUntil: "commit" }).catch(() => null);
    await page.waitForTimeout(1_000);
  }
  await expect(page).toHaveURL(new RegExp(`/notes/${idOf()}`));
  await expect(mine.box).toHaveValue("still not leo's");
  await expect(mine.answer).toHaveValue("");
});

test("6g. a handout, once refused, is checked in the same way until you're back, and keeps its words", async ({ page, context }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  const mine = handoutBoxes(page);
  await expect(mine.box).toBeVisible();
  const beside = await context.newPage();
  await signIn(beside, f.leo.email);
  await page.bringToFront();
  await renewalDue(context);
  for (const words of ["first", "second", "third"]) {
    await mine.box.fill(words);
    await mine.box.blur();
    await page.waitForTimeout(2_000);
    await expect(mine.someoneElse).toBeVisible();
    await expect(mine.box).toHaveValue(words);
  }
  await beside.goto(`/notes/${idOf()}`);
  const leos = handoutBoxes(beside);
  await expect(leos.box).toHaveValue("leo's own");
  await signIn(beside, f.student.email);
  await page.bringToFront();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(mine.someoneElse).toHaveCount(0);
  await expect(mine.box).toHaveValue("third");
  await beside.goto(`/notes/${idOf()}`);
  await expect(leos.box).toHaveValue("third");
});

test("7. once shown, a change waits for Save changes", async ({ page, browser }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await change(page);
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Skin has epithelium.");
  await expect(page.getByTestId("unsaved-count")).toContainText("1 unsaved change");
  // To another slide and back: still there.
  await slideButton(page, "Which organ is the largest?").click();
  await expect(words(page)).toHaveCount(0);
  await change(page);
  await expect(words(page)).toContainText("epithelium");

  const other = await browser.newContext();
  const student = await other.newPage();
  await signIn(student, f.student.email);
  await student.goto(`/notes/${idOf()}`);
  await expect(student.getByTestId("handout")).toBeVisible();
  await expect(student.getByTestId("handout")).not.toContainText("Skin has");
  await blank(page, "epithelium");
  await expect(words(page).locator(".fill-word")).toHaveCount(2);
  await shot(page, "waiting");
  await page.getByTestId("save-changes").click();
  await expect(page.getByTestId("unsaved-count")).toHaveCount(0);
  const html = await (await student.request.get(`/notes/${idOf()}`)).text();
  await student.reload();
  await expect(student.getByTestId("handout")).toContainText("Skin has");
  expect(html).not.toContain("epithelium");
  await other.close();
});

test("8. the answer key: the period that gets it, and the observer; not the other period", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await view(page, "Answer key");
  await page.getByTestId("by-period").click();
  await page.getByRole("checkbox", { name: "Answer key for Period 2" }).check();
  await page.getByTestId("notes-periods-save").click();
  await expect(page.getByTestId("notes-given")).toHaveText("Period 2 has the answer key.");
  await expect(page.getByTestId("notes-not-yet")).toHaveText("Period 3 doesn’t have it yet.");

  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("handout")).toContainText("The skin");
  await expect(page.getByTestId("handout").locator(".fill-word").first()).toHaveText("tissue");
  await shot(page, "student-key");
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("handout")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("The skin");
  await signIn(page, f.parent.email);
  await page.goto(`/family/${f.student.id}/classes/${f.courseId}/read/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("handout")).toContainText("The skin");
  await page.goto(`/print/notes/${idOf()}?part=student`);
  await expect(page.getByTestId("handout")).toContainText(TITLE);
});

/** The same notes in a second window. */
async function twoWindows(page: Page) {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  const other = await page.context().newPage();
  await openNotes(other);
  return other;
}
const setShown = async (page: Page, shown: boolean) => {
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-visible")).toContainText(shown ? "Students can see them" : "Hidden from students");
};
const endOfWords = async (page: Page, text: string) => {
  if ((await words(page).count()) === 0) await change(page);
  await words(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
};

test("9. hidden, two windows on one slide: each keeps the other's change, and the same box twice asks", async ({ page }) => {
  test.setTimeout(90_000); // two windows, and saves made slow on purpose
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await setShown(page, false);
  const other = await twoWindows(page);
  await change(other);
  await other.getByTestId("slide-title").fill("What are tissues?");
  await endOfWords(other, " Written in the other window.");
  await saved(other);
  // This window never saw that. It changes something else, and gets the other's change with its answer.
  await block(page).getByTestId("slide-teaching").fill("Ask Period 3 too.");
  await saved(page);
  await change(page);
  await expect(page.getByTestId("slide-title")).toHaveValue("What are tissues?");
  await expect(words(page)).toContainText("Written in the other window.");
  await expect(block(page).getByTestId("slide-teaching")).toHaveValue("Ask Period 3 too.");

  // The same box in both.
  await page.getByTestId("slide-title").fill("Mine");
  await saved(page);
  await other.getByTestId("slide-title").fill("Theirs");
  const clash = other.getByTestId("slide-clash");
  await expect(clash).toContainText("This slide’s title changed somewhere else too, so yours isn’t saved yet.");
  await expect(other.getByTestId("slide-theirs")).toHaveText("Mine");
  await expect(slideButton(other, "Theirs")).toContainText("Not saved");
  await shot(other, "clash");
  await onPhone(other, "clash");
  // Away, it still asks.
  await slideButton(other, "Which organ is the largest?").click();
  await expect(words(other)).toHaveCount(0);
  await clash.getByRole("button", { name: "Keep mine" }).click();
  await expect(clash).toHaveCount(0);
  await saved(other);
  // Slow, so leaving the box is still saving when the teacher picks.
  await page.route("**/notes/**", async (r) => {
    if (r.request().method() === "POST") await new Promise((done) => setTimeout(done, 700));
    await r.continue();
  });
  await page.getByTestId("slide-title").fill("What is a tissue?");
  await page.getByTestId("slide-clash").getByRole("button", { name: "Use the other one" }).click();
  await expect(page.getByTestId("slide-title")).toHaveValue("Theirs");
  await page.waitForTimeout(2_500);
  await expect(page.getByTestId("slide-clash")).toHaveCount(0);
  await page.unroute("**/notes/**");
  await page.getByTestId("slide-title").fill("What is a tissue?");
  await saved(page);
  await openNotes(other);
  await change(other);
  await expect(other.getByTestId("slide-title")).toHaveValue("What is a tissue?");
  await expect(words(other)).toContainText("Written in the other window.");
  await expect(block(other).getByTestId("slide-teaching")).toHaveValue("Ask Period 3 too.");
});

test("10. shown from another window: the next word typed waits, and students don't get it", async ({ page, browser }) => {
  const other = await twoWindows(page);
  await setShown(other, true);
  await endOfWords(page, " Bone has osteocytes.");
  await expect(page.getByTestId("unsaved-count")).toContainText("1 unsaved change");
  await expect(page.getByTestId("notes-visible")).toContainText("Students can see them");
  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, f.student.email);
  const sent = async () => (await student.request.get(`/notes/${idOf()}`)).text();
  expect(await sent()).not.toContain("osteocytes");
  await blank(page, "osteocytes");
  // The other window changes the title meanwhile: both stay.
  await change(other);
  await other.getByTestId("slide-title").fill("What is a tissue, again?");
  await other.getByTestId("save-changes").click();
  await expect(other.getByTestId("unsaved-count")).toHaveCount(0);
  await page.getByTestId("save-changes").click();
  await page.getByTestId("save-anyway").click();
  await expect(page.getByTestId("unsaved-count")).toHaveCount(0);
  await expect(page.getByTestId("slide-title")).toHaveValue("What is a tissue, again?");
  const html = await sent();
  expect(html).toContain("Bone has");
  expect(html).toContain("What is a tissue, again?");
  expect(html).not.toContain("osteocytes");
  await theirs.close();
});

test("11. a slide removed in another window: its change says so, and can be let go", async ({ page }) => {
  const other = await twoWindows(page);
  await change(page, 3);
  await page.getByTestId("slide-title").fill("Stand up, then sit");
  await expect(page.getByTestId("unsaved-count")).toContainText("1 unsaved change");
  await block(other, 3).getByRole("button", { name: "Remove slide 3" }).click();
  await acceptConfirm(other);
  await expect(made(other).getByTestId("slide-list").getByRole("listitem")).toHaveCount(2);
  await page.getByTestId("save-changes").click();
  await page.getByTestId("save-anyway").click();
  await expect(page.getByText(/removed somewhere else, so this change can’t be saved/).first()).toBeVisible();
  await page.getByRole("button", { name: /Cancel just that one/ }).click();
  await expect(page.getByTestId("unsaved-count")).toHaveCount(0);
});

test("12. a student types while the notes are hidden: it saves once they're back", async ({ page, browser }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, f.leo.email);
  await student.goto(`/notes/${idOf()}`);
  const box = student.getByTestId("handout").getByRole("textbox", { name: "Blank 1" });
  await expect(box).toBeVisible();
  await setShown(page, false);
  await box.fill("tissue, I think");
  await expect(student.getByTestId("field-error").first()).toContainText("your teacher has hidden these notes");
  await setShown(page, true);
  await expect(student.locator('[data-testid="saved-check"][data-visible="true"]')).toHaveCount(1, { timeout: 40_000 });
  await student.reload();
  await expect(box).toHaveValue("tissue, I think");
  await theirs.close();
});

test("13. alone, away from a slide and back while it saves: nobody asks about their own words", async ({ page }) => {
  test.setTimeout(90_000); // four rounds, with saves made slow on purpose
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await setShown(page, false);
  // A slow connection: every save takes a while longer.
  for (const ms of [300, 700]) {
    await page.route("**/notes/**", async (r) => {
      if (r.request().method() === "POST") await new Promise((done) => setTimeout(done, ms));
      await r.continue();
    });
    for (const round of [`${ms}a`, `${ms}b`]) {
      await change(page);
      await endOfWords(page, ` First${round}`);
      await page.waitForTimeout(1_000);
      await page.keyboard.type(` more${round}`);
      await slideButton(page, "Which organ is the largest?").click();
      await expect(words(page)).toHaveCount(0);
      await change(page);
      await endOfWords(page, ` back${round}`);
      await slideButton(page, "Which organ is the largest?").click();
      await page.waitForTimeout(ms * 3 + 1_500);
      await expect(made(page).getByTestId("slide-list")).not.toContainText("Not saved");
    }
    await page.unroute("**/notes/**");
  }
  await openNotes(page);
  await change(page);
  for (const round of ["300a", "300b", "700a", "700b"]) await expect(words(page)).toContainText(`First${round} more${round} back${round}`);
});

test("14. words saved under older cleaning rules can still be changed", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-made-notes");
  try {
    await s.owner("update public.note_slides set body_html = '<p>Old <font>rules</font>.</p>', blank_html = '<p>Old rules.</p>' where note_id = $1 and position = 1", [idOf()]);
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await change(page);
  await expect(words(page)).toHaveText("Old rules.");
  await endOfWords(page, " New words.");
  await saved(page);
  await expect(page.getByTestId("slide-clash")).toHaveCount(0);
  await openNotes(page);
  await change(page);
  await expect(words(page)).toHaveText("Old rules. New words.");
});

test("15. a drawing: its words change and can be blanks, its picture stays; a title on its own is a title slide", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-made-notes");
  const drawing = '<div data-note-drawing="same-atoms"><p>before</p><p>after</p></div>';
  try {
    await s.owner("update public.note_slides set kind = 'notes', title = 'All about tissue', body_html = '', blank_html = '', answer_html = '' where note_id = $1 and position = 1", [idOf()]);
    await s.owner("update public.note_slides set kind = 'notes', title = 'Nothing is lost', body_html = $2, blank_html = $2, answer_html = '' where note_id = $1 and position = 2", [idOf(), drawing]);
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await change(page, 2);
  const drawn = words(page).locator(".drawing");
  await expect(drawn.getByRole("img")).toBeVisible();
  await blank(page, "after");
  await saved(page, 2);
  await openNotes(page);
  await change(page, 2);
  await expect(drawn.locator("p")).toHaveText(["before", "after"]);
  await expect(drawn.locator("[data-fill]")).toHaveText("after");
  await shot(page, "drawing-editor");
  await view(page, "Handout");
  const row = made(page).getByTestId("handout-row").filter({ hasText: "Nothing is lost" });
  await expect(row.getByRole("img")).toBeVisible();
  await expect(row).toContainText("before");
  await expect(row).not.toContainText("after");
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: /^Present/ }).click();
  const show = await opened;
  await expect(show.getByTestId("present-slide").getByRole("heading")).toHaveText("All about tissue");
  await expect(show.locator(".present-bar")).toHaveCount(0);
  await show.getByTestId("present-next").click();
  await expect(show.locator(".present-bar")).toBeVisible();
  const word = show.locator(".drawing .fill-word");
  await expect(word).not.toHaveClass(/open/);
  await show.getByTestId("present-next").click();
  await expect(word).toHaveClass(/open/);
  await shot(show, "present-drawing");
  await show.close();
});

test("16. on paper a wide table keeps every column, and a formula's underline is below it; a phone shows both whole", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-made-notes");
  const long = '<span data-fill>about as many words as fit in one box</span>';
  const formula = '<p>Rate is <span data-fill><span data-math="\\dfrac{\\text{all of the distance}}{\\text{all of the time}}"></span></span>.</p>';
  const table = `<table><tbody><tr><th><p>Row</p></th>${"<td><p>Head</p></td>".repeat(3)}</tr><tr><th><p>One</p></th>${`<td><p>${long}</p></td>`.repeat(3)}</tr></tbody></table>`;
  const without = (html: string) => html.replace(/<span data-fill>.*?(<\/span><\/span>|<\/span>)/g, '<span data-fill="40"></span>');
  try {
    await s.owner("update public.note_slides set kind = 'notes', title = 'Wide', body_html = $2, blank_html = $3, answer_html = '' where note_id = $1 and position = 2", [idOf(), table + formula, without(table + formula)]);
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  for (const part of ["student", "finished"]) {
    await page.goto(`/print/notes/${idOf()}?part=${part}`);
    const wide = page.locator("table").filter({ hasText: "Head" });
    await expect(wide).toBeVisible();
    await page.emulateMedia({ media: "print" });
    // Letter paper, inside its margins.
    await page.setViewportSize({ width: 720, height: 960 });
    await expect(wide.locator("td").last()).toBeInViewport({ ratio: 1 });
    expect(await wide.evaluate((t) => t.scrollWidth - t.clientWidth)).toBeLessThanOrEqual(1);
    if (part === "finished") {
      const word = page.locator(".fill-word:has(.katex)");
      expect(await word.evaluate((w) => w.getBoundingClientRect().bottom - w.querySelector(".katex-html")!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
      expect(await word.evaluate((w) => w.getBoundingClientRect().height)).toBeGreaterThan(30);
    }
    await shot(page, `paper-wide-${part}`);
    await page.emulateMedia({ media: null });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await openNotes(page);
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: /^Present/ }).click();
  const show = await opened;
  await show.setViewportSize({ width: 375, height: 700 });
  const inside = (el: Element) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth;
  await expect(show.getByTestId("present-slide").getByRole("heading")).toHaveText("All about tissue");
  expect(await show.getByTestId("present-slide").getByRole("heading").evaluate(inside)).toBe(true);
  await show.getByTestId("present-next").click();
  await expect(show.locator("table")).toBeVisible();
  await expect.poll(() => show.locator("table").evaluate(inside)).toBe(true);
  await shot(show, "present-wide-phone");
  await show.close();
});

test("17. paper: black and white unless color was used last, the answer key's words bold in a box, and two slides on a page", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await setShown(page, true);
  await page.goto(`/print/notes/${idOf()}?part=finished`);
  const paper = page.getByTestId("paper");
  const word = paper.locator(".fill-word").first();
  await expect(paper).toHaveClass(/ink-bw/);
  await expect(word).toHaveCSS("border-top-width", "2px");
  await expect(word).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.getByTestId("print-pages")).toHaveText(/^\d+ pages?$/);
  await shot(page, "print-bw");
  await onPhone(page, "print-bw");
  await page.getByRole("button", { name: "Color" }).click();
  await expect(paper).toHaveClass(/ink-color/);
  await page.getByRole("navigation", { name: "What to print" }).getByRole("link", { name: "Slides, 2 a page" }).click();
  await expect(page.getByTestId("printed-slide").first()).toBeVisible();
  await expect(paper).toHaveClass(/ink-color/);
  await page.reload();
  await expect(paper).toHaveClass(/ink-color/);
  // Two on every sheet but the last, all of each inside it.
  const count = await page.getByTestId("printed-slide").count();
  await expect(page.getByTestId("print-pages")).toHaveText(count > 2 ? `${Math.ceil(count / 2)} pages` : "1 page");
  await shot(page, "print-slides");
  if (test.info().project.name === "chromium") {
    const pages = async () => (await page.pdf({ preferCSSPageSize: false, format: "Letter" })).toString("latin1").match(/\/Type\s*\/Page\b/g)!.length;
    expect(await pages()).toBe(Math.ceil(count / 2));
  }
  await page.getByRole("button", { name: "Black and white" }).click();
  await expect(paper).toHaveClass(/ink-bw/);
  // A student picks the ink, and prints only what's theirs.
  await signIn(page, f.student.email);
  await page.goto(`/print/notes/${idOf()}?part=student`);
  await expect(page.getByRole("group", { name: "Ink" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "What to print" })).toHaveCount(0);
});

test("18. the teacher's own handout in place of the one made here, and back", async ({ page, browser }) => {
  const theirs = await browser.newContext();
  const student = await theirs.newPage();
  await signIn(student, f.student.email);
  await student.goto(`/notes/${idOf()}`);
  const typed = student.getByTestId("handout").locator("input, textarea").first();
  await expect(typed).toBeVisible();

  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await view(page, "Handout");
  await page.getByTestId("use-own").click();
  const change = page.getByTestId("change-part");
  await change.getByTestId("notes-upload-student").setInputFiles({ name: "my page.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF") });
  await expect(change).toContainText("my page.pdf", { timeout: 20_000 });
  await change.getByTestId("change-part-save").click();
  await expect(change).toHaveCount(0);
  const card = page.getByTestId("notes-card-student");
  await expect(card).toContainText("my page.pdf");
  await expect(card).toContainText("Students can open this.");
  await expect(made(page).getByTestId("handout")).toHaveCount(0);
  await shot(page, "own-handout");
  await onPhone(page, "own-handout");
  // The answer key is still the one made here, and there's no handout of ours to print.
  await view(page, "Answer key");
  await expect(made(page).getByTestId("handout")).toBeVisible();
  // A period has this one already: the box says its students get the new one at once.
  await expect(page.getByTestId("notes-given")).toContainText("has the answer key");
  await page.getByTestId("use-own").click();
  await expect(change).toContainText(/has the answer key, so its students get this as soon as you save\./);
  await change.getByRole("button", { name: "Cancel" }).click();
  await page.goto(`/print/notes/${idOf()}?part=finished`);
  await expect(page.getByRole("navigation", { name: "What to print" }).getByRole("link")).toHaveText(["Answer key", "Slides, 2 a page"]);

  // The student had the old one open. What they type is kept, and the page says there's a new one.
  await typed.fill("typed late");
  const told = student.getByTestId("handout-swapped");
  await expect(told).toContainText("Your teacher has put a new handout in place of this one.");
  await shot(student, "handout-swapped");
  await told.getByRole("button", { name: "Open the new handout" }).click();
  await expect(student.getByTestId("unit-file-pdf")).toBeVisible();
  await expect(student.getByTestId("handout")).toHaveCount(0);

  await openNotes(page);
  await view(page, "Handout");
  await card.getByTestId("use-made").click();
  await acceptConfirm(page);
  await expect(made(page).getByTestId("handout")).toBeVisible();
  await student.reload();
  await expect(student.getByTestId("handout")).toBeVisible();
  await theirs.close();
});

test("19. a slide with more than a screen holds: all of it shows and prints, in Present's letters", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `<p>Line ${i + 1} of the long slide.</p>`).join("");
  const s = await Session.open("e2e-made-notes");
  try {
    for (const [at, n] of [[1, 34], [2, 200]])
      await s.owner("update public.note_slides set kind = 'notes', title = 'A long one', body_html = $2, blank_html = $2, answer_html = '' where note_id = $1 and position = $3", [idOf(), lines(n), at]);
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  /** The last line is inside the picture of its slide, with nothing cut off. */
  const whole = async (slide: Locator, n: number) => {
    await slide.scrollIntoViewIfNeeded();
    const last = slide.getByText(`Line ${n} of the long slide.`);
    await expect(last).toBeAttached();
    await expect
      .poll(async () => {
        const [line, picture] = [await last.boundingBox(), await slide.locator(".slide-picture").boundingBox()];
        return picture!.y + picture!.height - line!.y - line!.height;
      })
      .toBeGreaterThan(0);
  };
  const letters = (l: Locator) => l.locator(".present-page").evaluate((e) => getComputedStyle(e).fontSize);
  await whole(block(page, 1), 34);
  await whole(block(page, 2), 200);
  await expect(block(page, 1).getByTestId("slide-long")).toBeVisible();
  const here = await letters(block(page, 1));
  await shot(page, "long-slide");

  await page.goto(`/print/notes/${idOf()}?part=slides`);
  await whole(page.getByTestId("printed-slide").nth(0), 34);
  // Longer than a sheet: it goes on several, as wide as every other slide, with each line whole on one of them.
  await expect(page.getByTestId("printed-slide-more")).not.toHaveCount(0);
  const pieces = page.locator(".printed-slide");
  for (const p of await pieces.all()) {
    const box = (await p.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(960);
    expect(Math.round(box.width)).toBe(720);
  }
  expect(
    await pieces.evaluateAll((all) => {
      const seen = new Map<string, number>();
      for (const piece of all) {
        const window = piece.querySelector(".slide-picture")!.getBoundingClientRect();
        for (const line of piece.querySelectorAll(".present-page p")) {
          const b = line.getBoundingClientRect();
          const words = line.textContent!;
          if (!words.startsWith("Line ")) continue;
          if (b.top >= window.top - 1 && b.bottom <= window.bottom + 1) seen.set(words, (seen.get(words) ?? 0) + 1);
        }
      }
      return Array.from({ length: 200 }, (_, i) => seen.get(`Line ${i + 1} of the long slide.`)).map((n, i) => (n === (i < 34 ? 2 : 1) ? "" : `${i + 1}: ${n}`)).filter(Boolean);
    }),
  ).toEqual([]);
  const sheets = await page.locator(".sheet").count();
  await expect(page.getByTestId("print-pages")).toHaveText(`${sheets} pages`);
  await shot(page, "print-long");
  if (test.info().project.name === "chromium") expect((await page.pdf({ path: process.env.NOTES_SHOTS && `${process.env.NOTES_SHOTS}/long.pdf`, preferCSSPageSize: false, format: "Letter" })).toString("latin1").match(/\/Type\s*\/Page\b/g)!.length).toBe(sheets);

  await page.setViewportSize({ width: 1280, height: 776 });
  await page.goto(`/present/notes/${idOf()}`);
  await expect.poll(() => letters(page.getByTestId("present"))).toBe(here);
});

test("20. on a phone 320 across, the print page fits", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, f.teacherEmail);
  for (const part of ["student", "slides"]) {
    await page.goto(`/print/notes/${idOf()}?part=${part}`);
    await expect(page.getByTestId("print-pages")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  await shot(page, "print-320");
});

test("21. End and the small pictures land on the slide, past long slides not drawn yet", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `<p>Line ${i + 1} of the long slide.</p>`).join("");
  const s = await Session.open("e2e-made-notes");
  let count = 0;
  try {
    await s.owner("delete from public.note_slides where note_id = $1 and position > 1", [idOf()]);
    for (let at = 2; at <= 12; at++) await s.owner("insert into public.note_slides (note_id, teacher_id, position, kind, title, body_html, blank_html) select $1, teacher_id, $2, 'notes', $3, $4, $4 from public.note_slides where note_id = $1 and position = 1", [idOf(), at, `Slide number ${at}`, lines([3, 6, 8, 11].includes(at) ? 40 : 3)]);
    count = 12;
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  /** Slide `n` is under the bar, or as far up as the page goes, and the bar says so. */
  const at = async (n: number) => {
    await expect(made(page).getByTestId("notes-where")).toContainText(`Slide ${n} of ${count}`);
    await expect
      .poll(async () => {
        const y = (await block(page, n).boundingBox())!.y;
        const left = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - window.scrollY);
        return y >= 0 && (y < 260 || left < 2);
      })
      .toBe(true);
    // And it stays there.
    await page.waitForTimeout(700);
    await expect(made(page).getByTestId("notes-where")).toContainText(`Slide ${n} of ${count}`);
    expect((await block(page, n).boundingBox())!.y).toBeLessThan(700);
  };
  await openNotes(page);
  await page.keyboard.press("End");
  await at(12);
  await page.keyboard.press("Home");
  await at(1);
  await openNotes(page);
  await made(page).getByTestId("slide-list").getByRole("button").nth(9).click();
  await at(10);
});

test("22. Change this slide on a long one: the cursor shows before a letter is typed", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await change(page, 3);
  await expect
    .poll(() =>
      block(page, 3).evaluate((el) => {
        const box = el.querySelector(".slide-frame .present-page")!.getBoundingClientRect();
        const last = [...el.querySelectorAll(".present-page .tiptap p")].filter((p) => p.textContent!.startsWith("Line 40")).pop()!.getBoundingClientRect();
        return last.bottom <= box.bottom && last.top >= box.top;
      }),
    )
    .toBe(true);
});

test("23. a slide that ends in a table: nothing to undo until something is typed", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-made-notes");
  const html = "<p>Two kinds.</p><table><tbody><tr><td><p>One</p></td><td><p>Two</p></td></tr></tbody></table>";
  try {
    await s.owner("update public.note_slides set body_html = $2, blank_html = $2 where note_id = $1 and position = 2", [idOf(), html]);
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  await openNotes(page);
  await change(page, 2);
  const undo = page.getByRole("button", { name: "Undo" }).first();
  await expect(undo).toBeVisible();
  await page.waitForTimeout(500);
  await expect(undo).toBeDisabled();
  await page.keyboard.type("More");
  await expect(undo).toBeEnabled();
});

test("24. on paper, a long table is cut between its rows, a drawing stays whole, and a very long slide isn't slow", async ({ page }) => {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `<p>Line ${i + 1} of the long slide.</p>`).join("");
  const table = `<table><tbody>${Array.from({ length: 60 }, (_, i) => `<tr><td><p>Row ${i + 1}</p></td><td><p>Its words</p></td></tr>`).join("")}</tbody></table>`;
  const drawing = '<div data-note-drawing="same-atoms"><p>One</p><p>Two</p><p>Three</p></div>';
  const s = await Session.open("e2e-made-notes");
  try {
    await s.owner("delete from public.note_slides where note_id = $1 and position > 3", [idOf()]);
    for (const [at, html] of [[1, table], [2, lines(44) + drawing], [3, lines(600)]] as const)
      await s.owner("update public.note_slides set kind = 'notes', title = 'A long one', body_html = $2, blank_html = $2, answer_html = '' where note_id = $1 and position = $3", [idOf(), html, at]);
  } finally {
    await s.close();
  }
  await signIn(page, f.teacherEmail);
  const start = Date.now();
  await page.goto(`/print/notes/${idOf()}?part=slides`);
  await expect(page.locator(".printed-slide", { hasText: "3 of 3, page 13 of 13" })).toHaveCount(1);
  const took = Date.now() - start;
  console.log(`600 lines and the rest: ${took} ms`);
  expect(took).toBeLessThan(15_000);
  /** How many sheets each of these is whole on, and how many it's cut on, by the slide it's on. */
  const onSheets = (what: string, slide: number) =>
    page.locator(".printed-slide", { hasText: `${slide} of 3` }).evaluateAll((all, what) => {
      const whole = new Map<number, number>();
      let cut = 0;
      for (const piece of all) {
        const w = piece.querySelector(".slide-picture")!.getBoundingClientRect();
        [...piece.querySelectorAll(what)].forEach((el, i) => {
          const b = el.getBoundingClientRect();
          if (b.bottom < w.top + 2 || b.top > w.bottom - 2) return;
          if (b.top > w.top - 2 && b.bottom < w.bottom + 2) whole.set(i, (whole.get(i) ?? 0) + 1);
          else cut++;
        });
      }
      return { whole: [...whole.values()].filter((n) => n === 1).length, cut };
    }, what);
  expect(await onSheets(".present-page tr", 1)).toEqual({ whole: 60, cut: 0 });
  expect(await onSheets(".present-page .drawing", 2)).toEqual({ whole: 1, cut: 0 });
  expect(await onSheets(".present-page p:not(.drawing p)", 2)).toEqual({ whole: 44, cut: 0 });
  expect(await onSheets(".present-page p", 3)).toEqual({ whole: 600, cut: 0 });
  // The first sheet of the table has rows, not just its title.
  expect((await page.locator(".printed-slide").first().boundingBox())!.height).toBeGreaterThan(800);
  if (test.info().project.name === "chromium") {
    const pdf = await page.pdf({ path: process.env.NOTES_SHOTS && `${process.env.NOTES_SHOTS}/table.pdf`, format: "Letter" });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)!.length).toBe(await page.locator(".sheet").count());
  }
});
