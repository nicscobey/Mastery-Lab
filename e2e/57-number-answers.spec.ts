import { expect, test, type Page } from "@playwright/test";
import { closeTour } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Number answers, N1 (docs/number-and-picture-questions-design.md, Part 1;
// docs/review/number-answers.md): the teacher writes one (the window line,
// Try it, sig figs and units) and sees it in the list with its "Number"
// tag; a student answers in practice: "You entered", unreadable input that
// can't be checked, the sig figs hint with the answer shown, then right
// with × 10^ and another unit spelling; at phone width the boxes stack.
// The teacher's new question goes in a skill of its own, so the practice
// (and what it deals) stays the seeded one.
// Chromium, like the other practice specs (practice runs full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("n57");
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("1. the teacher writes a number question: the window, Try it, sig figs and units; it's listed as Number", async ({ page }) => {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/skills/${c.otherSkillId}/questions/new`);
  await closeTour(page);
  await page.getByLabel("Question", { exact: true }).fill("How many atoms are in one mole?");
  await page.getByTestId("answer-type-number").click();
  await expect(page.getByTestId("answer-type-number")).toHaveAttribute("aria-checked", "true");

  await page.getByTestId("number-right").fill("6.02 × 10^23");
  await expect(page.getByTestId("number-window")).toHaveText("✓ reads as 6.02 × 10²³ (3 significant figures) · accepts 5.9598 × 10²³ to 6.0802 × 10²³");
  await page.getByTestId("number-try").fill("6.0e23");
  await expect(page.getByTestId("number-try-result")).toHaveText("✓ Right");
  await page.getByTestId("number-try").fill("six");
  await expect(page.getByTestId("number-try-result")).toContainText("can't read that as a number");

  // Units, then sig figs (prefilled from the right answer).
  await page.getByTestId("number-unit-on").selectOption("on");
  await page.getByTestId("number-unit").fill("atoms");
  await page.getByTestId("number-try").fill("6.02e23");
  await expect(page.getByTestId("number-try-result")).toHaveText("✗ Your number is right. Check your units.");
  await page.getByTestId("number-try").fill("6.02e23 Atoms");
  await expect(page.getByTestId("number-try-result")).toHaveText("✓ Right");
  await page.getByTestId("number-sig-on").selectOption("on");
  await expect(page.getByTestId("number-sig")).toHaveValue("3");
  await page.getByTestId("number-try").fill("6.0e23 atoms");
  await expect(page.getByTestId("number-try-result")).toHaveText("✗ Your number is right. Check your significant figures.");

  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(new RegExp(`/skills/${c.otherSkillId}`));
  const row = page.locator("li", { hasText: "How many atoms are in one mole?" }).first();
  await expect(row.getByTestId("number-tag")).toHaveText("Number");
  await row.locator("summary").click();
  await expect(row.getByTestId("number-key")).toHaveText(
    "Answer: 6.02 × 10²³ (accepts 5.9598 × 10²³ to 6.0802 × 10²³) · 3 significant figures · units: atoms",
  );
});

async function openPractice(page: Page) {
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${c.assignmentId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();
  await expect(page.getByTestId("prompt")).toBeVisible();
}

test("2. a student answers: You entered, unreadable can't be checked, the sig figs hint and the answer, then right", async ({ page }) => {
  await openPractice(page);
  const value = page.getByTestId("number-answer-value");
  const check = page.getByTestId("check-answer");
  await expect(page.getByTestId("number-answer-unit")).toBeVisible();

  await value.fill("0,25");
  await expect(page.getByTestId("number-answer-read")).toHaveText("STEMwise can't read that as a number. Try 0.025 or 2.5 × 10^-2.");
  await expect(check).toBeDisabled();

  await value.fill("0.25 M");
  await expect(page.getByTestId("number-answer-read")).toHaveText("You entered: 0.25 M");
  await check.click();
  await expect(page.getByTestId("answer-result")).toHaveText("Your number is right. Check your significant figures. The answer: 0.250 M.");
  await page.getByRole("button", { name: "Next card" }).click();

  await expect(value).toHaveValue("");
  await value.fill("2.50");
  await page.getByTestId("number-answer-exponent").fill("-1");
  await page.getByTestId("number-answer-unit").fill("mol/L");
  await expect(page.getByTestId("number-answer-read")).toHaveText("You entered: 2.50 × 10⁻¹ mol/L");
  // Enter checks, as the button does.
  await page.getByTestId("number-answer-unit").press("Enter");
  await expect(page.getByTestId("answer-result")).toHaveText("Correct!");
  await expect(page.getByTestId("session-tally")).toContainText("2 answered");
});

test("3. at phone width the boxes stack and nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPractice(page);
  const valueBox = (await page.getByTestId("number-answer-value").boundingBox())!;
  const expBox = (await page.getByTestId("number-answer-exponent").boundingBox())!;
  const unitBox = (await page.getByTestId("number-answer-unit").boundingBox())!;
  expect(expBox.y).toBeGreaterThan(valueBox.y + valueBox.height - 1);
  expect(unitBox.y).toBeGreaterThan(expBox.y + expBox.height - 1);
  const area = page.getByTestId("practice-area");
  expect(await area.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
