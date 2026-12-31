import { expect, type BrowserContext, type Page } from "@playwright/test";

/** A unit on the Units tab: a region named by its heading. */
export const unit = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });

/** The unit the Unit box at the top of a thing's own page shows (app/ui/unit-choice.tsx). */
export const unitChosen = (page: Page) => page.getByTestId("unit-box").filter({ visible: true }).locator("option:checked");

/** A thing's row on the Materials tab. */
export const material = (page: Page, title: string) =>
  page.getByTestId("material").filter({ visible: true }).filter({ has: page.getByRole("rowheader", { name: title }) });

/** Skill names in a unit, in order. */
export const skillsIn = (page: Page, title: string) =>
  unit(page, title).locator('a[href*="/skills/"]:not([href*="/skills/new"])');

/** Practice titles in a unit, in order. */
export const practiceIn = (page: Page, title: string) =>
  unit(page, title).locator('li a[href*="/practice/"]:not([href*="/practice/new"])');

/** A Card on a page, found by its heading. */
export const card = (page: Page, heading: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: heading }) });

/** The site's own "Are you sure?" pop-up is open: checks its words, then presses its button. */
export async function acceptConfirm(page: Page, message?: string | RegExp) {
  await answerConfirm(page, "confirm-yes", message);
}

/** The same, but presses Cancel. */
export async function cancelConfirm(page: Page, message?: string | RegExp) {
  await answerConfirm(page, "confirm-cancel", message);
}

async function answerConfirm(page: Page, button: string, message?: string | RegExp) {
  const popUp = page.getByTestId("confirm");
  await expect(popUp).toBeVisible();
  if (message !== undefined) await expect(popUp.getByTestId("confirm-message")).toHaveAttribute("data-message", message);
  await popUp.getByTestId(button).click();
  await expect(popUp).toHaveCount(0);
}

/** Work students can open: its changes wait in the bar until this (app/ui/save-changes.tsx). */
export async function saveChanges(page: Page) {
  // The save's answer brings the new page with it (docs/review/live-site-fixes-2.md): wait for all of it.
  const answer = page.waitForResponse((r) => r.request().method() === "POST" && "next-action" in r.request().headers());
  await page.getByTestId("save-bar").getByTestId("save-changes").click();
  await (await answer).finished();
  await expect(page.getByTestId("saved-bar")).toBeVisible();
}

/** Opens a unit's ⋯ menu and picks an item. */
export async function unitMenu(page: Page, title: string, item: string) {
  await page.getByLabel(`Options for ${title}`, { exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/** Closes the guided tour if it opens (it can cover the page on first visits). */
export async function closeTour(page: Page) {
  const gotIt = page.getByTestId("tour-got-it");
  await gotIt.waitFor({ timeout: 5_000 }).catch(() => {});
  // A step can wait for its target to appear (student Home's lists are drawn
  // after hydration), so the tour is only closed once it stays gone.
  for (;;) {
    while (await gotIt.isVisible()) {
      await gotIt.click();
      await page.waitForTimeout(300);
    }
    const back = await gotIt.waitFor({ timeout: 1_500 }).then(() => true, () => false);
    if (!back) return;
  }
}

/** Dates show after hydration; wait until no placeholders remain. */
export async function settled(page: Page) {
  await expect(page.locator("time[data-waiting]")).toHaveCount(0);
}

/** The grader has drawn the work: typing in the very moment its boxes turn on can be lost in WebKit. */
export async function graderDrawn(page: Page) {
  await expect(page.getByTestId("grader-page").first()).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

/** A period's row in an assessment's "Periods & results" table (shown once it's assigned). */
export const resultsRow = (page: Page, label: string) => page.getByTestId("results-row").filter({ hasText: label });

/** Picks from a row's "Move to…" menu, whose units are filled in when it gets the focus (units-board.tsx). */
export async function moveTo(page: Page, menu: string, unitTitle: string) {
  const select = page.getByLabel(menu);
  await expect(select).toBeEnabled(); // off until the page is ready, and what's off can't take the focus
  await select.focus();
  await select.selectOption({ label: unitTitle });
}

/** The question editor: opens "Answer type" and picks a kind ("number", "blanks"…). */
export async function chooseKind(page: Page, kind: string) {
  await page.getByTestId("answer-type").filter({ visible: true }).click();
  await page.getByTestId(`answer-type-${kind}`).filter({ visible: true }).click();
}

/** An assessment's Questions tab: "+ Add question", then a kind to write. */
export async function writeNew(page: Page, kind = "choice") {
  await page.getByTestId("add-question").click();
  await page.getByTestId(`answer-type-${kind}`).click();
}

/**
 * Opens the page with its code there, but not started until `ready` is called.
 * Holding the files back instead shows nothing in Safari's engine: it doesn't
 * draw a page with little text on it while any of its code is on its way.
 */
export async function slowly(page: Page, path: string) {
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    const response = await route.fetch();
    const code = (await response.text()).replaceAll("document.currentScript", "script");
    await route.fulfill({ response, body: `(self.lateCode ??= []).push([document.currentScript, function (script) {${code}\n}]);` });
  });
  await page.goto(path, { waitUntil: "commit" });
  return () =>
    page.evaluate(() => {
      type Late = [HTMLScriptElement | null, (script: HTMLScriptElement | null) => void];
      const run = ([script, code]: Late) => code.call(self, script);
      const all = self as unknown as { lateCode: { push: (late: Late) => void } };
      const waiting = (all.lateCode ?? []) as unknown as Late[];
      all.lateCode = { push: run };
      waiting.forEach(run);
    });
}

/** The sign-in is due to be renewed: the next thing the page sends renews it. */
export async function renewalDue(context: BrowserContext) {
  const kept = (await context.cookies()).filter((c) => /^sb-.*auth-token/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name));
  const signIn = JSON.parse(Buffer.from(kept.map((c) => c.value).join("").replace(/^base64-/, ""), "base64url").toString());
  signIn.expires_at = Math.floor(Date.now() / 1000) - 60;
  const value = `base64-${Buffer.from(JSON.stringify(signIn)).toString("base64url")}`;
  const size = Math.max(...kept.map((c) => c.value.length));
  await context.addCookies(kept.map((c, i) => ({ ...c, value: value.slice(i * size, i === kept.length - 1 ? undefined : (i + 1) * size) })));
}
