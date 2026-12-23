import { devices, expect, test, type Page } from "@playwright/test";
import { closeTour, chooseKind } from "./helpers";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Fairer checking of fill in the blanks and number answers
// (docs/review/question-types.md, part 1): the teacher allows one typo and
// STEMwise suggests the look-alike words it never accepts; a number blank
// says how close counts; a number question accepts the same amount in other
// units. On a phone, ± and × 10ⁿ sit under the number boxes, and a mouse
// computer doesn't show them. Chromium (practice runs full screen).

test.describe.configure({ mode: "serial" });

let c: NumberClass;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("f82");
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function newQuestion(page: Page) {
  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/skills/${c.otherSkillId}/questions/new`);
  await closeTour(page);
}

test("1. blanks: suggested words are never accepted, and a number blank says how close counts", async ({ page }) => {
  await newQuestion(page);
  await chooseKind(page, "blanks");
  await page.getByLabel("Question", { exact: true }).click();
  await page.keyboard.type("The ion is __");
  await page.keyboard.type(" and the density is __");
  await page.keyboard.type(" g/mL.");
  await expect(page.getByTestId("editor-blank")).toHaveCount(2);

  await page.getByTestId("blank-answer-1-1").fill("sulfate");
  await expect(page.getByTestId("blank-never-1")).toHaveCount(0);
  await page.getByTestId("blank-rule-1").selectOption("typo");
  const never = page.getByTestId("blank-never-1");
  await expect(never).toHaveValue("sulfite, sulfide");
  // The suggestions follow the answer until the teacher changes them.
  await page.getByTestId("blank-answer-1-1").fill("nitrate");
  await expect(never).toHaveValue("nitrite, nitride");
  await page.getByTestId("blank-answer-1-1").fill("sulfate");
  await never.fill("sulfite, sulfide, ");
  await never.pressSequentially("sulfur");
  await expect(never).toHaveValue("sulfite, sulfide, sulfur");

  await page.getByTestId("blank-answer-2-1").fill("2.66");
  await page.getByTestId("blank-close-2").selectOption("percent");
  await expect(page.getByTestId("blank-window-2")).toHaveText("Accepts 2.6334 to 2.6866");

  const tryIt = page.getByTestId("blanks-try");
  const tryWith = async (word: string, number: string, result: string) => {
    await tryIt.getByTestId("blank-1").fill(word);
    await tryIt.getByTestId("blank-2").fill(number);
    await tryIt.getByTestId("blanks-try-check").click();
    await expect(tryIt.getByTestId("blanks-try-result")).toHaveText(result);
  };
  await tryWith("sulfite", "2.6", "0 of 2 right");
  await tryWith("sulfat", "2.67", "✓ Right");
  // A mouse computer's keyboard has a minus sign: no extra keys.
  await expect(tryIt.getByTestId("number-keys")).toBeHidden();

  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
  const row = page.locator("li", { hasText: "the density is" }).first();
  await row.locator("summary").click();
  await expect(row.getByTestId("blanks-key")).toContainText("Blank 1: sulfate · Allow one typo · Never accepts sulfite, sulfide, sulfur");
  await expect(row.getByTestId("blanks-key")).toContainText("Blank 2: 2.66 · Checked as a number (accepts 2.6334 to 2.6866)");
  await row.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByTestId("blank-never-1").filter({ visible: true })).toHaveValue("sulfite, sulfide, sulfur");
  await expect(page.getByTestId("blank-tolerance-2").filter({ visible: true })).toHaveValue("1");
});

test("2. number answers: usual spellings count, and the same amount in other units when the teacher says so", async ({ page }) => {
  await newQuestion(page);
  await page.getByLabel("Question", { exact: true }).fill("What volume is needed?");
  await chooseKind(page, "number");
  await page.getByTestId("number-right").fill("0.250");
  await page.getByTestId("number-unit-on").selectOption("on");
  await page.getByTestId("number-unit").fill("beakers");
  // Nothing to convert beakers to.
  await expect(page.getByTestId("number-convert")).toHaveCount(0);
  await page.getByTestId("number-unit").fill("L");
  const tryWith = async (text: string, result: string) => {
    await page.getByTestId("number-try").fill(text);
    await expect(page.getByTestId("number-try-result")).toHaveText(result);
  };
  await tryWith("0.250 liters", "✓ Right");
  await tryWith("250. mL", "✗ Not quite.");
  await page.getByTestId("number-convert").check();
  await tryWith("250. mL", "✓ Right");
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
  const row = page.locator("li", { hasText: "What volume is needed?" }).first();
  await row.locator("summary").click();
  await expect(row.getByTestId("number-key")).toContainText("units: L, or the same amount in other units");
  await row.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByTestId("number-convert").filter({ visible: true })).toBeChecked();
});

test("3. a selected word becomes a blank; a word bank; partial points off, and a share for wrong units", async ({ page }) => {
  await newQuestion(page);
  await chooseKind(page, "blanks");
  await page.getByLabel("Question", { exact: true }).click();
  await page.keyboard.type("Table salt is ionic");
  await page.keyboard.press(process.platform === "darwin" ? "Alt+Shift+ArrowLeft" : "Control+Shift+ArrowLeft"); // One word back.
  await page.getByTestId("add-blank").click();
  await expect(page.getByTestId("blank-answer-1-1")).toHaveValue("ionic");
  await page.getByTestId("blank-kind-1").selectOption("bank");
  await expect(page.getByTestId("blank-bank-1")).toHaveValue("ionic");
  await expect(page.getByTestId("bank-problem")).toHaveText("The word bank needs at least 2 different words. Add an extra wrong word.");
  await page.getByTestId("blank-extra-1").fill("covalent, metallic");
  await expect(page.getByTestId("bank-problem")).toHaveCount(0);

  // Tapping a word fills the empty blank; the menu says the same.
  const tryIt = page.getByTestId("blanks-try");
  const bank = tryIt.getByTestId("word-bank");
  await expect(bank.getByRole("button")).toHaveText(["covalent", "ionic", "metallic"]);
  await bank.getByRole("button", { name: "ionic" }).click();
  await expect(tryIt.getByTestId("blank-1")).toHaveValue("ionic");
  await tryIt.getByTestId("blanks-try-check").click();
  await expect(tryIt.getByTestId("blanks-try-result")).toHaveText("✓ Right");

  await expect(page.getByTestId("partial-points")).toContainText("Partial points on tests: on");
  await page.getByTestId("partial-points-switch").uncheck();
  await expect(page.getByTestId("partial-points")).toContainText("Every blank must be right to earn the points.");
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
  const row = page.locator("li", { hasText: "Table salt is" }).first();
  await row.locator("summary").click();
  await expect(row.getByTestId("blanks-key")).toContainText("Blank 1: ionic (from the word bank; extra words: covalent, metallic)");
  await expect(row.getByTestId("no-partial-points")).toBeVisible();
  await row.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByTestId("partial-points-switch").filter({ visible: true })).not.toBeChecked();
  await expect(page.getByTestId("blank-extra-1").filter({ visible: true })).toHaveValue("covalent, metallic");

  await page.goto(`/classes/${c.courseId}/skills/${c.otherSkillId}/questions/new`);
  await page.getByLabel("Question", { exact: true }).fill("How much is left?");
  await chooseKind(page, "number");
  await page.getByTestId("number-right").fill("2.0");
  await expect(page.getByTestId("number-share")).toHaveCount(0);
  await page.getByTestId("number-unit-on").selectOption("on");
  await page.getByTestId("number-unit").fill("g");
  await page.getByTestId("number-share").selectOption("50");
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page).toHaveURL(/#q-[0-9a-f-]{36}$/);
  const numberRow = page.locator("li", { hasText: "How much is left?" }).first();
  await numberRow.locator("summary").click();
  await expect(numberRow.getByTestId("number-key")).toContainText("the right number with the units off earns 50% on tests");
});

test("4. on a phone: ± and × 10ⁿ under the box, for the number and its power", async ({ browser }) => {
  const phone = await browser.newContext({ ...devices["Pixel 7"], storageState: { cookies: [], origins: [] } });
  const page = await phone.newPage();
  await signIn(page, c.studentEmail);
  await page.goto(`/assignments/${c.assignmentId}`);
  await page.getByRole("button", { name: /^(Start|Continue) practice$/ }).click();
  await expect(page).toHaveURL(/\/attempts\//);
  await closeTour(page);
  const run = page.getByRole("button", { name: "Start run" });
  if (await run.isVisible().catch(() => false)) await run.click();
  await expect(page.getByTestId("prompt")).toBeVisible();

  const read = page.getByTestId("number-answer-read");
  const sign = page.getByTestId("number-key-sign");
  await page.getByTestId("number-answer-value").tap();
  await page.keyboard.type("2.50");
  await sign.tap();
  await expect(read).toHaveText("You entered: −2.50");
  await expect(page.getByTestId("number-answer-value")).toBeFocused();
  await sign.tap();
  await page.getByTestId("number-key-power").tap();
  await expect(page.getByTestId("number-answer-exponent")).toBeFocused();
  await page.keyboard.type("1");
  await sign.tap();
  await expect(read).toHaveText("You entered: 2.50 × 10⁻¹");
  await page.screenshot({ path: test.info().outputPath("phone-keys.png") });
  await phone.close();
});
