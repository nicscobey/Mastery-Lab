import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { runOutOfTime, seedNumberClass, type NumberClass } from "./number-seed";
import { authFile, seed } from "./seed-data";

// The connection drops for a moment, or the server doesn't answer, while a
// student works (docs/review/quiz-saving.md): every answer still saves, Submit
// never hands in with one missing and never hangs, and practice keeps its
// place. Chromium: quizzes run full screen.

const quiz: Record<string, NumberClass> = {};

/** A quiz of their own, started. */
async function start(page: Page, label: string) {
  const c = (quiz[label] = await seedNumberClass(`lost85-${label}`, { quiz: true, graded: true }));
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.studentEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`/tests/${c.periodQuizId}`);
  await page.getByRole("main").getByTestId("start-test").click();
  await expect(question(page, "Which unit")).toBeVisible();
}
const question = (page: Page, text: string) => page.getByRole("main").getByTestId("test-question").filter({ hasText: text });
const pick = (page: Page, text: string) => question(page, "Which unit").locator("label", { hasText: text }).getByRole("radio").check();
const paperDone = (page: Page) => question(page, "Draw the particles").getByLabel("I did this one").check();
const status = (page: Page) => page.getByRole("main").getByTestId("save-status");
async function submit(page: Page) {
  await page.getByRole("main").getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByRole("main").getByRole("button", { name: "Submit now" }).click();
}
const isSaving = (url: URL, method: string) => method === "POST" && (url.pathname === "/api/test-sitting" || url.pathname.startsWith("/tests/"));

test.setTimeout(120_000);

test("1. a quiz: the connection drops for a moment, and that answer and the next ones save", async ({ page }) => {
  await start(page, "drop");
  await page.context().setOffline(true);
  await pick(page, "L/mol");
  await page.waitForTimeout(1500);
  await expect(status(page)).toContainText("Saving…");
  await page.context().setOffline(false);
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered", { timeout: 15_000 });
  await paperDone(page);
  await expect(status(page)).toHaveText("Saved · 2 of 4 answered");
  await page.reload();
  await page.getByRole("main").getByTestId("enter-fullscreen").click();
  await expect(status(page)).toHaveText("Saved · 2 of 4 answered");
  await submit(page);
  await expect(page.getByTestId("test-done")).toBeVisible();
});

