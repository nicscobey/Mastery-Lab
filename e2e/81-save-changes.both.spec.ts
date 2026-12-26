import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, writeNew } from "./helpers";
import { authFile, seed } from "./seed-data";

// Save changes (docs/ux-principles.md §5): once students can open the work, a
// teacher's edits wait in a bar along the bottom until they press Save
// changes; leaving asks; a closed browser loses nothing; another window's
// change is noticed. Then the student's side: a reading or a hand-in they
// have open says the teacher updated it. The work comes from
// e2e/assessment-fixture.mjs and e2e/open-work-fixture.mjs.
test.describe.configure({ mode: "serial" });

const { chem } = seed;
const p2 = chem.periods[0];
const node = (file: string, ...args: string[]) => JSON.parse(execFileSync("node", [path.join(__dirname, file), ...args], { encoding: "utf8" }));
const bar = (page: Page) => page.getByTestId("save-bar");
const count = (page: Page) => page.getByTestId("unsaved-count");
const name = (page: Page) => page.getByTestId("assessment-name");
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** Kept on the server (the bar's own pause has passed). */
const keptThen = async (page: Page, change: () => Promise<void>) => {
  const kept = page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes('"lines"'));
  await change();
  await kept;
};

let open = { test: "", assignments: [""] };
let draft = { test: "" };
let work = { handIn: "", assignment: "", resource: "" };
let title = "";
const testUrl = (id: string, tab = "settings") => `/classes/${chem.id}/tests/${id}?tab=${tab}`;

test.beforeAll(({}, info) => {
  title = `Save ${info.project.name}`;
  open = node("assessment-fixture.mjs", chem.id, title, "2", JSON.stringify({ periods: [{ classId: p2.id, opensMinutes: -60, dueMinutes: 60 * 72, release: "on_submit" }] }));
  draft = node("assessment-fixture.mjs", chem.id, `${title} draft`, "1");
  work = node("open-work-fixture.mjs", chem.id, p2.id, title);
});

