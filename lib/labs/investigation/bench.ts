import type { Jar, SubId, TestId } from "./constants";
import { SUB, lostOf, shows } from "./chem";

// The bench's rules: what each tool does to the powder, and why some things
// have to wait. No drawing here (app/ui/labs/investigation/bench-view.tsx).

export const TOOL_IDS = ["powder", "water", "rod", "filter", "acid", "carbonate", "tester", "burner", "wire", "dish"] as const;
export type ToolId = (typeof TOOL_IDS)[number];
export const isTool = (x: unknown): x is ToolId => TOOL_IDS.includes(x as ToolId);

/** `use`: on its button. `did`: in the list of what's been done. */
const TOOLS: Record<ToolId, { use: string; did: string }> = {
  powder: { use: "Scoop in powder", did: "Put a spoonful of powder in the beaker" },
  water: { use: "Pour in water", did: "Poured in water" },
  rod: { use: "Stir", did: "Stirred it" },
  filter: { use: "Filter it", did: "Filtered it" },
  acid: { use: "Add HCl", did: "Dripped in hydrochloric acid" },
  carbonate: { use: "Add Na₂CO₃ solution", did: "Poured in sodium carbonate solution" },
  tester: { use: "Dip in the two wires", did: "Dipped in the two wires" },
  burner: { use: "Light the burner", did: "Lit the burner" },
  wire: { use: "Dip the loop, then heat it", did: "Dipped the loop and held it in the flame" },
  dish: { use: "Tip the dish into the acid", did: "Tipped the powder into the acid" },
};
export const toolText = (t: TestId | null, a: ToolId) => (a === "powder" && t === "weigh" ? "Scoop powder into the dish" : TOOLS[a].use);
export const doneText = (t: TestId, a: ToolId, powderG: number) => (a === "powder" && t === "weigh" ? `Put ${powderG.toFixed(2)} g of powder in the small dish` : TOOLS[a].did);

/** Which test a thing on the bench belongs to, when the student picks a test by clicking it. */
export const TEST_OF: Partial<Record<ToolId | "balance", TestId>> = { rod: "water", water: "water", filter: "mix", acid: "acid", carbonate: "mix", tester: "conduct", burner: "flame", wire: "flame", balance: "weigh" };
const LAST: Record<TestId, ToolId> = { water: "rod", conduct: "tester", acid: "acid", mix: "carbonate", flame: "wire", weigh: "dish" };
/** Seconds from the last action until there's something to write down. */
export const SETTLE: Record<TestId, number> = { water: 4.2, conduct: 2, acid: 2.6, mix: 3, flame: 3.4, weigh: 7 };
export const AIM: Record<TestId, string> = {
  water: "see if the powder dissolves",
  conduct: "see if the powder’s solution lights the bulb",
  acid: "see if acid makes the powder bubble",
  mix: "see if a new solid forms when two clear solutions mix",
  flame: "see what color the powder’s solution turns the flame",
  weigh: "find how many grams of CO₂ escape",
};
export const HOW_TO: Record<TestId, string[]> = {
  water: ["Scoop some powder into the beaker.", "Pour in water.", "Stir, and watch the bottom of the beaker."],
  conduct: ["Scoop powder into the beaker, pour in water, and stir.", "If any solid is left, filter it out.", "Dip the two wires in the clear liquid and watch the bulb."],
  acid: ["Scoop some dry powder into the beaker.", "Drip in hydrochloric acid, and watch for bubbles."],
  mix: ["Scoop powder into the beaker, pour in water, and stir.", "If any solid is left, filter it out. You need a clear liquid to start with.", "Pour in the sodium carbonate solution, and watch for a new solid."],
  flame: ["Scoop powder into the beaker, pour in water, and stir.", "Light the burner, and notice the flame is blue.", "Dip the wire loop in the liquid and hold it in the flame."],
  weigh: ["Scoop powder into the small dish on the balance.", "Write down the mass before.", "Tip the dish into the acid. The balance reads less as gas escapes.", "When the number stops changing, write down the mass after.", "Subtract to find the mass that escaped."],
};
const NOT_HERE: Record<TestId, string> = {
  water: "This test only needs powder, water and something to stir with.",
  conduct: "This test is about whether the powder’s solution carries a current.",
  acid: "This test is dry powder and acid, and nothing else.",
  mix: "This test mixes a clear solution of the powder with sodium carbonate solution.",
  flame: "This test is about the color of a flame.",
  weigh: "This test all happens on the balance.",
};
const USES: Record<TestId, readonly ToolId[]> = {
  water: ["powder", "water", "rod"],
  conduct: ["powder", "water", "rod", "filter", "tester"],
  acid: ["powder", "acid"],
  mix: ["powder", "water", "rod", "filter", "carbonate"],
  flame: ["powder", "water", "rod", "filter", "burner", "wire"],
  weigh: ["powder", "dish"],
};
/** The tools offered as buttons in a test: all that are out on the bench, wrong ones too. */
export const toolsFor = (t: TestId): ToolId[] => (t === "weigh" ? ["powder", "water", "rod", "dish"] : TOOL_IDS.filter((a) => a !== "dish"));

