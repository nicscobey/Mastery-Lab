import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { Jar, SubId, TestId } from "../lib/labs/investigation/constants";
import { closeTour, settled } from "./helpers";
import { PROOF, answerCheck, doTest, enterInvestigation, handInCase, planTest, ruleOut, runTest, startCase, stillPossible } from "./investigation";
import { authFile, seed } from "./seed-data";

// The unlabeled jar (docs/labs/investigation-lab.md), from assigning it to its
// score: a student does it and leaves partway, comes back to the same place,
// hands it in and waits; the teacher reads the proof and gives it points; the
// score is in Grades and the student sees the note. Then a phone, and a redo.
//
// The bench is turned off (as on a computer that can't draw 3D), so every
// test is done with the notebook's buttons and this runs in the cloud checks.
// The 3D bench is in 39-investigation-bench.spec.ts, on the Mac.

test.describe.configure({ mode: "serial" });

const LAB = "The unlabeled jar";
const { chem, students } = seed;
const [p2, p3] = chem.periods;
const script = (name: string, ...args: string[]) => execFileSync("node", [path.join(__dirname, name), ...args], { encoding: "utf8" }).trim();
const jarOf = (studentId: string) => JSON.parse(script("jar-of.mjs", studentId)) as Jar;

const no3D = (page: Page) =>
  page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith("webgl") ? null : real.call(this, kind, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });

let assignment = { p2: "", p3: "" };

/** Tests in this order until one substance is left. Returns the last one ruled out, and by which test. */
async function solve(page: Page, jar: Jar, tests: TestId[], wrongFirst = false) {
  let last: { run: SubId; by: TestId } | null = null;
  for (const t of tests) {
    const before = await stillPossible(page);
    if (before.length === 1) break;
    await runTest(page, t, jar, wrongFirst);
    const now = await stillPossible(page);
    last = { run: before.filter((x) => !now.includes(x)).at(-1) ?? last!.run, by: t };
  }
  expect(await stillPossible(page)).toEqual([jar.jar]);
  return last!;
}

const labRow = (page: Page) => page.getByTestId("student-assignment").filter({ has: page.getByRole("link", { name: LAB, exact: true }) });

test.beforeAll(() => {
  const [a, b] = script("assign-lab.mjs", "unlabeled-jar", `${p2.id},${p3.id}`, "graded").split("\n");
  assignment = { p2: a, p3: b };
});

test.describe("the student", () => {
  test.use({ storageState: authFile("student") });
  test.beforeEach(({ page }) => no3D(page));

  test("does part of it, leaves, and comes back to the same place", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`/labs/unlabeled-jar?assignment=${assignment.p2}`);
    await expect(page.getByTestId("lab-assignment-banner")).toBeVisible();
    await page.getByTestId("lab-enter").click();
    await enterInvestigation(page);
    await startCase(page, true);
    const jar = jarOf(students.avery.id);
    // A first jar is one of the two that only a mass can tell apart.
    expect(["Na2CO3", "NaHCO3"]).toContain(jar.jar);
    await runTest(page, "acid", jar);
    const left = await stillPossible(page);
    expect(left).toEqual(["Na2CO3", "NaHCO3", "CaCO3"]);
    // Halfway through planning the next one, with something ticked and its check answered.
    await planTest(page, "weigh", jar);
    await expect(page.getByTestId("save-note")).toHaveCount(0);

    await page.reload();
    await enterInvestigation(page);
    expect(await stillPossible(page)).toEqual(left);
    // The powder's name is nowhere in what the server sent.
    expect(await page.evaluate(() => (window as unknown as { __labState?: unknown }).__labState)).toBeUndefined();

    await page.goto("/my-work");
    await expect(labRow(page).getByRole("link", { name: `Resume: ${LAB}` })).toBeVisible();
  });

  test("finishes, hands it in, and it waits for the teacher", async ({ page }) => {
    test.setTimeout(180_000);
    const jar = jarOf(students.avery.id);
    await page.goto("/my-work");
    await labRow(page)
      .getByRole("link", { name: `Resume: ${LAB}` })
      .click();
    await enterInvestigation(page);
    // The plan is as it was left: its predictions and its check done, next the bench.
    await doTest(page, "weigh", jar);
    await ruleOut(page, "weigh", jar);
    expect(await stillPossible(page)).toEqual([jar.jar]);
    await handInCase(page, jar, { run: "CaCO3", by: "weigh" });
    await expect(page.getByTestId("investigation-report")).toContainText("so far");
    await page.goto("/my-work");
    await expect(page.getByText("your teacher reads it next").first()).toBeVisible();
  });
});