test.describe("teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("a draft saves by itself; open work waits, says what changed, and saves it all at once", async ({ page }) => {
    await page.goto(testUrl(draft.test));
    await closeTour(page);
    await page.getByLabel("Shuffle questions").uncheck();
    await expect(page.getByTestId("save-status")).toHaveText(/Saved automatically/);
    await expect(bar(page)).toHaveCount(0);

    await page.goto(testUrl(open.test));
    await expect(page.getByTestId("save-status")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await name(page).fill(`${title} renamed`);
    await expect(count(page)).toHaveText("1 unsaved change");
    await page.getByLabel("Shuffle questions").uncheck();
    await expect(count(page)).toHaveText("2 unsaved changes");
    await expect(bar(page)).toContainText("Students see the old version until you save.");
    await expect(bar(page).getByTestId("cancel-changes")).toHaveText("Cancel 2 changes");
    // Put back by hand: that's no change.
    await page.getByLabel("Shuffle questions").check();
    await expect(count(page)).toHaveText("1 unsaved change");
    await page.getByLabel("Shuffle questions").uncheck();

    await bar(page).getByTestId("see-changes").click();
    const list = page.getByTestId("change-list");
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list).toContainText(`Now: ${title} renamed`);
    await expect(list).toContainText("Shuffle questionsWas: OnNow: Off");
    await page.getByTestId("changes-dialog").getByTestId("keep-editing").click();

    // Nothing is out yet.
    const student = await page.context().browser()!.newContext({ storageState: authFile("student") });
    const look = await student.newPage();
    await look.goto(`/tests/${open.assignments[0]}`);
    await expect(look.getByRole("heading", { level: 1 })).toHaveText(title);

    await bar(page).getByTestId("save-changes").click();
    await expect(page.getByTestId("saved-bar")).toContainText(`${p2.label} sees this now.`);
    // Straight on to the next change: this page's own save isn't another window's.
    await page.getByLabel("Shuffle answer choices").uncheck();
    await expect(count(page)).toHaveText("1 unsaved change");
    await bar(page).getByTestId("save-changes").click();
    await expect(page.getByTestId("saved-bar")).toBeVisible();
    await look.reload();
    await expect(look.getByRole("heading", { level: 1 })).toHaveText(`${title} renamed`);
    await student.close();
    await expect(page.getByTestId("saved-bar")).toHaveCount(0, { timeout: 15_000 });
    await page.reload();
    await expect(name(page)).toHaveValue(`${title} renamed`);
    await expect(page.getByLabel("Shuffle questions")).not.toBeChecked();
    await expect(bar(page)).toHaveCount(0);
  });

  test("questions: a new one is tagged and waits; Cancel puts the list back", async ({ page }) => {
    await page.goto(testUrl(open.test, "questions"));
    const items = page.getByTestId("panel-questions").getByRole("listitem").filter({ hasText: /Question \d|How many grams/ });
    await expect(items).toHaveCount(2);
    const write = page.getByTestId("write-question");
    await writeNew(page);
    const ask = async (prompt: string) => {
      await write.getByLabel("Question", { exact: true }).fill(prompt);
      for (const letter of ["A", "B", "C", "D"]) await write.getByLabel(`Choice ${letter}`, { exact: true }).fill(`${letter} grams`);
      await write.getByLabel("Choice B is correct").check();
      await write.getByRole("button", { name: /^Add to (quiz|test)$/ }).click();
    };
    await ask("How many grams is that?");
    const added = page.getByRole("listitem").filter({ hasText: "How many grams is that?" }).first();
    await expect(added.getByTestId("change-tag")).toHaveText("New");
    await expect(count(page)).toHaveText("1 unsaved change");
    await bar(page).getByTestId("cancel-changes").click();
    await expect(page.getByTestId("cancel-dialog")).toContainText("The assessment goes back to what students see now.");
    await page.getByTestId("cancel-yes").click();
    await expect(bar(page)).toHaveCount(0);
    await expect(items).toHaveCount(2);

    await writeNew(page);
    await ask("How many grams is this?");
    await expect(count(page)).toHaveText("1 unsaved change");
    await bar(page).getByTestId("save-changes").click();
    await expect(page.getByTestId("saved-bar")).toBeVisible();
    await page.reload();
    await expect(items).toHaveCount(3);
    await expect(page.getByTestId("change-tag")).toHaveCount(0);
  });

  test("leaving asks: a link, then Back; Keep editing stays, Cancel and Save go on", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/units`);
    await page.getByRole("button", { name: `${title} unit`, exact: true }).click();
    await page.getByRole("link", { name: `${title} renamed` }).first().click();
    await page.getByTestId("tab-settings").click();
    await page.getByLabel("Shuffle questions").check();
    const units = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").nth(1);
    const leave = page.getByTestId("leave-dialog");
    await units.click();
    await expect(leave).toContainText("Save your 1 change?");
    await leave.getByTestId("keep-editing").click();
    await expect(leave).toHaveCount(0);
    await expect(page.getByLabel("Shuffle questions")).toBeChecked();

    await page.goBack();
    await expect(leave).toBeVisible();
    await expect(page).toHaveURL(/\/tests\//);
    await leave.getByTestId("leave-cancel").click();
    await page.getByTestId("cancel-yes").click();
    await expect(page).toHaveURL(/\/units/);

    await page.goto(testUrl(open.test));
    await expect(page.getByLabel("Shuffle questions")).not.toBeChecked();
    await page.getByLabel("Shuffle questions").check();
    await units.click();
    await leave.getByTestId("save-changes").click();
    await expect(page).toHaveURL(/\/units/);
    await page.goto(testUrl(open.test));
    await expect(page.getByLabel("Shuffle questions")).toBeChecked();
  });

  test("a closed browser keeps them; another window's change is noticed before saving over it", async ({ page, context }) => {
    await page.goto(testUrl(open.test));
    await expect(name(page)).toBeEditable();
    await keptThen(page, () => name(page).fill(`${title} kept`));
    await page.close();

    const back = await context.newPage();
    await back.goto(testUrl(open.test));
    await expect(count(back)).toHaveText("1 unsaved change from earlier today");
    await expect(bar(back)).toContainText("Your browser closed before you saved, so we kept it.");
    await expect(name(back)).toHaveValue(`${title} kept`);

    // Another computer (its own waiting changes are the same teacher's, so it cancels these first there).
    execFileSync("node", ["-e", `
      import('./e2e/local-supabase.mjs').then(async ({ localSupabase }) => {
        process.env.DATABASE_URL = localSupabase().dbUrl;
        const { Session } = await import('./supabase/tests/lib/db.mjs');
        const s = await Session.open('e2e-other-window');
        const [{ teacher_id }] = await s.owner('select teacher_id from public.assessments where id = $1', ['${open.test}']);
        await s.as(teacher_id, 'select public.save_assessment_settings($1, $2::jsonb)', ['${open.test}', JSON.stringify({ time_limit_minutes: 33 })]);
        await s.close();
      });`], { cwd: path.join(__dirname, "..") });
    await bar(back).getByTestId("save-changes").click();
    const newer = back.getByTestId("newer-dialog");
    await expect(newer).toContainText("Another window saved a change to this assessment");
    await newer.getByTestId("save-anyway").click();
    await expect(back.getByTestId("saved-bar")).toBeVisible();
    await back.reload();
    await expect(name(back)).toHaveValue(`${title} kept`);
    await expect(back.getByTestId("time-limit")).toHaveValue("33");
    await expect(bar(back)).toHaveCount(0);
  });

  test("canceled changes are gone for good: a reload at once doesn't offer them again", async ({ page }) => {
    // Every request to keep or clear the copy takes a while, as on a slow connection.
    const slow = 1_500;
    const actions = (url: URL) => url.pathname.endsWith(`/tests/${open.test}`);
    await page.route(actions, async (route) => {
      if (route.request().method() === "POST") await new Promise((go) => setTimeout(go, slow));
      await route.continue().catch(() => {});
    });
    const yes = page.getByTestId("cancel-yes");
    const shuffle = page.getByLabel("Shuffle questions");
    await page.goto(testUrl(open.test));
    await expect(shuffle).toBeChecked();

    // Canceled on the page.
    await keptThen(page, () => shuffle.uncheck());
    await bar(page).getByTestId("cancel-changes").click();
    await yes.click();
    await expect(yes).toHaveText("Canceling…");
    await expect(yes).toBeDisabled();
    await expect(bar(page)).toHaveCount(0);
    await page.reload();
    await expect(shuffle).toBeChecked();
    await expect(bar(page)).toHaveCount(0);

    // Canceled while the copy is still on its way there.
    const sent = page.waitForRequest((r) => r.method() === "POST" && (r.postData() ?? "").includes('"lines"'));
    await shuffle.uncheck();
    await sent;
    await bar(page).getByTestId("cancel-changes").click();
    await yes.click();
    await expect(bar(page)).toHaveCount(0);
    await page.reload();
    await expect(shuffle).toBeChecked();
    await expect(bar(page)).toHaveCount(0);

    // Canceled on the way out, then opened again by its address.
    await keptThen(page, () => shuffle.uncheck());
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").nth(1).click();
    await page.getByTestId("leave-cancel").click();
    await yes.click();
    await expect(page).toHaveURL(/\/units/);
    await page.goto(testUrl(open.test));
    await expect(shuffle).toBeChecked();
    await expect(bar(page)).toHaveCount(0);

    // No connection: nothing looks canceled that could come back.
    await keptThen(page, () => shuffle.uncheck());
    await page.unroute(actions);
    await page.route(actions, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await bar(page).getByTestId("cancel-changes").click();
    await yes.click();
    await expect(page.getByTestId("cancel-problem")).toContainText("nothing was canceled");
    await expect(count(page)).toHaveText("1 unsaved change");
    await page.unroute(actions);
    await yes.click();
    await expect(bar(page)).toHaveCount(0);
    await page.reload();
    await expect(shuffle).toBeChecked();
    await expect(bar(page)).toHaveCount(0);
  });

  test("kept changes that are canceled don't come back with the browser's Back button", async ({ page, context }) => {
    await page.goto(testUrl(open.test));
    await keptThen(page, () => page.getByLabel("Shuffle questions").uncheck());
    await page.close();
    const back = await context.newPage();
    await back.goto(testUrl(open.test));
    await expect(count(back)).toContainText("1 unsaved change from");
    await bar(back).getByTestId("cancel-changes").click();
    await back.getByTestId("cancel-yes").click();
    await expect(bar(back)).toHaveCount(0);
    await back.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").nth(1).click();
    await expect(back).toHaveURL(/\/units/);
    await back.goBack();
    await expect(back).toHaveURL(/\/tests\//);
    await expect(back.getByLabel("Shuffle questions")).toBeChecked();
    await expect(bar(back)).toHaveCount(0);
  });

  test("on a phone the bar fits, covers nothing at the end of the page, and is one line while typing", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(testUrl(open.test));
    await page.getByLabel("Shuffle questions").uncheck();
    await expect(bar(page)).toBeVisible();
    await noSideways(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const next = await page.getByTestId("panel-settings").boundingBox();
    const at = (await bar(page).boundingBox())!;
    expect(next!.y + next!.height).toBeLessThanOrEqual(at.y + 1);
    await name(page).focus();
    await expect(bar(page)).toHaveAttribute("data-typing", "true");
    await expect(bar(page).getByTestId("see-changes")).toBeHidden();
    await expect(bar(page).getByTestId("save-changes")).toBeVisible();
    expect((await bar(page).boundingBox())!.height).toBeLessThan(80);
    await name(page).blur();
    await bar(page).getByTestId("cancel-changes").click();
    await page.getByTestId("cancel-yes").click();
    await expect(bar(page)).toHaveCount(0);
  });
});

test("a student reading, and one partway through a hand-in, are told when the teacher saves", async ({ browser }) => {
  const teacher = await browser.newContext({ storageState: authFile("teacher") });
  const student = await browser.newContext({ storageState: authFile("student") });
  const edit = await teacher.newPage();
  const look = await student.newPage();
  const notice = look.getByTestId("work-updated");

  await look.goto(`/resources/${work.resource}`);
  await expect(look.getByTestId("resource-text")).toContainText("A mole is a number of particles.");
  await edit.goto(`/classes/${chem.id}/resources/${work.resource}`);
  await closeTour(edit);
  const box = edit.getByTestId("resource-editor-box");
  await expect(box).toBeEditable();
  await box.click();
  await edit.keyboard.press("ControlOrMeta+End");
  await edit.keyboard.type(" About 6.022e23 of them.");
  await expect(count(edit)).toHaveText("1 unsaved change");
  await look.waitForTimeout(2_100);
  await look.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notice).toHaveCount(0);
  await bar(edit).getByTestId("save-changes").click();
  await expect(edit.getByTestId("saved-bar")).toContainText("Students in every period see this now.");
  await look.waitForTimeout(2_100);
  await look.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notice).toContainText("Your teacher updated this reading");
  await expect(look.getByTestId("resource-text")).not.toContainText("of them");
  await look.getByTestId("show-new-version").click();
  await expect(look.getByTestId("resource-text")).toContainText("of them");
  await expect(notice).toHaveCount(0);

  await look.goto(`/hand-ins/${work.assignment}`);
  await expect(look.getByTestId("hand-in-instructions")).toContainText("Do problems 1 to 6.");
  await edit.goto(`/classes/${chem.id}/hand-ins/${work.handIn}?tab=instructions`);
  const words = edit.getByTestId("hand-in-instructions").locator("[contenteditable]");
  await expect(words).toBeEditable();
  await words.click();
  await edit.keyboard.press("ControlOrMeta+End");
  await edit.keyboard.type(" Skip problem 4.");
  await bar(edit).getByTestId("save-changes").click();
  await expect(edit.getByTestId("saved-bar")).toContainText(`${p2.label} sees this now.`);
  await look.waitForTimeout(2_100);
  await look.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notice).toContainText("The instructions changed.");
  await expect(look.getByTestId("hand-in-instructions")).toContainText("Skip problem 4.");
  await notice.getByTestId("see-what-changed").click();
  await expect(look.getByTestId("what-changed")).toContainText("Was: Do problems 1 to 6.");
  await look.getByTestId("what-changed").getByRole("button", { name: "Got it" }).click();
  await expect(notice).toHaveCount(0);
  await look.reload();
  await expect(look.getByTestId("hand-in-instructions")).toContainText("Skip problem 4.");
  await expect(notice).toHaveCount(0);
  await teacher.close();
  await student.close();
});
