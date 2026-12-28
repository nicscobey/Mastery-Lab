import { expect, test, type Page } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { seedAfterScore } from "./after-score-seed";
import { seed } from "./seed-data";

// Finding your way (docs/wayfinding-design.md): a class's tabs on every page in
// it, one way back to the page someone came from, a name of its own for every
// page, and Recent in the menu.

const chem = seed.chem;
const cls = `/classes/${chem.id}`;
const [p2] = chem.periods;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await closeTour(page);
}
const strip = (page: Page) => page.getByTestId("class-strip").filter({ visible: true });
const openTab = (page: Page) => strip(page).locator('[aria-current="page"]').filter({ visible: true });
const back = (page: Page) => page.getByTestId("way-back").filter({ visible: true });
const heading = (page: Page) => page.getByRole("heading", { level: 1 }).filter({ visible: true });
const recent = (page: Page) => page.getByTestId("recent-page").filter({ visible: true });
const openRecent = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Recent" }).click();

test("a teacher: the tabs, the names and the way back agree, link after link", async ({ page }) => {
  await signIn(page, seed.teacher.email);
  await page.goto("/needs-attention");
  await expect(page).toHaveTitle("Needs attention · STEMwise");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", /page|true/);

  // A student, from a list outside the class.
  await page.getByRole("main").getByRole("link", { name: /Lena/ }).first().click();
  const lena = seed.students.lena.name;
  await expect(heading(page)).toHaveText(lena);
  await expect(page).toHaveTitle(`${lena} · ${chem.name} · STEMwise`);
  await expect(strip(page)).toContainText(chem.name);
  await expect(openTab(page)).toHaveText("Students");
  await expect(back(page)).toHaveText("← Needs attention");

  // A reload keeps it.
  await page.reload();
  await expect(back(page)).toHaveText("← Needs attention");
  await back(page).click();
  await expect(page).toHaveURL(/\/needs-attention$/);

  // The menu and the class's tabs start over.
  await page.goto(`${cls}/practice/${chem.practice.molesPractice}`);
  await expect(openTab(page)).toHaveText("Units");
  await expect(back(page)).toHaveText("← Units");
  await strip(page).getByRole("link", { name: "Settings" }).click();
  await expect(heading(page)).toHaveText("Settings");
  await expect(back(page)).toHaveCount(0);
});

test("the way back keeps the filters and the place, past the next student", async ({ page }) => {
  await signIn(page, seed.teacher.email);
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto(`${cls}/students?period=${p2.id}`);
  await settled(page);
  const row = page.getByRole("main").getByRole("link", { name: seed.students.avery.name, exact: true }).filter({ visible: true });
  await row.scrollIntoViewIfNeeded();
  const was = await page.evaluate(() => window.scrollY);
  expect(was).toBeGreaterThan(0);
  await row.click();
  await expect(heading(page)).toHaveText(seed.students.avery.name);
  await expect(back(page)).toHaveText("← Students");
  await expect(back(page)).toHaveAttribute("href", new RegExp(`period=${p2.id}`));
  await back(page).click();
  await expect(page).toHaveURL(new RegExp(`/students\\?period=${p2.id}$`));
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - was)).toBeLessThan(3);

  // From Grades, through the next student, back to Grades.
  await page.goto(`${cls}/grades?period=${p2.id}&unit=all`);
  await settled(page);
  await page.getByRole("rowheader").getByRole("link").first().click();
  await expect(back(page)).toHaveText("← Grades");
  const next = page.getByRole("link", { name: "Next student →" });
  const first = await heading(page).innerText();
  await next.click();
  await expect(heading(page)).not.toHaveText(first);
  await expect(back(page)).toHaveText("← Grades");
  await back(page).click();
  await expect(page).toHaveURL(new RegExp(`/grades\\?.*period=${p2.id}`));

  // The browser's own Back and Forward, and the link still agrees.
  await page.goBack();
  await expect(back(page)).toHaveText("← Grades");
});

test("Recent lists the pages opened, not this one, and signing out clears it", async ({ page }) => {
  await signIn(page, seed.teacher.email);
  await page.goto(`${cls}/practice/${chem.practice.molesPractice}`);
  await expect(page).toHaveTitle(`Moles practice · ${chem.name} · STEMwise`);
  await page.goto(`${cls}/skills/${chem.skills.moleConv}`);
  await expect(page).toHaveTitle(`Mole conversions · ${chem.name} · STEMwise`);
  await page.goto(`${cls}/units`);
  await expect(page).toHaveTitle(`Units · ${chem.name} · STEMwise`);
  await openRecent(page);
  await expect(recent(page)).toHaveText([/^Mole conversions\s*Skill, /, /^Moles practice\s*Practice, /]);
  await recent(page).last().click();
  await expect(heading(page)).toHaveText("Moles practice");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(strip(page).getByRole("link", { name: chem.name })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("stemwise-recent")).length);
  expect(await kept()).toBe(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/profile");
  await page.locator('[data-tour="nav-profile"]').filter({ visible: true }).click();
  await page.getByTestId("person-menu").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await kept()).toBe(0);
});

test("on a phone, the class's tabs are behind one button", async ({ page }) => {
  await signIn(page, seed.teacher.email);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${cls}/skills/${chem.skills.moleConv}`);
  const button = strip(page).getByRole("navigation", { name: "Class" }).locator("summary");
  await expect(button).toContainText("Units");
  await button.click();
  await strip(page).getByRole("link", { name: "Grades" }).click();
  await expect(heading(page)).toHaveText("Grades");
});

test("a student and an observer: the same tabs, names and way back", async ({ page, browser, browserName }) => {
  test.setTimeout(90_000);
  const f = await seedAfterScore(`w96-${browserName}`);
  await signIn(page, f.student.email);
  await page.goto(`/classes/${f.courseId}/grades`);
  await expect(heading(page)).toHaveText("Grades");
  await page.getByRole("main").getByRole("link", { name: /Moles practice/ }).first().click();
  await expect(openTab(page)).toHaveText("Unit work");
  await expect(page.getByTestId("item-unit-link").filter({ visible: true })).toHaveText("← Grades");
  await expect(page.getByRole("navigation", { name: "Main" }).locator("[aria-current]").first()).toContainText(/Classes/);

  const watching = await browser.newContext();
  const observer = await watching.newPage();
  await signIn(observer, f.parent.email);
  const theirs = `/family/${f.student.id}/classes/${f.courseId}`;
  await observer.goto(theirs);
  await expect(openTab(observer)).toHaveText("Overview");
  await strip(observer).getByRole("link", { name: "Grades" }).click();
  await expect(heading(observer)).toHaveText("Grades");
  await expect(openTab(observer)).toHaveText("Grades");
  await expect(back(observer)).toHaveText(/^← /);
  await expect(observer.getByRole("main").filter({ visible: true })).toContainText("Kim");
  await watching.close();
});
