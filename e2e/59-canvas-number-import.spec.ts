import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { item, numberRule, numerical, zip } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Canvas import of number answers, N3 (docs/number-and-picture-questions-design.md,
// "Canvas import of number answers"): a quiz exported from Canvas with
// Numerical questions comes over with their keys; one whose answer can't be
// read stays behind and says why; importing it again makes no copies.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();

const quizFile = () => ({
  name: "density-quiz-export.zip",
  mimeType: "application/zip",
  buffer: Buffer.from(
    zip([
      {
        name: "density/density.xml",
        data: `<?xml version="1.0" encoding="UTF-8"?>\n<questestinterop><assessment ident="density" title="Density check"><section ident="root_section">${[
          numerical("<p>How many sides does a hexagon have?</p>", [numberRule.exact("6")], { why: "<p>Count them.</p>" }),
          numerical("<p>What is the density of the block in g/mL?</p>", [numberRule.margin("2.5", "2.4", "2.6")]),
          numerical("<p>Pick a number from 1 to 3.</p>", [numberRule.range("1", "3")]),
          numerical("<p>A broken one</p>", ['<varequal respident="response1">six</varequal>']),
          item("<p>Which is a metal?</p>", { choices: ["Iron", "Wood", "Glass"] }),
        ].join("")}</section></assessment></questestinterop>`,
      },
    ]),
  ),
});

test("a Canvas quiz's number questions come over with their keys, and again makes no copies", async ({ page, browserName }) => {
  test.setTimeout(90_000);
  const id = newClass(`Number import ${browserName}`);
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(quizFile());

  // The preview: each number question shows its key; the unreadable one says why.
  await expect(page.getByTestId("import-counts")).toContainText("Found 5 questions");
  await expect(page.getByTestId("import-counts")).toContainText("4 ready to import, 1 skipped");
  const numbers = page.getByTestId("import-preview-number");
  await expect(numbers).toHaveCount(3);
  await expect(numbers.nth(0)).toHaveText("Number answer. Answer: 6 exactly");
  await expect(numbers.nth(1)).toContainText("2.5");
  await expect(numbers.nth(2)).toContainText("1");
  await page.getByText("1 questions will be skipped").click();
  await expect(page.getByText("Its right answer couldn't be read.")).toBeVisible();
  await expect(page.getByTestId("import-preview-question").first().getByRole("listitem")).toHaveCount(0);

  await page.getByLabel("New skill title").fill("Density");
  await page.getByRole("button", { name: "Import 4 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("4 imported", { exact: false })).toBeVisible();

  // The skill has them, number questions with their keys.
  await page.getByRole("link", { name: "Open the skill" }).click();
  await expect(page.getByText("How many sides does a hexagon have?").first()).toBeVisible();
  await page.getByText("How many sides does a hexagon have?").first().click();
  await expect(page.getByTestId("number-key").first()).toHaveText("Answer: 6 exactly");

  // The same file into the same skill again: nothing is copied.
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(quizFile());
  await expect(page.getByTestId("import-counts")).toContainText("4 ready to import");
  await page.getByRole("radio", { name: /A skill already in/ }).check();
  await page.getByLabel("Existing skill").selectOption({ label: "Density" });
  await page.getByRole("button", { name: "Import 4 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("already in this skill, so not imported again")).toContainText("4");
});
