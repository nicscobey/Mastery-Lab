import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { closeTour, settled } from "./helpers";
import { authFile, screenshotDir, seed } from "./seed-data";

// A screenshot of each main page, before the other tests change the data.
mkdirSync(screenshotDir, { recursive: true });
const { alg, chem, earth } = seed;
const practice = `/classes/${chem.id}/practice/${chem.practice.molesPractice}`;

const pages: [string, string, string | RegExp][] = [
  ["01-my-classes", "/classes", "My Classes"],
  ["02-class-overview", `/classes/${chem.id}`, chem.name],
  ["03-units", `/classes/${chem.id}/units`, chem.name],
  ["04-skill", `/classes/${chem.id}/skills/${chem.skills.moleConv}`, "Mole conversions"],
  ["05-students", `/classes/${chem.id}/students`, chem.name],
  ["05b-students-one-period", `/classes/${chem.id}/students?period=${chem.periods[1].id}`, chem.name],
  ["05c-student", `/classes/${chem.id}/students/${seed.students.lena.id}`, seed.students.lena.name],
  ["05d-student-all-units", `/classes/${chem.id}/students/${seed.studentId}?unit=all`, seed.students.avery.name],
  ["05e-manage-periods", `/classes/${chem.id}/periods`, "Manage periods"],
  ["06-new-practice", `/classes/${chem.id}/practice/new?unit=${chem.units.moles}`, "New practice"],
  ["07-new-skill", `/classes/${chem.id}/skills/new?unit=${chem.units.moles}`, "New skill"],
  ["08-practice", practice, "Moles practice"],
  ["08b-practice-in-a-period", `${practice}/periods/${chem.periods[0].id}`, "Moles practice"],
  ["10-home", "/", "Welcome back"],
  ["11-skill-edit", `/classes/${chem.id}/skills/${chem.skills.moleConv}/edit`, "Edit skill"],
  ["12-canvas-import", `/classes/${chem.id}/skills/import`, "Import from Canvas"],
  ["13-grades", `/classes/${earth.id}/grades`, earth.name],
  ["13b-grades-one-period", `/classes/${earth.id}/grades?period=${earth.periods[0].id}`, earth.name],
  ["13c-grades-all-practice", `/classes/${earth.id}/grades?period=${earth.periods[0].id}&all=1`, earth.name],
  ["14-attention-overview", `/classes/${earth.id}`, earth.name],
  ["14b-attention-students", `/classes/${earth.id}/students`, earth.name],
  ["14c-attention-student", `/classes/${earth.id}/students/${earth.students.mo.id}`, earth.students.mo.name],
];

test.describe("teacher pages", () => {
  test.use({ storageState: authFile("teacher"), viewport: { width: 1280, height: 900 } });
  for (const [name, url, heading] of pages) {
    test(`screenshot: ${name}`, async ({ page }) => {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
      await settled(page);
      await page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: true });
    });
  }
  test("screenshot: skill page with a question open", async ({ page }) => {
    await page.goto(`/classes/${chem.id}/skills/${chem.skills.moleConv}`);
    await page.locator("li[id^='q-'] summary").first().click();
    await page.getByText("Show by period").first().click();
    await page.screenshot({ path: path.join(screenshotDir, "04b-skill-question-open.png"), fullPage: true });
  });
});

test.describe("student", () => {
  test.use({ storageState: authFile("student"), viewport: { width: 1280, height: 900 } });
  test("screenshot: student class page", async ({ page }) => {
    await page.goto(`/classes/${chem.id}`);
    await expect(page.getByText("Moles practice").first()).toBeVisible();
    await settled(page);
    await page.screenshot({ path: path.join(screenshotDir, "09-student-class.png"), fullPage: true });
  });
  test("screenshot: student Home", async ({ page }) => {
    await page.goto("/");
    await closeTour(page);
    await expect(page.getByTestId("continue")).toBeVisible();
    await settled(page);
    await page.screenshot({ path: path.join(screenshotDir, "15-student-home.png"), fullPage: true });
  });
  test("screenshot: student Unit work", async ({ page }) => {
    await page.goto(`/classes/${alg.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(alg.name);
    await settled(page);
    await page.screenshot({ path: path.join(screenshotDir, "16-student-unit-work.png"), fullPage: true });
  });
  test("screenshot: student My skills", async ({ page }) => {
    await page.goto(`/classes/${alg.id}/skills`);
    await expect(page.getByTestId("skills-summary")).toBeVisible();
    await settled(page);
    await page.screenshot({ path: path.join(screenshotDir, "17-student-my-skills.png"), fullPage: true });
  });
});
