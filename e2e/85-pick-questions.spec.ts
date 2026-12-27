import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { authFile, seed } from "./seed-data";

// "Pick from a skill" and "Random from a skill" read a skill's questions when
// it's chosen (docs/review/lighter-quiz-page.md). The page has only its own
// questions, so what was picked keeps its words while a change waits, and
// after a closed browser. A read that fails says so, with a way to try again.
test.describe.configure({ mode: "serial" });
test.use({ storageState: authFile("teacher") });

const { chem } = seed;
const quiz = (title: string, periods: object[]): string =>
  JSON.parse(execFileSync("node", [path.join(__dirname, "assessment-fixture.mjs"), chem.id, title, "1", JSON.stringify({ periods })], { encoding: "utf8" })).test;
const url = (id: string) => `/classes/${chem.id}/tests/${id}?tab=questions`;
const rows = (page: Page) => page.getByTestId("test-item");
const skill = (page: Page) => page.getByLabel("Skill", { exact: true });
async function from(page: Page, button: "Pick from a skill" | "Random from a skill") {
  await page.getByTestId("add-question").click();
  await page.getByRole("button", { name: button }).click();
}

test("open work: a picked question and a random block keep their words while they wait, after a closed browser, and once saved", async ({ page, context }) => {
  const id = quiz("Pick open", [{ classId: chem.periods[0].id, opensMinutes: -60, dueMinutes: 600, release: "on_submit" }]);
  await page.goto(url(id));
  await closeTour(page);
  await from(page, "Pick from a skill");
  await skill(page).selectOption({ label: "Mole conversions" });
  const first = page.getByTestId("pick-questions").getByRole("listitem").first();
  const words = (await first.locator("span.line-clamp-2").innerText()).trim();
  await first.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Add 1 question" }).click();
  const picked = rows(page).filter({ hasText: words });
  await expect(picked).toContainText("Mole conversions");

  await from(page, "Random from a skill");
  await skill(page).selectOption({ label: "Molar mass" });
  await page.getByLabel("How many").fill("3");
  const kept = page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes('"lines"') && (r.request().postData() ?? "").includes("random"));
  await page.getByRole("button", { name: "Add random block" }).click();
  const random = rows(page).filter({ hasText: "3 random from Molar mass" });
  await expect(random).toContainText(/drawn from \d+ questions/);
  const drawn = await random.innerText();
  await expect(page.getByTestId("random-block-problem")).toHaveCount(0);
  await kept;
  await page.close();

  const back = await context.newPage();
  await back.goto(url(id));
  await expect(back.getByTestId("save-bar")).toContainText("Your browser closed before you saved, so we kept them.");
  await expect(rows(back)).toHaveCount(3);
  await expect(rows(back).filter({ hasText: words })).toContainText("Mole conversions");
  await expect(rows(back).filter({ hasText: "3 random from Molar mass" })).toContainText(/drawn from \d+ questions/.exec(drawn)![0]);
  await expect(back.getByTestId("random-block-problem")).toHaveCount(0);
  await back.getByTestId("save-changes").click();
  await expect(back.getByTestId("saved-bar")).toBeVisible();
  await back.reload();
  await expect(rows(back)).toHaveCount(3);
  await expect(rows(back).filter({ hasText: words })).toBeVisible();
  await expect(back.getByTestId("random-block-problem")).toHaveCount(0);
});

test("the connection drops as a skill is chosen: it says so, and Try again brings the questions", async ({ page }) => {
  await page.goto(url(quiz("Pick drop", [])));
  await closeTour(page);
  for (const button of ["Pick from a skill", "Random from a skill"] as const) {
    await from(page, button);
    await page.context().setOffline(true);
    await skill(page).selectOption({ label: "Mole conversions" });
    const box = page.getByTestId(button === "Pick from a skill" ? "pick-questions" : "random-questions");
    await expect(box.getByRole("alert")).toContainText("Couldn’t reach STEMwise.");
    await expect(box).not.toContainText("no active questions");
    await expect(box).not.toContainText("to draw from");
    await page.context().setOffline(false);
    await box.getByRole("button", { name: "Try again" }).click();
    if (button === "Pick from a skill") await expect(box.getByRole("checkbox").first()).toBeVisible();
    else await expect(box).toContainText(/\d+ questions to draw from/);
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
  }
});

test("a slow list doesn't hold up saving; signed out in another tab, it says so", async ({ page }) => {
  await page.goto(url(quiz("Pick slow", [])));
  await closeTour(page);
  let answer = () => {};
  const until = new Promise<void>((done) => (answer = done));
  await page.route("**/api/skill-questions?*", async (route) => {
    await until;
    await route.continue();
  });
  await from(page, "Pick from a skill");
  await skill(page).selectOption({ label: "Mole conversions" });
  await expect(page.getByTestId("pick-questions")).toContainText("Loading…");
  await page.keyboard.press("Escape");
  // Saved while the list is still on its way.
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && "next-action" in r.request().headers());
  await rows(page).first().getByRole("button", { name: /^Remove / }).click();
  await expect(rows(page)).toHaveCount(0);
  await saved;
  answer();

  await page.context().clearCookies();
  await from(page, "Pick from a skill");
  await skill(page).selectOption({ label: "Mole conversions" });
  await expect(page.getByTestId("pick-questions").getByRole("alert")).toContainText("You've been signed out. Sign in again, then try again.");
});
