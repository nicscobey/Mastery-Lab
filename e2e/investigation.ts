import { expect, type Page } from "@playwright/test";
import { massAfter, massBefore } from "../lib/labs/investigation/bench";
import { SUB, fits, gasOf, shows } from "../lib/labs/investigation/chem";
import { CASE_CHECK, INTRO_CHECKS, TEST_CHECKS } from "../lib/labs/investigation/checks";
import { SUBSTANCES, type Jar, type SubId, type TestId } from "../lib/labs/investigation/constants";
import { rightOption, toolOrder, wrongOption } from "../lib/labs/investigation/test/play";

// Plays the unlabeled jar through its notebook, as a student would, for the
// browser tests (39-investigation-lab.spec.ts).

export const PROOF = "If the jar held the other one, the test would have shown something else. I measured a different mass, so it can’t be that one.";

const id = (page: Page, name: string) => page.getByTestId(name);
const click = (page: Page, name: string) => id(page, name).click();

/** From the lab's start card to its first page (or the page it was left on). */
export async function enterInvestigation(page: Page) {
  await click(page, "enter-lab");
  await expect(id(page, "lab-start")).toBeEnabled({ timeout: 60_000 });
  await click(page, "lab-start");
  await expect(id(page, "lab-loading")).toHaveCount(0);
}

export async function answerCheck(page: Page, check: string, wrongFirst = false) {
  if (wrongFirst) {
    await click(page, `check-${check}-${wrongOption(check)}`);
    await expect(id(page, `check-${check}-help`)).toBeVisible();
  }
  await click(page, `check-${check}-${rightOption(check)}`);
  await expect(id(page, `check-${check}`)).toHaveAttribute("data-right", "true");
}

export async function startCase(page: Page, wrongFirst = false) {
  for (const c of INTRO_CHECKS) await answerCheck(page, c.id, wrongFirst);
  await click(page, "start-case");
  await expect(id(page, "notebook")).toHaveAttribute("data-stage", "pick");
}

/** Which substances the notebook still has on its list. */
export async function stillPossible(page: Page): Promise<SubId[]> {
  const out = await Promise.all(SUBSTANCES.map((x) => id(page, `suspect-${x}`).getAttribute("data-out")));
  return SUBSTANCES.filter((_, i) => out[i] === null);
}

/** Picks a test, predicts it (`wrongFirst`: the other way round first) and answers its check, up to "Go to the bench". */
export async function planTest(page: Page, t: TestId, jar: Jar, wrongFirst = false) {
  const left = await stillPossible(page);
  await click(page, `pick-${t}`);
  if (wrongFirst) {
    for (const x of left) await id(page, `predict-${x}-${shows(t, x) ? "n" : "y"}`).check();
    await click(page, "check-predictions");
    await expect(id(page, `why-${left[0]}`)).toBeVisible();
  }
  for (const x of left) {
    await id(page, `predict-${x}-${shows(t, x) ? "y" : "n"}`).check();
    if (t === "weigh" && SUB[x].molarMass) await id(page, `grams-${x}`).fill(gasOf(x, jar.powderG).toPrecision(3));
  }
  await click(page, "check-predictions");
  await answerCheck(page, TEST_CHECKS[t].before.id, wrongFirst);
}

/** At the bench: every tool in order, then what was seen or measured. */
export async function doTest(page: Page, t: TestId, jar: Jar) {
  await click(page, "run-test");
  const before = massBefore(jar).toFixed(2);
  const after = massAfter(jar).toFixed(2);
  const write = async (mass: string, text: string) => {
    await id(page, `mass-${mass}`).fill(text);
    await click(page, `write-${mass}`);
  };
  for (const tool of toolOrder(t, jar.jar)) {
    await click(page, `tool-${tool}`);
    if (t === "weigh" && tool === "powder") await write("before", before);
  }
  if (t === "weigh") {
    await expect(id(page, "mass-after")).toBeVisible({ timeout: 65_000 });
    await write("after", after);
    await write("lost", `${before} - ${after}`);
  } else {
    await expect(id(page, "write-observed")).toBeVisible({ timeout: 65_000 });
    await id(page, `observed-${shows(t, jar.jar) ? "y" : "n"}`).check();
    await click(page, "write-observed");
  }
  await expect(id(page, "rule-out")).toBeVisible();
}

export async function ruleOut(page: Page, t: TestId, jar: Jar, wrongFirst = false) {
  const left = await stillPossible(page);
  await answerCheck(page, TEST_CHECKS[t].after.id, wrongFirst);
  const out = left.filter((x) => !fits(t, x, jar.jar));
  for (const x of out) await id(page, `rule-${x}`).check();
  await click(page, out.length ? "rule-out-ticked" : "rule-out-none");
}

export async function runTest(page: Page, t: TestId, jar: Jar, wrongFirst = false) {
  await planTest(page, t, jar, wrongFirst);
  await doTest(page, t, jar);
  await ruleOut(page, t, jar, wrongFirst);
}

/** Fills the case and hands it in. `last`: the last one ruled out, and by which test. */
export async function handInCase(page: Page, jar: Jar, last: { run: SubId; by: TestId }, proof = PROOF) {
  await answerCheck(page, CASE_CHECK.id);
  await id(page, "case-who").selectOption(jar.jar);
  await id(page, "case-run").selectOption(last.run);
  await id(page, "case-by").selectOption(last.by);
  await id(page, "case-proof").fill(proof);
  await click(page, "hand-in-case");
  await click(page, "hand-in-yes");
  await expect(id(page, "investigation-report")).toBeVisible({ timeout: 20_000 });
}
