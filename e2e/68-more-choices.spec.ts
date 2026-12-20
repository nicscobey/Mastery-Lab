import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { authFile, seed } from "./seed-data";

// K1 (docs/canvas-import-phase-2-design.md step 1; docs/review/more-choices.md):
// a question can have up to 20 choices, lettered A to T, with a quiet note
// past 10.

test.use({ storageState: authFile("oneTeacher") });

test("a question with 20 choices: letters to T, a quiet note past 10, no more after 20", async ({ page, browserName }) => {
  test.setTimeout(90_000);
  const [classId, skillId] = execFileSync("node", ["e2e/course-fixture.mjs", seed.oneTeacher.email, `Choices ${browserName}`, "Long lists"], { encoding: "utf8" })
    .trim()
    .split(" ");
  const skill = `/classes/${classId}/skills/${skillId}`;
  await page.goto(`${skill}/questions/new`);
  await page.getByLabel("Question", { exact: true }).fill("Which element is a noble gas?");
  const add = page.getByRole("button", { name: "Add choice" });
  const note = page.getByTestId("long-choice-list");
  for (let i = 0; i < 20; i += 1) {
    const letter = "ABCDEFGHIJKLMNOPQRST"[i];
    if ((await page.getByLabel(`Choice ${letter}`, { exact: true }).count()) === 0) await add.click();
    await page.getByLabel(`Choice ${letter}`, { exact: true }).fill(`Element ${letter}`);
    if (i === 9) await expect(note).toHaveCount(0);
    if (i === 10) await expect(note).toHaveText("Long lists are harder to read; most questions use 4 or 5.");
  }
  await expect(add).toHaveCount(0);
  await page.getByLabel("Choice T is correct").check();
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(new RegExp(`${skill}#q-[0-9a-f-]{36}$`));

  const questionId = page.url().split("#q-")[1];

  // In the skill's list (a draft, so under Drafts), the last choice is T and it's the right one.
  await page.getByRole("link", { name: "Drafts (1)" }).click();
  await expect(page).toHaveURL(`${skill}?status=draft`);
  const row = page.locator(`li#q-${questionId}`);
  await row.locator("summary").click();
  await expect(row.getByText("Element T")).toBeVisible();
  await expect(row.getByText("T", { exact: true })).toBeVisible();
});