/** The bench in one test: what's been done, in order, and whether the mass before has been written down. */
export type Bench = { log: ToolId[]; done: boolean; beforeOk: boolean; afterOk: boolean; subtractMisses: number; steps: boolean };
export const cleanBench = (steps = false): Bench => ({ log: [], done: false, beforeOk: false, afterOk: false, subtractMisses: 0, steps });
export const soluble = (jar: SubId) => shows("water", jar);

export const massBefore = (j: Jar) => j.baseG + j.powderG;
export const massAfter = (j: Jar) => massBefore(j) - lostOf(j.jar, j.powderG);

/** Using tool `a` in test `t`: the bench after it, or the reason it has to wait. */
export function applyTool(t: TestId, b: Bench, jar: SubId, a: ToolId): { bench: Bench } | { why: string } {
  const did = (x: ToolId) => b.log.includes(x);
  const no = (why: string) => ({ why });
  if (b.done) return no("You have your result. Write it down below, or do the test again with a clean beaker.");
  if (!USES[t].includes(a)) return no(`You don’t need that here. ${NOT_HERE[t]}`);
  if (a === "powder" && did("powder")) return no(t === "weigh" ? "The powder is already in the dish." : "There’s already enough powder in the beaker.");
  if (a === "water" && did("water")) return no("There’s already plenty of water in the beaker.");
  if (a === "rod" && !(did("powder") && did("water"))) {
    const one = did("powder") || did("water");
    return no(`Stir once there’s powder and water in the beaker. ${did("powder") ? "The water" : did("water") ? "The powder" : "Both"} still ${one ? "has" : "have"} to go in.`);
  }
  if (a === "rod" && did("rod")) return no("You’ve already stirred it. Nothing more will change.");
  if (a === "filter") {
    if (did("filter")) return no("You’ve already filtered it. The liquid is clear.");
    if (!(did("powder") && did("water"))) return no("There’s no mixture to filter yet.");
    if (!did("rod")) return no("Stir first, so anything that can dissolve has the chance to.");
  }
  if (a === "tester" || a === "carbonate" || a === "wire") {
    if (!did("powder")) return no("The powder isn’t in the beaker yet, so this wouldn’t tell you anything about it.");
    if (!did("water"))
      return no(
        a === "tester"
          ? "A dry powder never conducts, even an ionic one, because its ions can’t move. Add water first."
          : a === "wire"
            ? "Dry powder falls off the loop. Add water, so the loop can pick up some of the solution."
            : "Two solutions have to mix, and the powder is still dry. Add water first.",
      );
    if (!did("rod")) return no("Most of the powder is still sitting at the bottom. Stir it first.");
  }
  if (a === "carbonate" && !soluble(jar) && !did("filter")) return no("There’s still solid in the beaker, so you couldn’t tell if a new solid formed. Filter it first.");
  if (a === "burner" && did("burner")) return no("The burner is already lit.");
  if (a === "wire" && !did("burner")) return no("The burner isn’t lit yet.");
  if (a === "acid" && !did("powder")) return no("There’s nothing in the beaker for the acid to react with yet.");
  if (a === "dish" && !did("powder")) return no("The dish is still empty. Put the powder in it first.");
  if (a === "dish" && !b.beforeOk) return no("Write down the mass before you tip it in. You can’t go back and get it later.");
  return { bench: { ...b, log: [...b.log, a], done: a === LAST[t] } };
}

/** What the balance shows, `s` seconds after the powder went into the acid. `log` is what the bench has played so far. */
export function reading(j: Jar, log: readonly ToolId[], s: number): { grams: number; steady: boolean } {
  if (!log.includes("powder")) return { grams: j.baseG, steady: true };
  if (!log.includes("dish")) return { grams: massBefore(j), steady: true };
  const end = massAfter(j);
  if (s > 6.6) return { grams: end, steady: true };
  const left = SUB[j.jar].molarMass ? Math.exp(-Math.max(0, s - 0.7) / 1.05) : 0;
  return { grams: end + (massBefore(j) - end) * left, steady: false };
}
