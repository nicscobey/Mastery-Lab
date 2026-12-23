import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { hotSpot, item, kindsFiles, madeUpCourse, matching, openAnswer, ordering, png, zip } from "@/lib/canvas-course/test/made-up-course";
import { authFile, seed } from "./seed-data";

// Canvas import of matching, ordering, hot spot, essay and file upload
// (docs/review/question-types.md, part 8): from one quiz's export, and in a
// whole course, whose review says what the teacher grades and what stayed in
// Canvas. Made-up questions.

test.use({ storageState: authFile("oneTeacher") });

const newClass = (name: string) =>
  execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, name], { encoding: "utf8" }).trim();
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
       const s = await Session.open("e2e-74-types");
       try {
         const [r] = await s.owner("select id from public.learning_objectives where course_id = $1 and title = $2", [process.argv[1], process.argv[2]]);
         process.stdout.write(r.id);
       } finally { await s.close(); }`,
      courseId,
      title,
    ],
    { encoding: "utf8" },
  ).trim();

const pic = (name: string) => `<img src="$IMS-CC-FILEBASE$/${name}.png" alt="">`;
// Made once: each made-up question gets the next id, and the same file has to keep its ids.
const quizFile = {
  name: "kitchen-kinds.zip",
  mimeType: "application/zip",
  buffer: Buffer.from(
    zip([
      {
        name: "kinds/kinds.xml",
        data: `<?xml version="1.0" encoding="UTF-8"?>\n<questestinterop><assessment ident="kinds" title="Kitchen kinds"><section ident="root_section">${[
          matching("<p>Match each tool.</p>", [["Whisk", "Beats eggs"], ["Oven", "Bakes bread"]], { extra: ["Cuts onions"] }),
          ordering("<p>Put the steps in order.</p>", ["Mix", "Rise", "Bake"]),
          hotSpot("<p>Click the oven.</p>", "$IMS-CC-FILEBASE$/Uploaded Media/7f3a", [{ rarea: "Rectangle", at: "0.1,0.2,0.4,0.6" }]),
          openAnswer("essay_question", "<p>Why does bread rise?</p>", { why: "<p>Yeast makes gas.</p>" }),
          openAnswer("file_upload_question", "<p>Add a photo of your loaf.</p>"),
          item("<p>Which is a tool?</p>", { choices: ["Whisk", "Flour"], said: ["", "Flour goes in the bowl."] }),
          item("<p>Which pair is alike?</p>", { choices: [`${pic("red")} and ${pic("blue")}`, "Neither"] }),
        ].join("")}</section></assessment></questestinterop>`,
      },
      { name: "web_resources/Uploaded Media/7f3a", data: png(80, 60) },
      { name: "web_resources/red.png", data: png(80, 120, [200, 30, 30]) },
      { name: "web_resources/blue.png", data: png(60, 60, [30, 30, 200]) },
    ]),
  ),
};

test("one quiz: each type comes over with its answer and picture, and again makes no copies", async ({ page }) => {
  test.setTimeout(90_000);
  const id = newClass("Question types import");
  const pick = async () => {
    await page.goto(`/classes/${id}/skills/import`);
    await expect(page.locator('input[type="file"]')).toBeEnabled();
    await page.locator('input[type="file"]').setInputFiles(quizFile);
    await expect(page.getByTestId("import-counts")).toContainText("Found 7 questions");
  };
  await pick();
  await page.getByText("Preview the 7 questions to import").click();
  await expect(page.getByTestId("import-preview-choice-feedback")).toHaveText(["If they choose this: Flour goes in the bowl."]);
  await expect(page.getByTestId("import-preview-spec")).toHaveText([
    "Matching. Whisk = Beats eggs; Oven = Bakes bread",
    /^Put in order\. 1\. Mix\s+2\. Rise\s+3\. Bake$/,
    "Click the picture. 1 right area.",
    "Typed answer. Any length. You grade it, so practice leaves it out.",
    "Paper or file. Students hand in a file. You grade it, so practice leaves it out.",
  ]);

  await page.getByLabel("New skill title").fill("Kinds");
  await page.getByRole("button", { name: "Import 7 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("7 imported", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Open the skill" }).click();
  for (const text of ["Match each tool.", "Put the steps in order.", "Click the oven.", "Why does bread rise?", "Add a photo of your loaf."]) {
    await expect(page.getByText(text).first()).toBeVisible();
  }
  // Two pictures in one choice: one picture, side by side, with the word between.
  const pair = page.locator("li", { hasText: "Which pair is alike?" }).first();
  await pair.locator("summary").first().click();
  const joined = pair.getByTestId("question-picture").locator("img");
  await expect(joined).toHaveCount(1);
  await expect.poll(() => joined.evaluate((img: HTMLImageElement) => img.naturalWidth > img.naturalHeight * 1.5)).toBe(true);
  await pair.screenshot({ path: "test-results/shots/import-joined.png" });

  await pick();
  await page.getByRole("radio", { name: /A skill already in/ }).check();
  await page.getByLabel("Existing skill").selectOption({ label: "Kinds" });
  await page.getByRole("button", { name: "Import 7 questions" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("already in this skill, so not imported again")).toContainText("7");
});

test("a whole course: the review says what you grade and what stayed in Canvas; the skill has every type", async ({ page }) => {
  test.setTimeout(150_000);
  const id = newClass("Question types course");
  await page.goto(`/classes/${id}/import`);
  await expect(page.locator('input[type="file"]')).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles({ name: "kitchen.imscc", mimeType: "application/octet-stream", buffer: Buffer.from(zip(madeUpCourse({ extra: kindsFiles() }))) });
  await expect(page.getByTestId("import-counts")).toBeVisible({ timeout: 40_000 });

  await page.getByRole("button", { name: /^Not in a module/ }).click();
  const skill = page.getByTestId("import-skill").filter({ has: page.getByRole("checkbox", { name: "Import Kitchen kinds" }) });
  await expect(skill.getByText("1 question is graded by you", { exact: false })).toBeVisible();
  await expect(skill.getByText("A click in any of them is right.", { exact: false })).toBeVisible();
  const quiz = page.getByTestId("import-quiz").filter({ has: page.getByRole("checkbox", { name: "Import Kinds test" }) });
  await expect(quiz.getByText("2 questions are graded by you", { exact: false })).toBeVisible();
  await expect(quiz.getByText("LockDown Browser", { exact: false })).toBeVisible();
  await expect(quiz.getByText("students couldn't see the right answers afterward", { exact: false })).toBeVisible();
  await expect(quiz.getByText("Its dates were set for each section", { exact: false })).toBeVisible();
  // A quiz of only typed answers can't be a practice.
  const essay = page.getByTestId("import-quiz").filter({ has: page.getByRole("checkbox", { name: "Import Write it" }) });
  await expect(essay.getByLabel("Becomes")).toHaveValue("assessment");
  await page.screenshot({ path: "test-results/shots/import-types-review.png", fullPage: true });

  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 60_000 });
  await page.goto(`/classes/${id}/skills/${skillId(id, "Kitchen kinds")}`);
  for (const text of ["Match each tool.", "Put the steps in order.", "Click the oven.", "Why does bread rise?"]) {
    await expect(page.getByText(text).first()).toBeVisible();
  }
  await expect(page.getByText("6 more needed for practice")).toBeVisible();
  await expect(page.getByText("Practice leaves out the 1 you grade.")).toBeVisible();
  await page.screenshot({ path: "test-results/shots/import-types-skill.png", fullPage: true });
});
