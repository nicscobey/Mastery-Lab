import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { acceptConfirm, closeTour, unit } from "./helpers";
import { putAway, seedNotesClass, UNIT, type NotesClass } from "./notes-seed";
import { seed } from "./seed-data";

// Notes made of a teacher's own files (docs/notes-design.md), in a class of
// their own per browser. Google is never called: its pages are answered here,
// and in a test build the made-up file's id says whether it's shared
// (lib/notes-check.ts).

test.describe.configure({ mode: "serial" });

let f: NotesClass;
test.beforeAll(async ({ browserName }) => {
  test.setTimeout(90_000);
  f = await seedNotesClass(`n95-${browserName}`);
});

const doc = (id: string) => `https://docs.google.com/document/d/${id.padEnd(44, "0")}/edit?usp=sharing`;
const slides = (id: string) => `https://docs.google.com/presentation/d/${id.padEnd(44, "0")}/edit`;
const units = () => `/classes/${f.courseId}/units`;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const TITLE = "Parts of a cell";
let notesUrl = "";
const idOf = () => notesUrl.split("/").pop()!;

test.beforeEach(async ({ context }) => {
  await context.route(/^https:\/\/(www\.youtube(-nocookie)?|player\.vimeo|www\.loom)\.com\//, (route) => route.fulfill({ contentType: "text/html", body: "<title>Video</title><p>The video plays here.</p>" }));
  await context.route(/^https:\/\/(docs|drive)\.google\.com\//, (route) => route.fulfill({ contentType: "text/html", body: "<title>Google</title><p>Google shows the file here.</p>" }));
});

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
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${name}.png`) });
}
/** Nothing runs off the side on a phone; then back to a computer. */
async function onPhone(page: Page, name: string, at?: Locator) {
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await at?.scrollIntoViewIfNeeded();
  await shot(page, `${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
}
async function openUnit(page: Page) {
  await page.goto(units());
  await closeTour(page);
  const here = unit(page, UNIT);
  const toggle = here.getByRole("button", { name: UNIT, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  return here;
}
const row = (page: Page) => unit(page, UNIT).locator('[data-testid="unit-row"][data-kind="notes"]').filter({ hasText: TITLE });

/** On the notes' own page: gives one period the answer key, or takes it back. */
/** One of the notes' views: Slides, Handout, Answer key or Videos. */
const look = (page: Page, name: string) => page.getByTestId("own-notes").getByRole("group", { name: "Show" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
async function answerKey(page: Page, period: string, on: boolean) {
  await page.getByTestId("by-period").click();
  await page.getByRole("checkbox", { name: `Answer key for ${period}` }).setChecked(on);
  await page.getByTestId("notes-periods-save").click();
  await expect(page.getByTestId("notes-periods")).toHaveCount(0);
}

test("1. notes from pasted links: a folder and a stranger's site are refused, a private page is caught", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  const here = await openUnit(page);
  await here.locator("summary", { hasText: "+ Add to unit" }).click();
  await here.getByTestId("add-notes-here").click();
  const form = page.getByTestId("add-notes");
  await expect(form.getByTestId("notes-name")).toBeFocused();
  await form.getByTestId("add-notes-save").click();
  await expect(form.getByRole("alert")).toHaveText("Give the notes a name.");
  await form.getByTestId("notes-name").fill(TITLE);
  await form.getByTestId("add-notes-save").click();
  await expect(form.getByRole("alert")).toHaveText("Add at least one file.");

  const student = form.getByTestId("notes-part-student");
  const link = student.getByRole("textbox");
  await link.fill("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt");
  await link.blur();
  await expect(student).toContainText("That link goes to a folder.");
  await link.fill("https://example.com/notes");
  await link.blur();
  await expect(student).toContainText("Upload the file instead.");

  // Slides may stay private; the page students open may not.
  await form.getByTestId("notes-part-slides").getByRole("textbox").fill(slides("closedSlides"));
  await expect(form.getByTestId("notes-status-slides")).toContainText("This isn’t shared, and that’s fine.");
  await link.fill(doc("closedPage"));
  await expect(form.getByTestId("notes-status-student")).toContainText("Students can’t open this yet.");
  await expect(student.getByTestId("share-help")).toContainText("Anyone with the link");
  await shot(page, "add");
  await onPhone(page, "add");
  await student.getByRole("checkbox").check();
  await expect(form.getByTestId("notes-status-student")).toContainText("Shared with everyone at your school, you said.");
  await link.fill(doc("openPage"));
  await expect(form.getByTestId("notes-status-student")).toHaveText("Students can open this.");
  await expect(student.getByTestId("share-help")).toHaveCount(0);
  await form.getByTestId("notes-part-finished").getByRole("textbox").fill(doc("silentKey"));
  await expect(form.getByTestId("notes-status-finished")).toContainText("Google didn’t answer");
  await form.getByTestId("add-notes-save").click();
  await expect(form).toHaveCount(0);

  await expect(row(page)).toContainText("Hidden from students");
  await expect(row(page).getByTestId("present")).toHaveAttribute("href", /^https:\/\/docs\.google\.com\/presentation\/d\/closedSlides0+\/present$/);
  await shot(page, "units");
  await onPhone(page, "units");
  await row(page).getByRole("link", { name: TITLE, exact: true }).click();
  await expect(page.getByTestId("notes-page")).toBeVisible();
  notesUrl = page.url().split("?")[0];
});

test("2. its page: rename, another file (uploaded), show; what's in it stays", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await expect(page.getByTestId("notes-visible")).toContainText("Hidden from students");
  // The slides aren't shared, which is fine; the answer key can't be opened yet, and its name says so.
  await expect(page.getByTestId("notes-card-slides")).toContainText("This isn’t shared, and that’s fine.");
  await expect(page.getByRole("button", { name: /^Answer key.*something to fix$/ })).toBeVisible();
  await look(page, "Handout");
  await expect(page.getByTestId("notes-card-student").locator("iframe")).toHaveAttribute("src", /\/document\/d\/openPage0+\/preview/);
  await shot(page, "page-handout");
  await look(page, "Answer key");
  const finished = page.getByTestId("notes-card-finished");
  await finished.getByRole("button", { name: /Use a different file/ }).click();
  const change = page.getByTestId("change-part");
  await change.getByTestId("notes-upload-finished").setInputFiles({ name: "cell key.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(change).toContainText("cell key.pdf", { timeout: 20_000 });
  await change.getByTestId("change-part-save").click();
  await expect(change).toHaveCount(0);
  await expect(finished).toContainText("cell key.pdf");
  await expect(finished).toContainText("Students can’t see it until you give it to them.");
  await expect(page.getByRole("button", { name: "Answer key", exact: true })).toHaveAttribute("aria-pressed", "true");
  // In the browser's own viewer, on the page.
  await expect(finished.locator("iframe")).toHaveAttribute("src", `/notes/${idOf()}/finished`);

  await page.getByTestId("notes-title").fill(`${TITLE} (new)`);
  await expect(page.getByTestId("notes-page").getByText("Saved")).toBeVisible();
  await page.getByTestId("notes-title").fill(TITLE);
  await page.getByTestId("notes-title").blur();
  await expect(page.getByRole("heading", { level: 1, name: TITLE, exact: true })).toBeAttached();
  await shot(page, "page");
  await onPhone(page, "page");
});

test("3. hidden from students, then shown: the handout only, in every period", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  await expect(page.getByText(/could not be found|not found/i).first()).toBeVisible();

  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Students can see them");

  for (const email of [f.leo.email, f.student.email]) {
    await signIn(page, email);
    await page.goto(`/classes/${f.courseId}/work`);
    await closeTour(page);
    const group = page.getByTestId("student-unit").filter({ hasText: UNIT });
    await expect(group).toBeVisible();
    if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
    const item = group.getByTestId("student-notes");
    await expect(item).toContainText("Handout");
    await expect(item).not.toContainText("Answer key");
    await item.getByRole("link", { name: TITLE, exact: true }).click();
    await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
  }
  await expect(page.getByTestId("notes-copy")).toHaveAttribute("href", /\/document\/d\/openPage0+\/copy$/);
  await expect(page.getByTestId("notes-pdf")).toHaveAttribute("href", /\/export\?format=pdf$/);
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
  // Asking for what they haven't got gives nothing away.
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
  expect(await page.content()).not.toContain("closedSlides");
  for (const part of ["slides", "finished"]) expect((await page.request.get(`/notes/${idOf()}/${part}`, { maxRedirects: 0 })).status(), part).toBe(404);
  await shot(page, "student");
  await onPhone(page, "student");
});

test("4. Present, come back, and give the answer key by period", async ({ page, context }) => {
  await signIn(page, f.teacherEmail);
  await openUnit(page);
  const opened = context.waitForEvent("page");
  await row(page).getByTestId("present").click();
  const deck = await opened;
  await expect(deck).toHaveURL(/\/present$/);
  await page.waitForTimeout(400); // long enough for the press itself to count as leaving
  await deck.close();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const give = page.getByTestId("give-notes");
  await expect(give).toBeVisible();
  await expect(give.getByTestId("give-notes-save")).toHaveText("Give to every period");
  await shot(page, "give");
  await onPhone(page, "give");
  await give.getByTestId("give-notes-by-period").click();
  await expect(give).toHaveCount(0);
  const byPeriod = page.getByTestId("notes-periods");
  await expect(byPeriod.getByTestId("notes-periods-words")).toHaveText("Now: Every period has the handout.");
  await expect(byPeriod.getByTestId("notes-periods-save")).toBeDisabled();
  // By keyboard.
  await byPeriod.getByRole("checkbox", { name: "Answer key for Period 2" }).focus();
  await page.keyboard.press("Space");
  await expect(byPeriod.getByTestId("notes-periods-words")).toHaveText("After you save: Every period has the handout, and Period 2 has the answer key.");
  await shot(page, "by-period");
  await onPhone(page, "by-period");
  await byPeriod.getByTestId("notes-periods-save").press("Enter");
  await expect(byPeriod).toHaveCount(0);
  await expect(page.getByTestId("toast")).toContainText(`“${TITLE}”: Every period has the handout, and Period 2 has the answer key.`);
  await page.goto(notesUrl);
  await look(page, "Answer key");
  await expect(page.getByTestId("notes-given")).toHaveText("Period 2 has the answer key.");
});

test("5. Period 2 and their observer read it; Period 3 doesn't; taken back, it's gone", async ({ page }) => {
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}`);
  // Marked, to see that the next page's frame is a new one, not this one with another address.
  await page.getByTestId("notes-reader").locator("iframe").evaluate((f) => f.setAttribute("data-old", ""));
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Answer key" }).click();
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "finished");
  await expect(page.getByTestId("notes-copy")).toHaveCount(0);
  await expect(page.getByTestId("notes-reader").locator("iframe")).toHaveAttribute("data-testid", "unit-file-pdf");
  await expect(page.getByTestId("notes-reader").locator("iframe[data-old]")).toHaveCount(0);
  await shot(page, "student-finished");

  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);

  await signIn(page, f.parent.email);
  await page.goto(`/family/${f.student.id}/classes/${f.courseId}/read/notes/${idOf()}`);
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages" }).getByRole("link")).toHaveText(["Handout", "Answer key"]);
  await expect(page.getByTestId("notes-copy")).toHaveCount(0);
  await shot(page, "observer");
  await onPhone(page, "observer");

  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await look(page, "Answer key");
  await answerKey(page, "Period 2", false);
  await expect(page.getByTestId("notes-given")).toHaveCount(0);
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "student");
});

test("6. videos: with the handout or the answer key, in order, one not shared; a period has only its own", async ({ page }) => {
  test.setTimeout(90_000); // four people sign in
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await look(page, "Videos");
  const card = page.getByTestId("notes-videos");
  const rows = card.getByTestId("notes-video-row");
  const popUp = page.getByTestId("video-pop-up");
  const add = async (link: string, title: string | null, when: string) => {
    await card.getByTestId("add-video").click();
    await expect(popUp.getByTestId("video-link")).toBeFocused();
    await popUp.getByTestId("video-link").fill(link);
    await expect(popUp.getByTestId("video-status")).toBeVisible();
    if (title) await popUp.getByTestId("video-title").fill(title);
    await popUp.getByRole("radio", { name: when }).check();
  };
  await card.getByTestId("add-video").click();
  await popUp.getByTestId("video-save").click();
  await expect(popUp.getByRole("alert")).toHaveText("Paste a link to the video.");
  await popUp.getByTestId("video-link").fill(doc("openPage"));
  await popUp.getByTestId("video-link").blur();
  await expect(popUp).toContainText("That isn’t a link to a video.");
  await popUp.getByRole("button", { name: "Cancel" }).click();

  await add("https://youtu.be/closedVid01", "Why we need cells", "With the handout");
  await expect(popUp.getByTestId("video-status")).toContainText("Students can’t watch this yet.");
  await expect(popUp.getByTestId("share-help")).toContainText("To fix it in YouTube");
  await shot(page, "video-add");
  await onPhone(page, "video-add");
  await popUp.getByTestId("video-save").click();
  await expect(popUp).toHaveCount(0);
  // A site that says the video's name fills it in.
  await add("https://vimeo.com/76979871", null, "With the handout");
  await expect(popUp.getByTestId("video-title")).toHaveValue("A made-up video");
  await popUp.getByTestId("video-title").fill("Walking through the slides");
  await popUp.getByTestId("video-save").click();
  await expect(popUp).toHaveCount(0);
  await add(`https://drive.google.com/file/d/${"answersRecording".padEnd(33, "0")}/view`, "The answers, explained", "With the answer key");
  await popUp.getByTestId("video-save").click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Why we need cells");
  await expect(rows.nth(0).getByTestId("notes-video-status")).toContainText("Students can’t watch this yet.");
  await rows.nth(1).getByRole("button", { name: "Move “Walking through the slides” up" }).click();
  await expect(rows.nth(0)).toContainText("Walking through the slides");
  await rows.nth(1).getByRole("button", { name: "How to share it" }).click();
  await expect(rows.nth(1).getByTestId("share-help")).toBeVisible();
  await shot(page, "videos");
  await onPhone(page, "videos", rows.nth(1));
  await expect(page.getByRole("button", { name: /^Videos \(3\).*something to fix$/ })).toBeVisible();
  await answerKey(page, "Period 2", true);
  await look(page, "Answer key");
  await expect(page.getByTestId("notes-given")).toHaveText("Period 2 has the answer key.");
  await look(page, "Videos");
  await expect(rows.nth(2).getByTestId("notes-video-status")).toHaveText("Periods with the answer key can watch this.");

  // Period 3: the two with the handout. One isn't shared, and says who to tell.
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  const playing = page.getByTestId("notes-video");
  const list = page.getByTestId("notes-video-list").getByRole("button");
  await expect(list).toHaveCount(2);
  expect(await page.content()).not.toContain("answersRecording");
  await expect(playing.locator("iframe")).toHaveAttribute("src", "https://player.vimeo.com/video/76979871");
  await list.nth(1).press("Enter");
  await expect(playing).toContainText("This video can’t be played yet, because it isn’t shared with students. Tell your teacher.");
  await expect(playing.locator("iframe")).toHaveCount(0);
  await shot(page, "student-video-stuck");

  // Period 2: the answers too, on the answer key's page first.
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(list).toHaveCount(3);
  await expect(playing).toContainText("The answers, explained");
  await expect(playing.locator("iframe")).toHaveAttribute("src", /^https:\/\/drive\.google\.com\/file\/d\/answersRecording0+\/preview$/);
  await shot(page, "student-videos");
  await onPhone(page, "student-videos");
  await page.goto(`/classes/${f.courseId}/work`);
  await closeTour(page);
  await expect(page.getByTestId("student-notes").filter({ hasText: TITLE })).toContainText("Handout · Answer key · 3 videos");

  await signIn(page, f.parent.email);
  await page.goto(`/family/${f.student.id}/classes/${f.courseId}/read/notes/${idOf()}`);
  await expect(list).toHaveCount(3);

  // Changed and taken out.
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await look(page, "Videos");
  await rows.nth(2).getByLabel("Students get it").selectOption({ label: "With the handout" });
  await expect(rows.nth(2).getByTestId("notes-video-status")).toHaveText("Students can watch this.");
  await rows.nth(0).getByRole("button", { name: /Change title or link/ }).click();
  await popUp.getByTestId("video-title").fill("The slides, step by step");
  await popUp.getByTestId("video-save").click();
  await expect(rows.nth(0)).toContainText("The slides, step by step");
  await rows.nth(1).getByRole("button", { name: /Take out/ }).click();
  await acceptConfirm(page, "Take the video “Why we need cells” out of these notes? The recording itself stays in YouTube.");
  await expect(rows).toHaveCount(2);
});

test("7. one press gives every period the answer key; hidden notes ask first, and Undo puts it back as it was", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await look(page, "Answer key");
  const state = page.getByTestId("notes-visible");
  const given = page.getByTestId("notes-given");
  const toast = page.getByTestId("toast");
  const all = page.getByTestId("give-all");
  await expect(given).toHaveText("Period 2 has the answer key.");
  await all.click();
  await expect(toast).toContainText(`“${TITLE}”: Every period has the answer key.`);
  await expect(given).toHaveText("Every period has the answer key.");
  await shot(page, "every-period");
  await onPhone(page, "every-period");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(given).toHaveText("Period 2 has the answer key.");

  await page.getByTestId("notes-show").click();
  await expect(state).toContainText("Hidden from students");
  await expect(given).toContainText("Hidden with these notes.");
  await all.click();
  await acceptConfirm(page, "Give every period the answer key? These notes are hidden now. This also shows them to students, with any video that comes with the handout.");
  await expect(state).toContainText("Students can see them");
  await expect(given).toHaveText("Every period has the answer key.");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(state).toContainText("Hidden from students");
  await page.getByTestId("notes-show").click();
  await expect(given).toHaveText("Period 2 has the answer key.");

  // Taken back from everyone, from their row in Units.
  await all.click();
  await expect(given).toHaveText("Every period has the answer key.");
  await openUnit(page);
  await row(page).getByLabel(`More for ${TITLE}`).click();
  await page.getByRole("menuitem", { name: "Take back the answer key…" }).click();
  await page.getByTestId("give-notes-save").click();
  await expect(toast).toContainText(`“${TITLE}”: Every period has the handout.`);

  const eye = unit(page, UNIT).getByRole("button", { name: /^Unit .*Click to hide\.$/ });
  await eye.click();
  await expect(eye).toHaveCount(0);
  await page.goto(notesUrl);
  await expect(state).toContainText("Students can’t see them, because their unit is hidden");
  await page.getByTestId("by-period").click();
  await expect(page.getByTestId("give-notes-unit-hidden")).toContainText("because their unit is hidden");
  await page.getByTestId("notes-periods").getByRole("button", { name: "Cancel" }).click();
  await openUnit(page);
  await unit(page, UNIT).getByRole("button", { name: /^Unit .*Click to show\.$/ }).click();
  await page.getByTestId("unit-show-panel").getByRole("button", { name: "Show unit" }).click();
  await expect(eye).toHaveCount(1);
});

test("7b. by period: Period 3 waits for all of it, on every page, until it's given", async ({ page }) => {
  test.setTimeout(90_000); // five people sign in
  await signIn(page, f.teacherEmail);
  await openUnit(page);
  await row(page).getByLabel(`More for ${TITLE}`).click();
  await page.getByRole("menuitem", { name: "Set by period…" }).click();
  const byPeriod = page.getByTestId("notes-periods");
  const box = (name: string) => byPeriod.getByRole("checkbox", { name });
  // The answer key brings the handout; without the handout there's no answer key.
  await box("Answer key for Period 3").check();
  await box("Handout for Period 3").uncheck();
  await expect(box("Answer key for Period 3")).not.toBeChecked();
  await box("Answer key for Period 2").check();
  await expect(byPeriod.getByTestId("notes-periods-words")).toContainText("After you save: Only Period 2 has these notes, with the answer key.");
  await byPeriod.getByTestId("notes-periods-save").click();
  await expect(row(page).getByTestId("row-detail")).toContainText("Only P2");
  await shot(page, "row-by-period");
  await page.goto(notesUrl);
  await expect(page.getByTestId("notes-visible")).toContainText("Only Period 2 can see them");
  await shot(page, "page-by-period");
  await onPhone(page, "page-by-period");

  // Period 3: nothing of it anywhere, by link or by list.
  await signIn(page, f.leo.email);
  await page.goto(`/classes/${f.courseId}/work`);
  await closeTour(page);
  await expect(page.getByTestId("student-notes").filter({ hasText: TITLE })).toHaveCount(0);
  for (const at of [`/classes/${f.courseId}`, `/classes/${f.courseId}/work`, `/notes/${idOf()}`, `/notes/${idOf()}?show=finished`]) expect(await (await page.request.get(at)).text(), at).not.toMatch(new RegExp(`${TITLE}|answersRecording`));
  for (const part of ["student", "finished", "slides"]) expect((await page.request.get(`/notes/${idOf()}/${part}`, { maxRedirects: 0 })).status(), part).toBe(404);
  await signIn(page, f.student.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "finished");

  // Hidden and shown again, it's still only Period 2. Then one press for everyone says what it does.
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-show")).toHaveText("Show to Period 2");
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Only Period 2 can see them");
  // The last one unticked hides them, and Period 3 still waits.
  await page.getByTestId("by-period").click();
  await box("Handout for Period 2").uncheck();
  await byPeriod.getByTestId("notes-periods-save").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Hidden from students");
  await expect(page.getByTestId("notes-show")).toHaveText("Show to Period 2");
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Only Period 2 can see them");
  await look(page, "Answer key");
  await page.getByTestId("give-all").click();
  await acceptConfirm(page, "Give every period the answer key? Period 3 can’t open the handout yet. This gives it that too.");
  await expect(page.getByTestId("notes-visible")).toContainText("Students can see them");
  await signIn(page, f.leo.email);
  await page.goto(`/notes/${idOf()}?show=finished`);
  await expect(page.getByTestId("notes-reader")).toHaveAttribute("data-part", "finished");
});

test("7c. the only period that has them is put away: nobody can see them, and showing them asks who for", async ({ page }) => {
  const byPeriod = page.getByTestId("notes-periods");
  const box = (name: string) => byPeriod.getByRole("checkbox", { name });
  await signIn(page, f.teacherEmail);
  await page.goto(notesUrl);
  await page.getByTestId("by-period").click();
  await box("Handout for Period 2").uncheck();
  await byPeriod.getByTestId("notes-periods-save").click();
  await expect(page.getByTestId("notes-visible")).toContainText("Only Period 3 can see them");
  await putAway(f.courseId, "Period 3", true);
  await page.reload();
  await expect(page.getByTestId("notes-visible")).toContainText("No period can see them yet");
  await page.getByTestId("notes-show").click();
  await expect(page.getByTestId("notes-show")).toHaveText("Show to…");
  await page.getByTestId("notes-show").click();
  await expect(box("Handout for Period 2")).not.toBeChecked();
  await shot(page, "nobody-left");
  await byPeriod.getByRole("button", { name: "Cancel" }).click();
  await openUnit(page);
  await row(page).getByRole("button", { name: /Click to show/ }).click();
  await box("Handout for Period 2").check();
  await byPeriod.getByTestId("notes-periods-save").click();
  await expect(row(page).getByRole("button", { name: /Click to hide/ })).toBeVisible();
  await putAway(f.courseId, "Period 3", false);
});

test("8. in Materials, and removed from its unit", async ({ page }) => {
  await signIn(page, f.teacherEmail);
  await page.goto(`/classes/${f.courseId}/materials`);
  await closeTour(page);
  await expect(page.getByTestId("material").filter({ visible: true }).filter({ hasText: TITLE })).toContainText("Notes");
  await openUnit(page);
  await row(page).getByLabel(`More for ${TITLE}`).click();
  await page.getByRole("menuitem", { name: "Remove notes" }).click();
  await acceptConfirm(page, `Remove the notes “${TITLE}”? Students won't see it any more. Your files stay where they are, in Google Drive or your storage.`);
  await expect(row(page)).toHaveCount(0);
  await page.goto(notesUrl);
  await expect(page.getByText(/could not be found|not found/i).first()).toBeVisible();
});
