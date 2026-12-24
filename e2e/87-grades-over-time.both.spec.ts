import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seed } from "./seed-data";

// Grades over time (docs/grades-page-design.md §4a): every class on one graph
// for a student, one class on its Grades tab, and the same behind a link on an
// observer's Home. The classes: e2e/grades-page-fixture.mjs, with "classes".
type Made = { kim: string; jo: string; lee: string; teacher: string; kimId: string; samId: string; courseId: string; spanishId: string };
let made: Made;
test.beforeAll(() => {
  test.setTimeout(90_000);
  made = JSON.parse(execFileSync("node", ["e2e/grades-page-fixture.mjs", seed.password, "classes"], { encoding: "utf8" }));
});

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await closeTour(page);
}
const graph = (page: Page) => page.getByTestId("grades-over-time").filter({ visible: true });
const row = (page: Page, name: string) => graph(page).getByTestId("graph-row").filter({ has: page.getByText(name, { exact: true }) });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png`, fullPage: true });
};
/** At phone width nothing goes off the side. */
async function onPhone(page: Page, name: string) {
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, `${name}-phone`);
  await page.setViewportSize(was);
}

test("a student: one class on its Grades tab, then every class on one graph", async ({ page }) => {
  await signIn(page, made.kim);
  await page.goto(`/classes/${made.spanishId}/grades`);
  await settled(page);
  await expect(graph(page).getByRole("heading", { name: "Grade over time" })).toBeVisible();
  await expect(graph(page).getByTestId("graph-summary")).toContainText(/^Down 3% since .+, from 90% to 87%\.$/);
  // The line ends on the real grade.
  await expect(graph(page).getByTestId("graph-label")).toHaveText((await page.getByTestId("class-grade-number").innerText()).trim());
  await expect(graph(page).getByRole("group", { name: "Classes to show" })).toHaveCount(0);
  await shot(page, "class");
  await onPhone(page, "class");

  await graph(page).getByRole("link", { name: "See all my classes on one graph" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My grades over time" })).toBeVisible();
  await settled(page);
  await expect(page.getByRole("link", { name: "← Spanish 2 grades" })).toHaveAttribute("href", `/classes/${made.spanishId}/grades`);
  await expect(graph(page).getByTestId("graph-row")).toHaveCount(3);
  await expect(graph(page).locator("[data-line]")).toHaveCount(2);
  await expect(row(page, "Art")).toContainText("3 scores so far. The line starts at 5.");
  await expect(graph(page).getByRole("button", { name: "Health: no grade yet" })).toBeDisabled();
  await expect(graph(page)).toContainText("Fewer than 5 scores. Big jumps are normal here");
  await expect(page.locator("main").filter({ visible: true })).not.toContainText(/master|NaN|undefined/i);
  await shot(page, "all");
  await onPhone(page, "all");
});

test("a student: pick classes, dates and a day", async ({ page }) => {
  await signIn(page, made.kim);
  await page.goto("/grades-over-time");
  await settled(page);
  await expect(page.getByRole("link", { name: "← Home" })).toBeVisible();
  // Only one class, and back.
  await row(page, "Spanish 2").getByRole("button", { name: "Show only Spanish 2" }).filter({ visible: true }).click();
  await expect(graph(page).getByTestId("graph-row")).toHaveCount(1);
  await expect(graph(page).getByRole("button", { name: "Spanish 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(graph(page).getByRole("button", { name: "Art", exact: true })).toHaveAttribute("aria-pressed", "false");

  // Step back through what moved it, from the keyboard.
  const earlier = graph(page).getByRole("button", { name: "Earlier change" });
  const later = graph(page).getByRole("button", { name: "Later change" });
  await expect(later).toBeDisabled();
  await earlier.focus();
  await page.keyboard.press("Enter");
  await expect(graph(page).getByTestId("graph-day")).toContainText("Spanish 2, up 2%");
  await expect(row(page, "Spanish 2")).toContainText("The teacher changed Quiz 6: now 72 of 100");
  await earlier.click();
  await expect(row(page, "Spanish 2")).toContainText("Quiz 6, 60 of 100, entered by the teacher");
  await expect(row(page, "Spanish 2")).toContainText("Down 5%");
  await later.click();
  await expect(row(page, "Spanish 2")).toContainText("now 72 of 100");
  await graph(page).getByRole("button", { name: "Back to the latest" }).click();
  await expect(graph(page).getByTestId("graph-day")).toContainText(/^Now, /);

  // Pointing at the graph picks the nearest change.
  const plot = graph(page).getByTestId("grade-plot");
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width - 2, y: 40 } });
  await expect(graph(page).getByTestId("graph-day")).toContainText("Spanish 2, up 2%");
  await shot(page, "day");

  await graph(page).getByRole("button", { name: "Show all classes" }).click();
  await expect(graph(page).getByTestId("graph-row")).toHaveCount(3);
  await graph(page).getByRole("button", { name: "Last 2 weeks" }).click();
  await graph(page).getByRole("button", { name: "See every change as a list" }).click();
  const changes = graph(page).getByTestId("graph-changes");
  await expect(changes).toContainText("Quiz 6, 60 of 100, entered by the teacher");
  await expect(changes).not.toContainText("Quiz 5");
  await shot(page, "list");
  await onPhone(page, "list");

  await graph(page).getByRole("button", { name: "Pick dates" }).click();
  const day = (ago: number) => {
    const d = new Date(Date.now() - ago * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  await graph(page).getByLabel("From", { exact: true }).fill(day(5));
  await graph(page).getByLabel("To", { exact: true }).fill(day(8));
  await expect(graph(page).getByRole("alert").filter({ hasText: "before the “To” date" })).toBeVisible();
  await graph(page).getByLabel("From", { exact: true }).fill(day(41));
  await expect(graph(page).getByText("before the “To” date")).toHaveCount(0);
  await expect(row(page, "Spanish 2")).toContainText("85%");

  // Every class hidden says what to do.
  for (const name of ["Spanish 2", "Art"]) await graph(page).getByRole("button", { name, exact: true }).click();
  await graph(page).getByRole("button", { name: /^Honors Chemistry/ }).click();
  await expect(graph(page)).toContainText("Every class is hidden. Pick a class above to see its line.");
});

test("an observer opens on Home, and the graph is one link away with a way back", async ({ page }) => {
  await signIn(page, made.jo);
  await page.goto("/");
  const home = page.getByTestId("observer-home").filter({ visible: true });
  await expect(home.getByRole("heading", { level: 1 })).toHaveText("Kim Park");
  await expect(home.getByTestId("grades-over-time")).toHaveCount(0);
  await shot(page, "home");
  await home.getByRole("link", { name: "See Kim’s grades over time" }).click();
  await expect(page).toHaveURL(new RegExp(`/family/${made.kimId}/grades$`));
  await settled(page);
  await expect(page.getByRole("heading", { level: 1, name: "Kim’s grades over time" })).toBeVisible();
  await expect(row(page, "Spanish 2")).toContainText("87%");
  await expect(graph(page)).not.toContainText(/\byour?\b/i);
  await shot(page, "observer");
  await onPhone(page, "observer");
  // The other student's, never mixed in.
  await page.getByTestId("student-strip").filter({ visible: true }).getByRole("link", { name: /Sam Park/ }).click();
  await expect(page).toHaveURL(new RegExp(`/family/${made.samId}/grades$`));
  await expect(page.getByRole("heading", { level: 1, name: "Sam’s grades over time" })).toBeVisible();
  await expect(graph(page)).not.toContainText("Spanish 2");
  await page.getByRole("link", { name: "← Sam Park" }).click();
  await expect(home.getByRole("heading", { level: 1 })).toHaveText("Sam Park");

  // From a class's Grades tab too.
  await page.goto(`/family/${made.kimId}/classes/${made.spanishId}/grades`);
  await settled(page);
  await expect(graph(page).getByRole("link", { name: "See all of Kim’s classes on one graph" })).toHaveAttribute("href", `/family/${made.kimId}/grades`);
});

test("nobody else: an observer of one student, and a teacher", async ({ page }) => {
  await signIn(page, made.lee);
  await page.goto(`/family/${made.samId}/grades`);
  await expect(page.getByRole("heading", { name: "This page could not be found" })).toBeVisible();
  await signIn(page, made.teacher);
  await page.goto("/grades-over-time");
  await expect(page.getByText("You aren’t in any classes right now.")).toBeVisible();
});
