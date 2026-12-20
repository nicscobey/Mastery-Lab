import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { classicBlanks, item, nqBlanks, shortAnswer, zip } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Canvas import of fill-in questions, K4 (docs/canvas-import-phase-2-design.md,
// "Canvas import of all three"; docs/review/canvas-fill-in-blanks.md): a
// quiz exported from Canvas with fill-in questions in each form Canvas
// writes comes over as Fill in the blanks with each blank's key, read in the
// browser (lib/canvas-qti.ts); one whose blanks don't match its text stays
// behind and says why; importing it again makes no copies. Made-up questions.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();

const quizFile = () => ({
  name: "naming-quiz-export.zip",
  mimeType: "application/zip",
  buffer: Buffer.from(
    zip([
      {
        name: "naming/naming.xml",
        data: `<?xml version="1.0" encoding="UTF-8"?>\n<questestinterop><assessment ident="naming" title="Naming check"><section ident="root_section">${[
          nqBlanks("<p>Fe(OH)<sub>2</sub> is iron(II) [bb22], an [aa11] compound.</p>", [
            { id: "aa11", kind: "dropdown", options: ["ionic", "covalent", "metallic"], right: 0 },
            { id: "bb22", kind: "typed", answers: ["hydroxide"], scoring: "TextCloseEnough", distance: 1, ignoreCase: true },
          ]),
          nqBlanks("<p>Balance it: [c1] Al + [c2] O<sub>2</sub></p>", [
            { id: "c1", kind: "typed", answers: ["4"] },
            { id: "c2", kind: "typed", answers: ["3"] },
          ]),
          classicBlanks("<p>Water is made of [first] and [second].</p>", [
            { name: "first", answers: ["hydrogen"] },
            { name: "second", answers: ["oxygen"] },
          ]),
          shortAnswer("<p>What gas do plants give off?</p>", ["oxygen", "O2"]),
          nqBlanks("<p>A blank missing from its text.</p>", [{ id: "zz", kind: "typed", answers: ["x"] }]),
          item("<p>Which is a metal?</p>", { choices: ["Iron", "Wood", "Glass"] }),
        ].join("")}</section></assessment></questestinterop>`,
      },
    ]),
  ),
});

test("a Canvas quiz's fill-in questions come over as Fill in the blanks with their keys, and again makes no copies", async ({ page, browserName }) => {
  test.setTimeout(90_000);
  const id = newClass(`Blanks import ${browserName}`);
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(quizFile());

  // The preview: each blank's right answer; the unreadable one says why.
  await expect(page.getByTestId("import-counts")).toContainText("Found 6 questions");
  await expect(page.getByTestId("import-counts")).toContainText("5 ready to import, 1 skipped");
  await page.getByText("Preview the 5 questions to import").click();
  const blanks = page.getByTestId("import-preview-blanks");
  await expect(blanks).toHaveCount(4);
  await expect(blanks.nth(0).getByRole("listitem")).toHaveText(["Blank 1: hydroxide (one typo allowed)", "Blank 2: ionic (a menu of 3)"]);
  await expect(blanks.nth(1).getByRole("listitem")).toHaveText(["Blank 1: 4", "Blank 2: 3"]);
  await expect(blanks.nth(2).getByRole("listitem")).toHaveText(["Blank 1: hydrogen", "Blank 2: oxygen"]);
  await expect(blanks.nth(3).getByRole("listitem")).toHaveText(["Blank 1: oxygen or O2"]);
  await expect(page.getByTestId("import-preview-question").first()).toContainText("Fe(OH)₂ is iron(II) [blank 1], an [blank 2] compound.");
  await page.getByText("1 questions will be skipped").click();
  await expect(page.getByText("Its blanks couldn't be read.")).toBeVisible();

  await page.getByLabel("New skill title").fill("Naming");
  await page.getByRole("button", { name: "Import 5 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("5 imported", { exact: false })).toBeVisible();

  // The skill has them.
  await page.getByRole("link", { name: "Open the skill" }).click();
  await expect(page.getByText("Balance it:").first()).toBeVisible();
  await expect(page.getByText("What gas do plants give off?").first()).toBeVisible();

  // The same file into the same skill again: nothing is copied.
  await page.goto(`/classes/${id}/skills/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles(quizFile());
  await expect(page.getByTestId("import-counts")).toContainText("5 ready to import");
  await page.getByRole("radio", { name: /A skill already in/ }).check();
  await page.getByLabel("Existing skill").selectOption({ label: "Naming" });
  await page.getByRole("button", { name: "Import 5 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("already in this skill, so not imported again")).toContainText("5");
});
