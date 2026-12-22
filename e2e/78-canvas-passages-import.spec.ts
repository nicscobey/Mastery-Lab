import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { madeUpCourse, passageFiles, zip } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Canvas import of passages, K6 (docs/canvas-import-phase-2-design.md,
// "Canvas import of all three"; docs/review/canvas-passages.md): a course
// whose bank and quiz have New Quizzes stimuli. The review says what comes
// over with each passage; the skill shows the passage with its questions;
// importing again makes no second copy. Made-up course.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();
const file = () => ({ name: "kitchen-passages.imscc", mimeType: "application/octet-stream", buffer: Buffer.from(zip(madeUpCourse({ extra: passageFiles() }))) });
/** The class's skill with this name (the import's own skills aren't in a unit). */
const skillId = (courseId: string, title: string) =>
  execFileSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `import { localSupabase } from "./e2e/local-supabase.mjs";
       process.env.DATABASE_URL = localSupabase().dbUrl;
       const { Session } = await import("./supabase/tests/lib/db.mjs");
       const s = await Session.open("e2e-78");
       try {
         const [r] = await s.owner("select id from public.learning_objectives where course_id = $1 and title = $2", [process.argv[1], process.argv[2]]);
         process.stdout.write(r.id);
       } finally { await s.close(); }`,
      courseId,
      title,
    ],
    { encoding: "utf8" },
  ).trim();
const total = (page: Page, name: string) => page.getByTestId("import-report").locator("dl > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");

test("a Canvas stimulus comes over as a passage with its questions, and again makes no copies", async ({ page }) => {
  test.setTimeout(150_000);
  const id = newClass("Passages import");
  const run = async () => {
    await page.locator('input[type="file"]').setInputFiles(file());
    await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });
  };
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await run();

  // The review: what each passage brings, in plain words. This bank and quiz aren't in a module.
  await page.getByRole("button", { name: /^Not in a module/ }).click();
  const label = page.getByTestId("import-skill").filter({ has: page.getByRole("checkbox", { name: "Import Reading the label" }) });
  await expect(label.getByText("1 passage comes over with its questions.")).toBeVisible();
  await expect(label.getByText("Passage “The cereal box”: 2 of its 3 questions came over.")).toBeVisible();
  await expect(label.getByText("1 passage had links into Canvas", { exact: false })).toBeVisible();
  await expect(label.getByText("1 passage had pictures or videos", { exact: false })).toBeVisible();
  await expect(label.getByText("Text without a question isn't brought over yet (1 block of text).")).toBeVisible();
  const test1 = page.getByTestId("import-quiz").filter({ has: page.getByRole("checkbox", { name: "Import Label test" }) });
  await expect(test1.getByText("1 passage comes over with its questions.")).toBeVisible();

  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });

  // The skill: the passage with its two questions; the one without stays apart.
  const skill = `/classes/${id}/skills/${skillId(id, "Reading the label")}`;
  await page.goto(skill);
  const group = page.getByRole("region", { name: "Passage: The cereal box" });
  await expect(group).toBeVisible();
  await expect(group.getByText("How much iron is in the cereal?").first()).toBeVisible();
  await expect(group.getByText("Which food has more iron?").first()).toBeVisible();
  await expect(group.getByText("A question with no passage")).toHaveCount(0);

  // The same file again: nothing is copied twice.
  await page.goto(`/classes/${id}/import`);
  await page.getByRole("button", { name: "Import from Canvas again" }).click();
  await run();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  await expect(total(page, "New questions")).toHaveText("0");
  await page.goto(skill);
  await expect(page.getByRole("region", { name: /^Passage: / })).toHaveCount(1);
});
