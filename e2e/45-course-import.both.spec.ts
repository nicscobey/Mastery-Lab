import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { item, madeUpCourse, pickFrom, zip, type ZipFile } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Importing a Canvas course (docs/canvas-course-import-plan.md, phase 1),
// with a small made-up one: pick the file, review, import, report.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();
const fileOf = (files: ZipFile[], name = "kitchen-science-export.imscc") => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(zip(files)) });

const pick = (page: Page, file: ReturnType<typeof fileOf>) => page.locator('input[type="file"]').setInputFiles(file);
const counts = (page: Page) => page.getByTestId("import-counts");
const saved = (page: Page) => expect(page.getByTestId("save-status")).toContainText("Saved automatically");
const unit = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const total = (page: Page, name: string) => page.getByTestId("import-report").locator("dl > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");

async function ready(page: Page, courseId: string) {
  await page.goto(`/classes/${courseId}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
}

test("from Units: choose the file, review, import, and the report matches the class", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Kitchen ${browserName}`);
  await page.goto(`/classes/${id}/units`);
  await page.getByRole("link", { name: "Choose a Canvas file" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Import a Canvas course" })).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeEnabled();

  // Only the questions and settings are uploaded.
  const uploads: number[] = [];
  page.on("request", (r) => r.url().includes("/storage/v1/") && r.method() === "PUT" && uploads.push(r.postDataBuffer()?.byteLength ?? 0));
  await pick(page, fileOf(madeUpCourse()));

  // Review: the suggestions, ready to import. The made-up oven picture isn't a real picture (P2).
  await expect(counts(page)).toHaveText("2 units, 4 skills, 3 practices, 1 assessment and 1 resource", { timeout: 40_000 });
  await expect(page.getByTestId("import-pictures-ready")).toHaveText("Pictures: 0 of 1 ready");
  await expect(page.getByTestId("import-pictures-unusable")).toHaveText("1 picture couldn’t be used, so its questions stay behind.");
  if (browserName === "chromium") expect(uploads.reduce((a, b) => a + b, 0)).toBeLessThan(40_000);
  await expect(page.getByRole("heading", { name: "3 practices can't be assigned yet" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Import Handouts" })).not.toBeChecked();

  // A look inside a unit, and a change by keyboard.
  await page.getByRole("button", { name: /Week 1: Bread/ }).press("Enter");
  let bread = unit(page, "Week 1: Bread & butter");
  await expect(bread.getByTestId("import-quiz")).toHaveCount(3);
  await expect(bread.getByTestId("import-quiz").nth(2).getByLabel("Becomes")).toHaveValue("assessment");
  await expect(bread.getByText("Its Canvas access code isn't copied.", { exact: false })).toBeVisible();
  await bread.getByLabel("Unit name").fill("Bread");
  bread = unit(page, "Bread");
  await saved(page);
  // Flour is small: its 5 join Yeast's 12 (its oven picture can't be used, so 4 come; P2).
  await bread.getByTestId("import-skill").filter({ hasText: "5 questions" }).getByLabel("Goes in").selectOption({ label: "Yeast" });
  await expect(counts(page)).toHaveText("2 units, 3 skills, 3 practices, 1 assessment and 1 resource");
  await saved(page);
  await page.reload();
  await expect(counts(page)).toHaveText("2 units, 3 skills, 3 practices, 1 assessment and 1 resource");
  await expect(unit(page, "Bread")).toBeVisible();

  // What stays behind is listed. Pages come over now (R5): the one in a
  // module ticked, the one in none not.
  await expect(page.getByRole("heading", { name: "7 questions" })).toBeVisible();
  await page.getByRole("button", { name: /Not in a module/ }).click();
  await expect(page.getByRole("checkbox", { name: "Import A page on its own" })).not.toBeChecked();
  await unit(page, "Bread").getByRole("button", { name: /Bread/ }).click();
  await expect(unit(page, "Bread").getByRole("checkbox", { name: "Import Bread notes" })).toBeChecked();

  await page.getByRole("button", { name: "Import", exact: true }).click();
  const report = page.getByTestId("import-report");
  await expect(report).toBeVisible({ timeout: 60_000 });
  await expect(total(page, "Units")).toHaveText("2");
  await expect(total(page, "Skills")).toHaveText("3");
  await expect(total(page, "Practice")).toHaveText("3");
  await expect(total(page, "Assessments")).toHaveText("1");
  await expect(total(page, "New questions")).toHaveText("23"); // 12 + 4 + 3, and 4 typed into quizzes
  await report.getByText("3 skills", { exact: true }).click();
  await expect(report.getByText("Egg practice questions")).toBeVisible();
  await expect(report.getByText("1 practice can't be assigned yet")).toBeVisible();

  // In the class: two units, everything hidden, the combined skill full.
  await report.getByRole("link", { name: "Go to Units" }).click();
  const made = page.getByRole("region", { name: "Bread", exact: true });
  await expect(made.locator('a[href*="/practice/"]:not([href*="/new"])')).toHaveText(["Yeast practice", "Flour practice"]);
  // U1: the two practices, the test and the Bread notes page (a resource
  // since R5), each with a hidden eye; U6: so do the unit itself and its
  // module's "Read first" heading.
  await expect(made.getByTestId("eye").and(made.locator('[data-state="hidden"]'))).toHaveCount(6);
  await expect(made.getByRole("button", { name: "Unit hidden from students. Click to show." })).toBeVisible();
  await expect(made.getByRole("textbox", { name: "Heading" })).toHaveValue("Read first");
  await expect(made.getByRole("link", { name: "Bread notes" })).toBeVisible();
  await expect(made.getByText("16 questions")).toBeVisible();
  await made.getByRole("link", { name: "Week 1 test" }).click();
  await expect(page.getByText("Own question 1").first()).toBeVisible();
  await expect(page.locator("main, body").first()).not.toContainText('alert("no")');
});

test("the same course again: nothing is copied twice, and only what's new is added", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  const id = newClass(`Kitchen again ${browserName}`);
  const run = async (files: ZipFile[]) => {
    await pick(page, fileOf(files));
    await expect(counts(page)).toBeVisible({ timeout: 40_000 });
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  };
  await ready(page, id);
  await run(madeUpCourse());
  await page.getByRole("button", { name: "Import from Canvas again" }).click();
  await run(madeUpCourse());
  await expect(page.getByText("Everything in this file was already here, so nothing was copied twice.")).toBeVisible();
  await expect(total(page, "New questions")).toHaveText("0");

  // A question added in Canvas since then.
  const extra = item("<p>What feeds yeast?</p>", { choices: ["Sugar", "Salt"] }).replace(/q\d+/g, "qnew");
  const grown = madeUpCourse().map((f) => (f.name.includes("bank3") ? { ...f, data: String(f.data).replace("</objectbank>", `${extra}</objectbank>`) } : f));
  await page.getByRole("button", { name: "Import from Canvas again" }).click();
  await run(grown);
  await expect(total(page, "New questions")).toHaveText("1");
  await expect(page.getByRole("heading", { name: "Earlier imports" })).toBeVisible();
});

test("combining the small skills makes practices ready; Undo puts them back", async ({ page, browserName }) => {
  const id = newClass(`Kitchen small ${browserName}`);
  const small = ["a", "b", "c"].map((k) => ({
    name: `non_cc_assessments/small-${k}.xml.qti`,
    data: `<questestinterop><objectbank ident="small-${k}"><qtimetadata><qtimetadatafield><fieldlabel>bank_title</fieldlabel><fieldentry>Small ${k}</fieldentry></qtimetadatafield></qtimetadata>${Array.from({ length: 5 }, (_, i) => item(`<p>Small ${k} ${i}</p>`)).join("")}</objectbank></questestinterop>`,
  }));
  const files = madeUpCourse().map((f) =>
    f.name === "non_cc_assessments/quiz4.xml.qti" ? { ...f, data: `<questestinterop><assessment ident="quiz4"><section ident="root_section">${["a", "b", "c"].map((k) => pickFrom(`small-${k}`, 2)).join("")}</section></assessment></questestinterop>` } : f,
  );
  await ready(page, id);
  await pick(page, fileOf([...files, ...small]));
  const eggs = unit(page, "Week 2: Eggs");
  await expect(eggs).toContainText("3 skills and 1 practice", { timeout: 40_000 });
  await page.getByRole("button", { name: "Combine the small skills in each unit" }).click();
  await expect(eggs).toContainText("1 skill and 1 practice");
  await saved(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(eggs).toContainText("3 skills and 1 practice");
  await saved(page);
  await page.reload();
  await expect(eggs).toContainText("3 skills and 1 practice");

  // Cancel: asks first, and the class is untouched.
  await page.getByRole("button", { name: "Cancel this import" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByRole("heading", { name: "Get your course from Canvas" })).toBeVisible();
  await page.goto(`/classes/${id}/units`);
  await expect(page.getByRole("region", { name: "Week 2: Eggs" })).toHaveCount(0);
});

test("a wrong file says what to do, and the next try works", async ({ page, browserName }) => {
  const id = newClass(`Kitchen wrong ${browserName}`);
  await ready(page, id);
  // In the page itself: Next.js keeps the page's title for screen readers in an alert of its own, outside it.
  const alert = page.getByRole("main").getByRole("alert");
  await pick(page, { name: "essay.imscc", mimeType: "application/octet-stream", buffer: Buffer.from("just some text, not a course") });
  await expect(alert).toContainText("isn't a Canvas course export");
  // It opens in the browser, and the server refuses what's inside.
  const bad = madeUpCourse().map((f) => (f.name === "course_settings/course_settings.xml" ? { ...f, data: '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><course><title>&x;</title></course>' } : f));
  await pick(page, fileOf(bad));
  await expect(alert).toContainText("something Canvas wouldn't put in an export", { timeout: 40_000 });
  await pick(page, fileOf(madeUpCourse()));
  await expect(counts(page)).toContainText("2 units", { timeout: 40_000 });
});

test("another teacher can't open the import, its progress or its class", async ({ page, browser, browserName }) => {
  const id = newClass(`Kitchen private ${browserName}`);
  await ready(page, id);
  const started = page.waitForRequest((r) => /\/api\/course-imports\/[0-9a-f-]+$/.test(r.url()));
  await pick(page, fileOf(madeUpCourse()));
  const api = new URL((await started).url()).pathname;
  await expect(counts(page)).toBeVisible({ timeout: 40_000 });
  expect((await page.request.get(api)).status()).toBe(200);
  for (const who of ["teacher", "student"] as const) {
    const other = await browser.newContext({ storageState: authFile(who) });
    expect((await other.request.get(api)).status()).toBe(404);
    expect((await other.request.post(api)).status()).toBe(404);
    const their = await other.newPage();
    await their.goto(`/classes/${id}/import`);
    await expect(their.getByTestId("import-counts")).toHaveCount(0);
    await expect(their.getByText("Kitchen Science")).toHaveCount(0);
    await other.close();
  }
});

test("at phone width the review and the report fit, and nothing jumps off the side", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const id = newClass(`Kitchen phone ${browserName}`);
  await ready(page, id);
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await fits();
  const step = page.getByRole("list", { name: "Steps" }).getByRole("listitem");
  await expect(step.nth(0)).toHaveAttribute("aria-current", "step");
  await pick(page, fileOf(madeUpCourse()));
  await expect(counts(page)).toBeVisible({ timeout: 40_000 });
  // The first step is done and shows the file's name; Review is where they are.
  await expect(step.nth(0)).toContainText("Get your course (done)");
  await expect(step.nth(0)).toContainText(".imscc");
  await expect(step.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(step.nth(2)).toContainText("Import (not done)");
  await page.getByRole("button", { name: /Week 1: Bread/ }).click();
  await fits();
  await page.screenshot({ path: test.info().outputPath("phone-review.png") });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  await fits();
  await page.screenshot({ path: test.info().outputPath("phone-report.png"), fullPage: true });
});