test("2. a quiz: a server that fails, and one that never answers: tried again until it's saved", async ({ page }) => {
  await start(page, "stall");
  let sent = 0;
  await page.route(
    () => true,
    async (route) => {
      const r = route.request();
      if (!isSaving(new URL(r.url()), r.method())) return route.fallback();
      sent++;
      if (sent === 1) return route.fulfill({ status: 504, contentType: "text/plain", body: "FUNCTION_INVOCATION_TIMEOUT" });
      if (sent === 2) return; // never answered
      return route.fallback();
    },
  );
  await pick(page, "L/mol");
  // Changed while the first one waits: the newest is what's saved.
  await expect.poll(() => sent, { timeout: 10_000 }).toBe(2);
  await pick(page, "mol/L");
  await expect(page.getByTestId("save-failing")).toBeVisible({ timeout: 20_000 });
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered", { timeout: 40_000 });
  await expect(page.getByTestId("save-failing")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.reload();
  await page.getByRole("main").getByTestId("enter-fullscreen").click();
  await expect(question(page, "Which unit").locator("label", { hasText: "mol/L" }).getByRole("radio")).toBeChecked();
});

test("3. Submit with an answer that hasn't saved: it says so, hands nothing in, and the next Submit has it", async ({ page }) => {
  await start(page, "submit");
  await paperDone(page);
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered");
  await page.context().setOffline(true);
  await pick(page, "mol/L");
  await submit(page);
  await expect(page.getByRole("main")).toContainText("Not submitted yet: your last answers haven’t saved.");
  await expect(page.getByTestId("test-done")).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(status(page)).toHaveText("Saved · 2 of 4 answered", { timeout: 15_000 });

  // Everything saved, and the connection drops just as Submit is pressed.
  await page.context().setOffline(true);
  await submit(page);
  await expect(page.getByRole("main")).toContainText("Couldn't reach STEMwise. Check your connection, then try again.");
  await page.context().setOffline(false);
  await submit(page);
  await expect(page.getByTestId("test-done")).toBeVisible();
});

test("5. time runs out while the connection is down: the last page says which answer may not have saved; closing before that asks", async ({ page }) => {
  await start(page, "late");
  await paperDone(page);
  await expect(status(page)).toHaveText("Saved · 1 of 4 answered");
  await page.context().setOffline(true);
  await pick(page, "mol/L");
  const number = (await question(page, "Which unit").getByRole("heading").innerText()).match(/\d+/)![0];
  await expect(page.getByTestId("save-failing")).toBeVisible({ timeout: 20_000 });
  const asked = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();

  await runOutOfTime(quiz.late.periodQuizId!);
  await page.context().setOffline(false);
  await expect(page.getByTestId("test-done")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("late-answers")).toContainText(`Your last answer to question ${number} may not have saved`);
});

test.describe("practice", () => {
  test.use({ storageState: authFile("student") });
  test("4. practice: the connection drops on Check, and the card and the answer stay", async ({ page }) => {
    await page.goto(`/assignments/${seed.alg.practice.inversePractice}`);
    await page.getByRole("button", { name: /^(Start|Continue) practice/ }).click();
    await expect(page).toHaveURL(/\/attempts\//);
    await closeTour(page);
    await page.getByRole("button", { name: "Start run" }).click();
    const check = page.getByRole("button", { name: "Check answer" });
    const choice = page.getByTestId("practice-area").locator("fieldset label").first();
    await expect(check).toBeVisible();
    await choice.click();
    await page.context().setOffline(true);
    await check.click();
    await expect(page.getByTestId("practice-area")).toContainText("Couldn't reach STEMwise. Check your connection, then try again.");
    await expect(choice.getByRole("radio")).toBeChecked();
    await page.context().setOffline(false);
    await check.click();
    const next = page.getByRole("button", { name: /^Next/ });
    await expect(next).toBeVisible();

    // The answer gets through, and only the reply is lost: it counts once, and practice goes on.
    await next.click();
    await expect(check).toBeVisible();
    await choice.click();
    let lost = false;
    await page.route(
      () => true,
      async (route) => {
        if (lost || !route.request().headers()["next-action"]) return route.fallback();
        lost = true;
        await route.fetch();
        await route.abort();
      },
    );
    await check.click();
    await expect(page.getByTestId("practice-area")).toContainText("Couldn't reach STEMwise.");
    await check.click();
    await expect(page.getByTestId("practice-area")).not.toContainText("Couldn't reach STEMwise.");
    await expect(choice.getByRole("radio")).not.toBeChecked();
    await expect(check).toBeVisible();
  });
});

// The editor's code is fetched when it's first shown (app/ui/editor/full-editor-later.tsx).
test.describe("a teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("the text editor opens after a drop, and one that can't be fetched leaves the rest of the page", async ({ page }) => {
    const open = async () => {
      await page.goto(`/classes/${seed.chem.id}/units`);
      await closeTour(page);
      await page.waitForLoadState("networkidle");
      await page.route("**/_next/static/**", (route) => route.abort());
      await page.getByLabel(/^Options for /).first().click();
      await page.getByRole("menuitem", { name: /(Write|Edit) an overview|Edit overview/ }).click();
      await expect(page.getByTestId("unit-overview-editor")).toContainText("Loading…");
    };
    const editor = page.getByTestId("unit-overview-editor");
    await open();
    await page.unroute("**/_next/static/**");
    await expect(page.getByTestId("unit-overview-box-box")).toBeVisible({ timeout: 15_000 });

    await open();
    await expect(editor.getByRole("alert")).toContainText("The editor didn't load.", { timeout: 30_000 });
    await expect(page.getByLabel(/^Options for /).first()).toBeVisible();
    await page.unroute("**/_next/static/**");
  });
});
