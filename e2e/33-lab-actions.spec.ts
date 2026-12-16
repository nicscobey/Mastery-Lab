import { expect, test } from "@playwright/test";
import { authFile } from "./seed-data";

// The titration lab's bench actions through the real page, now that what
// each does (and why one is refused) lives in the pure model
// (lib/labs/titration/model.ts): each refusal still gives its note, and
// each action still happens when the hand does it. Free play, in a
// teacher's Preview with the test hooks (?dev=1: window.__labAct).

test.use({
  storageState: authFile("teacher"),
  // The 3D lab needs the GPU (as e2e/30): the headless shell draws too slowly to load it.
  channel: "chromium",
  launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
});

type Act = { goggles(): void; naoh(): void; hcl(): void; indicator(id: string): void; newTrial(): void };

test("bench actions: refusals say why, and each action happens", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/labs/titration/lab?mode=free&preview=1&dev=1");
  await page.getByTestId("enter-free-play").click();
  const start = page.getByTestId("lab-start");
  await expect(start).toBeEnabled({ timeout: 90_000 });
  await start.click();
  const toast = page.getByTestId("lab-toast");
  const act = async (name: keyof Act, arg?: string) => {
    await page.evaluate(([n, a]) => {
      const labAct = (window as unknown as { __labAct: Record<string, (x?: string) => void> }).__labAct;
      labAct[n](a);
    }, [name, arg] as const);
  };
  // Each hand action takes a few seconds; the next waits until the hand is back.
  const handBack = () => page.waitForTimeout(5200);

  // The stopcock with an empty burette (keyboard: ] opens it a little).
  await page.keyboard.press("]");
  await expect(toast).toHaveText("The burette is empty. Click the NaOH bottle to fill it first.");

  await act("goggles");
  await expect(toast).toHaveText("Goggles on.", { timeout: 5000 });
  await handBack();

  // One click on a bottle tries to add it (no sample yet).
  await act("indicator", "phenolphthalein");
  await expect(toast).toHaveText("The flask is empty. Pipette the acid in first.");

  await act("hcl");
  await handBack();
  await act("hcl");
  await expect(toast).toHaveText("The flask already has its sample. Click New trial for a fresh one.");

  await act("indicator", "phenolphthalein");
  await expect(toast).toHaveText("Added 2 drops of phenolphthalein.", { timeout: 5000 });
  await handBack();
  await act("indicator", "phenolphthalein");
  await expect(toast).toHaveText("This flask already has phenolphthalein. Start a new trial for a fresh flask.");

  await act("naoh");
  await handBack();
  await act("naoh");
  await expect(toast).toHaveText("The burette is already filled. Click New trial for a refill.");

  await act("newTrial");
  await expect(toast).toHaveText("Fresh 25.00 mL sample in a clean flask; burette refilled to 0.00 mL.");

  // A click while the hand is busy isn't refused: it's done once the hand is free.
  // The second indicator plays faster than the first (about 1.4 s to the drops, not 2.25 s).
  const added = Date.now();
  await act("indicator", "phenolphthalein");
  await act("hcl");
  await expect(toast).toHaveText("Added 2 drops of phenolphthalein.", { timeout: 5000 });
  expect(Date.now() - added).toBeLessThan(2200);
  await expect(toast).toHaveText("The flask already has its sample. Click New trial for a fresh one.", { timeout: 5000 });
});