test.describe("another student", () => {
  test.use({ storageState: authFile("lena"), viewport: { width: 390, height: 780 } });
  test.beforeEach(({ page }) => no3D(page));

  test("does all of it on a phone, with nothing off the side", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`/labs/unlabeled-jar?assignment=${assignment.p3}`);
    await page.getByTestId("lab-enter").click();
    await enterInvestigation(page);
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await fits();
    await startCase(page);
    const jar = jarOf(students.lena.id);
    const last = await solve(page, jar, ["water", "acid", "weigh"]);
    await fits();
    await handInCase(page, jar, last);
    await fits();
  });
});

test.describe("the teacher", () => {
  test.use({ storageState: authFile("teacher") });

  test("reads the proofs one after another from Needs grading, and the score is in Grades", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/needs-grading");
    await closeTour(page);
    const item = page.getByTestId("to-grade-item").filter({ hasText: LAB }).first();
    await expect(item).toBeVisible();
    await item.getByRole("link", { name: /^Read/ }).click();

    // The page before stays in the background after moving on, so only what shows counts.
    const show = (id: string) => page.getByTestId(id).filter({ visible: true });
    // Oldest first: Avery's.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(students.avery.name);
    const reading = show("read-proof");
    await expect(reading).toContainText(PROOF);
    await show("save-next").click();
    await expect(show("reading-message")).toContainText("Choose how many points");
    await reading.getByText("1.5", { exact: true }).click();
    await show("proof-note").fill("Say what the mass would have been.");
    await expect(show("new-total")).toContainText("Score:");
    await settled(page);
    await show("save-next").click();

    await expect(page.getByRole("heading", { level: 1 })).toContainText(students.lena.name);
    await expect(reading.getByTestId("points-2")).not.toBeChecked();
    await reading.getByText("2", { exact: true }).first().click();
    await show("save-next").click();
    await expect(page).toHaveURL(/\/classes\/[^/]+\/labs\//);
    await expect(show("lab-result-row").filter({ hasText: students.lena.name })).toContainText("100%");

    await page.goto(`/classes/${chem.id}/grades?period=${p3.id}&unit=all`);
    const headers = page.getByTestId("grades-column");
    const index = (await headers.allTextContents()).findIndex((n) => n.includes(LAB));
    expect(index).toBeGreaterThanOrEqual(0);
    const row = page.getByTestId("grades-row").filter({ has: page.getByRole("rowheader", { name: students.lena.name, exact: true }) });
    await expect(row.getByTestId("grades-cell").nth(index)).toHaveText(/100%/);
  });
});

test.describe("afterwards", () => {
  test.use({ storageState: authFile("student") });
  test.beforeEach(({ page }) => no3D(page));

  test("the student sees the points and the note, and a redo is a new jar", async ({ page }) => {
    const first = jarOf(students.avery.id);
    await page.goto(`/labs/unlabeled-jar?assignment=${assignment.p2}`);
    await page
      .getByRole("link", { name: /report/i })
      .first()
      .click();
    const report = page.getByTestId("investigation-report");
    await expect(report).toContainText("Say what the mass would have been.");
    await expect(report).toContainText("1.5 of 2");

    await page.goto(`/labs/unlabeled-jar?assignment=${assignment.p2}`);
    await page.getByTestId("lab-enter").click();
    await enterInvestigation(page);
    await expect.poll(() => jarOf(students.avery.id).jar).not.toBe(first.jar);
    await answerCheck(page, "molecular");
  });
});
