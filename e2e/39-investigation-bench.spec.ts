import { expect, test, type Page } from "@playwright/test";
import type { Jar } from "../lib/labs/investigation/constants";
import { enterInvestigation, planTest, ruleOut, startCase, stillPossible } from "./investigation";
import { authFile } from "./seed-data";

// The unlabeled jar's 3D bench (docs/labs/investigation-lab.md), as a
// teacher's preview: a whole test done on the bench itself, by clicking the
// things on it. The rest of the lab is in 89-investigation-lab.spec.ts,
// which doesn't need a graphics card.

test.use({
  storageState: authFile("teacher"),
  // The 3D labs need the GPU (as e2e/30).
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

type Lab = { __labState(): { jar: Jar; state: { bench: { log: string[] } } }; __labAt(id: string): { x: number; y: number } | null };
const lab = <T>(page: Page, read: "jar" | "log") =>
  page.evaluate((r) => (r === "jar" ? (window as unknown as Lab).__labState().jar : (window as unknown as Lab).__labState().state.bench.log), read) as Promise<T>;

/** Clicks a thing on the bench, where it's drawn, until the lab has used it (the one before may still be moving). */
async function use(page: Page, tool: string, times: number) {
  await expect(async () => {
    const at = await page.evaluate((id) => (window as unknown as Lab).__labAt(id), tool);
    await page.mouse.click(at!.x, at!.y);
    expect((await lab<string[]>(page, "log")).length).toBe(times);
  }).toPass({ timeout: 40_000, intervals: [1500] });
}

test("water on the 3D bench: pour, stir, see it, and rule out", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/labs/unlabeled-jar/lab?mode=guided&preview=1&dev=1&jar=CaCO3");
  await enterInvestigation(page);
  await expect(page.getByTestId("lab-3d").locator("canvas").first()).toBeVisible();
  await expect(page.getByTestId("save-note")).toHaveText("Preview: nothing is saved.");
  const jar = await lab<Jar>(page, "jar");
  await startCase(page);
  await planTest(page, "water", jar);
  await page.getByTestId("run-test").click();
  let used = 0;
  for (const tool of ["powder", "water", "rod"]) await use(page, tool, (used += 1));
  await expect(page.getByTestId("write-observed")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("observed-n").check();
  await page.getByTestId("write-observed").click();
  await ruleOut(page, "water", jar);
  expect(await stillPossible(page)).toEqual(["CaCO3"]);
  expect(errors).toEqual([]);
});
