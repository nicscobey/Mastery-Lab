import type { Line } from "../core/guide";
import { AMMONIA, LIMIT_PROBLEMS, MASS_PROBLEMS, WORKED, WORKED_LIMIT, YIELD_PROBLEMS, equationText, limitingOf, massMass, r2dp, r3, ratioOf, saltReaction, sig, type LimitProblem, type Limiting, type MassMass, type MassProblem, type YieldProblem } from "./chem";
import { ACID, CARBONATE_G, NACL_MOLAR_MASS } from "./constants";
import { feel, looksDry, variantOf, type Action, type Bench, type DishAt } from "./model";
import { STEPS, THIRD_HEATING, constantMass } from "./steps";

// The guided run, as data (docs/labs/stoichiometry-lab.md, "The playable
// version"): bench steps from steps.ts, with the class notes' mole table
// taught in between. Every sum is shown worked first, on the ammonia
// example, then done with the student's own numbers, then alone at the end.
// A wrong answer is met with what that mistake was and how to put it right.

export type Text = string | ((b: Bench) => string);
export type Say = Omit<Line<Bench>, "text"> & {
  text: Text;
  /** How much of the worked example shows with this line. */
  stage?: number;
};

export type Field = {
  id: string;
  label: string;
  right: string;
  help: (given: string) => string;
  /** The right method carried on from an earlier wrong number: what it gives, and a note saying so. */
  follows?: (given: Record<string, string>) => { right: number; note: string } | null;
} & ({ kind: "choice"; choices: readonly string[] } | { kind: "number"; unit: string; within: number });

export type Problem = { kind: "mass"; p: MassProblem } | { kind: "limit"; p: LimitProblem } | { kind: "yield"; p: YieldProblem };
/** The card beside the bench. `worked`: while Salty explains; `own`: while the student fills it in. */
export type CardKind = "equation" | "mass" | "limit" | "yield" | "live" | null;

export type PartId = "weigh" | "predict" | "react" | "limiting" | "dry" | "yield" | "alone";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "weigh", name: "Weigh" },
  { id: "predict", name: "Predict" },
  { id: "react", name: "React" },
  { id: "limiting", name: "Limiting reactant" },
  { id: "dry", name: "Dry" },
  { id: "yield", name: "Percent yield" },
  { id: "alone", name: "On your own" },
];

export type LabStep = {
  id: string;
  part: PartId;
  say: Say[];
  task: string;
  line: Say;
  then?: Say[];
  /** A bench step: when it's done, what's allowed, and where the dish goes. */
  done?: (b: Bench) => boolean;
  allow?: readonly Action["type"][];
  to?: DishAt;
  /** A card step: done when these are answered. */
  fields?: (b: Bench) => Field[];
  ask?: string;
  /** Shown while Salty explains, and while the student works. */
  worked?: CardKind;
  own?: CardKind;
  problem?: Problem;
  /** One try, then the answer is explained: the only part that's scored. */
  final?: boolean;
  /** A second problem like the step named, only for a student who missed something in it. */
  again?: string;
};

const happy = (text: Text): Say => ({ text, mood: "happy" });
const cheer = (text: Text): Say => ({ text, mood: "excited", gesture: "cheer" });
const tell = (text: Text, stage?: number): Say => ({ text, mood: "confident", stage });
const focused = (text: Text, at?: string): Say => ({ text, mood: "focused", ...(at ? { at, gesture: "point" as const } : {}) });

// ---------------------------------------------------------------- the student's own numbers

/** Grams of carbonate, from the two weighings. */
export const ownGrams = (b: Bench) => r2dp((b.rows.dishCarbonateG ?? 0) - (b.rows.dishG ?? 0));
export const ownMass = (b: Bench): MassMass => massMass(saltReaction(b.r.variant), 0, 2, ownGrams(b));
/** One squeeze of the acid bottle, in moles of HCl. */
export const SQUEEZE_MOL = (ACID.squeezeML / 1000) * ACID.molar;
export const squeezes = (b: Bench) => Math.round(b.acidMol / SQUEEZE_MOL);
export const ownLimit = (b: Bench): Limiting => limitingOf(saltReaction(b.r.variant), 2, ownMass(b).mol, r3(b.acidMol));
export const ownActual = (b: Bench) => r2dp((b.rows.dryG.at(-1) ?? 0) - (b.rows.dishG ?? 0));
export const ownPercent = (b: Bench) => r3((ownActual(b) / ownMass(b).toGrams) * 100);

// ---------------------------------------------------------------- what a mistake was

const near = (given: string, n: number, share = 0.012) => Math.abs(Number(given) - n) <= Math.abs(n) * share + 1e-9;
const num = (id: string, label: string, unit: string, right: number, within: number, help: (g: string) => string, written = sig(right)): Field => ({ id, label, kind: "number", unit, right: written, within, help });
const share = (n: number) => Math.abs(n) * 0.0101;

function molesField(id: string, m: MassMass): Field {
  const x = m.reaction.species[m.from];
  return num(id, `Moles of ${x.formula}`, "mol", m.mol, share(m.mol), (g) => {
    const how = `${sig(m.grams)} g ÷ ${x.molarMass.toFixed(2)} g/mol = ${sig(m.mol)} mol.`;
    if (near(g, m.grams * x.molarMass)) return `You multiplied. To go from grams to moles, divide by the molar mass: ${how}`;
    if (near(g, x.molarMass / m.grams)) return `That's the molar mass divided by the grams, upside down. Put the grams first: ${how}`;
    if (near(g, m.grams, 0.001)) return `That's the mass in grams. Divide it by the molar mass, the grams in one mole: ${how}`;
    return `Divide the grams by the molar mass: ${how}`;
  });
}
/** The small numbers inside a formula. */
const subscripts = (formula: string) => [...formula.matchAll(/[₀-₉]+/g)].map((x) => Number([...x[0]].map((c) => c.charCodeAt(0) - 0x2080).join("")));
/** Did a mole ratio get a subscript in it, instead of a coefficient? Says which. */
function usedSubscript(given: string, mol: number, a: { formula: string; coef: number }, z: { formula: string; coef: number }): string | null {
  const said = (n: number, x: { formula: string; coef: number }) => `The ${n} in ${x.formula} is a subscript: it counts atoms. The coefficient of ${x.formula} is ${x.coef}${x.coef === 1 ? ", because no number is in front" : ", the number in front"}.`;
  for (const n of subscripts(z.formula)) if (n !== z.coef && near(given, (mol * n) / a.coef)) return said(n, z);
  for (const n of subscripts(a.formula)) if (n !== a.coef && near(given, (mol * z.coef) / n)) return said(n, a);
  for (const n of subscripts(z.formula)) for (const k of subscripts(a.formula)) if (near(given, (mol * n) / k)) return n !== z.coef ? said(n, z) : said(k, a);
  return null;
}
/** Moles of species `to` from the known moles. */
function ratioField(id: string, label: string, m: MassMass, to: number): Field {
  const [a, z] = [m.reaction.species[m.from], m.reaction.species[to]];
  const right = m.change[to];
  return num(id, label, "mol", right, share(right), (g) => {
    const how = `${sig(m.mol)} × ${z.coef}/${a.coef} = ${sig(right)} mol.`;
    if (z.coef !== a.coef && near(g, m.mol)) return `That's the moles of ${a.formula}. The coefficients aren't the same (${a.coef} and ${z.coef}), so multiply by the mole ratio: ${how}`;
    if (z.coef !== a.coef && near(g, (m.mol * a.coef) / z.coef)) return `Your mole ratio is upside down. The coefficient of what you want, ${z.formula}, goes on top: ${how}`;
    if (near(g, m.grams)) return `That's grams. Coefficients count moles, so start from ${sig(m.mol)} mol: ${how}`;
    const sub = usedSubscript(g, m.mol, a, z);
    if (sub) return `${sub} So: ${how}`;
    return `Multiply the moles of ${a.formula} by the mole ratio, ${z.formula} over ${a.formula}: ${how}`;
  });
}
function gramsField(id: string, label: string, m: MassMass): Field {
  const z = m.reaction.species[m.to];
  const a = m.reaction.species[m.from];
  return num(id, label, "g", m.toGrams, share(m.toGrams), (g) => {
    const how = `${sig(m.toMol)} mol × ${z.molarMass.toFixed(2)} g/mol = ${sig(m.toGrams)} g.`;
    if (near(g, m.toMol / z.molarMass)) return `You divided. To go from moles to grams, multiply by the molar mass: ${how}`;
    if (near(g, m.toMol * a.molarMass)) return `That's the molar mass of ${a.formula}. You're finding ${z.formula}, so use its molar mass: ${how}`;
    if (near(g, m.mol * z.molarMass) && m.mol !== m.toMol) return `That skips the mole ratio. Start from the moles of ${z.formula}: ${how}`;
    if (near(g, m.grams)) return `The mass doesn't carry over: coefficients count moles, not grams. ${how}`;
    return `Multiply the moles of ${z.formula} by its molar mass: ${how}`;
  });
}
/** An answer that carries an earlier mistake on by the right method: this step was right. */
const carried = (n: number, how: string, unit: string, correct: string) => (Number.isFinite(n) && n > 0 ? { right: n, note: `Right step: ${how} is what your earlier number gives. With the right start, it's ${correct} ${unit}.` } : null);
/** What reactant `i` alone could make. */
function makesField(id: string, l: Limiting, i: 0 | 1): Field {
  const [a, z] = [l.reaction.species[i], l.reaction.species[l.to]];
  return num(id, `${z.formula} that ${a.formula} could make`, "mol", l.makes[i], share(l.makes[i]), (g) => {
    const how = `${sig(l.mol[i])} mol ${a.formula} × ${z.coef}/${a.coef} = ${sig(l.makes[i])} mol ${z.formula}.`;
    return z.coef !== a.coef && near(g, l.mol[i])
      ? `That's the moles of ${a.formula}. Multiply by the mole ratio: ${how}`
      : near(g, (l.mol[i] * a.coef) / z.coef)
        ? `Your mole ratio is upside down: ${z.formula} goes on top. ${how}`
        : `Use only the ${a.formula} for this one: ${how}`;
  });
}
function whichField(l: Limiting): Field {
  const names = [l.reaction.species[0].formula, l.reaction.species[1].formula];
  const z = l.reaction.species[l.to].formula;
  const [i, j] = [l.limiting, 1 - l.limiting];
  return {
    id: "limiting",
    label: "Limiting reactant",
    kind: "choice",
    choices: names,
    right: names[i],
    help: () =>
      `${names[j]} could make ${sig(l.makes[j])} mol ${z}, but ${names[i]} only ${sig(l.makes[i])} mol. The one that makes less runs out first, so ${names[i]} is the limiting reactant.${l.mol[i] > l.mol[j] ? ` Starting with more moles doesn't matter if they're used up faster.` : ""}`,
  };
}
function leftField(l: Limiting): Field {
  const [a, z] = [l.reaction.species[l.limiting], l.reaction.species[1 - l.limiting]];
  const had = l.mol[1 - l.limiting];
  return num("left", `${z.formula} left over`, "mol", l.left, Math.max(share(l.left), had * 0.0051), (g) => {
    const how = `${sig(l.mol[l.limiting])} × ${z.coef}/${a.coef} = ${sig(l.used)} mol ${z.formula} was used, and ${sig(had)} − ${sig(l.used)} = ${sig(l.left)} mol is left.`;
    if (near(g, l.used)) return `That's how much ${z.formula} was used. Take it away from what you started with: ${how}`;
    if (near(g, had)) return `That's how much ${z.formula} you started with. Some was used: ${how}`;
    if (near(g, had - l.mol[l.limiting])) return `You took away the moles of ${a.formula}. Use the mole ratio first: ${how}`;
    return how;
  });
}
function percentField(actual: number, theoretical: number): Field {
  const right = r3((actual / theoretical) * 100);
  return num("percent", "Percent yield", "%", right, Math.max(0.6, right * 0.0051), (g) => {
    const how = `${sig(actual)} ÷ ${sig(theoretical)} × 100 = ${sig(right)}%.`;
    if (near(g, right / 100)) return `That's the decimal. Multiply by 100 to make it a percent: ${how}`;
    if (near(g, (theoretical / actual) * 100)) return `That's upside down. What you really got goes on top: ${how}`;
    if (near(g, 100 - right, 0.05)) return `That's how much is missing. Percent yield is how much you got: ${how}`;
    return `Actual yield ÷ theoretical yield × 100: ${how}`;
  });
}

// ---------------------------------------------------------------- the steps

const benchDone = (id: string) => [...STEPS, ...THIRD_HEATING].find((s) => s.id === id)!.task!.done;
const carbonate = (b: Bench) => variantOf(b).formula;
const [N2, , NH3] = AMMONIA.species;

function heating(n: 1 | 2 | 3): LabStep[] {
  const extra = n === 3;
  const done = (f: (b: Bench) => boolean) => (b: Bench) => (extra && constantMass(b)) || f(b);
  const steps: LabStep[] = [];
  if (n > 1)
    steps.push({
      id: `back-${n}`,
      part: "dry",
      say: [],
      task: "Put the dish back on the hot plate",
      line: focused(n === 2 ? "It looks dry, but there may still be a little water hiding in it. Put it back on the hot plate and we'll check." : "Those two weighings are more than 0.02 g apart, so some water was still there. Heat it once more.", "dish"),
      done: done(benchDone(`back-${n}`)),
      allow: ["move_dish"],
      to: "hotplate",
    });
  steps.push(
    {
      id: `heat-${n}`,
      part: "dry",
      say: n === 1 ? [tell("Your salt is dissolved in the water in the dish. To weigh it, we have to boil the water away. The leftover HCl goes with it.")] : [],
      task: n === 1 ? "Heat on Medium until dry, then turn it off" : "Heat 2 more minutes, then turn it off",
      line: focused(n === 1 ? "Medium, please. High boils so hard that salt jumps out of the dish. When it looks dry, turn the plate Off." : "Two minutes on Medium, then Off.", "hotplate"),
      done: done(benchDone(`heat-${n}`)),
      allow: ["plate"],
    },
    {
      id: `cool-${n}`,
      part: "dry",
      say: [],
      task: "Move the hot dish to the mat to cool",
      line: focused("That dish is hot! Click the tongs to move it onto the mat. Then wait until it's cool: warm air rising off a hot dish makes the balance read low.", "tongs"),
      done: done(benchDone(`cool-${n}`)),
      allow: ["move_dish", "plate"],
      to: "mat",
    },
    {
      id: `weigh-${n}`,
      part: "dry",
      say: [],
      task: "Weigh the dish and the salt",
      line: focused("It's cool now. Put it on the balance and record the mass.", "balance"),
      then:
        n === 1
          ? undefined
          : [
              {
                text: (b) => (constantMass(b) ? `${b.rows.dryG.at(-2)!.toFixed(2)} g and ${b.rows.dryG.at(-1)!.toFixed(2)} g: they agree within 0.02 g, so the salt is really dry. Chemists call this heating to constant mass.` : `${b.rows.dryG.at(-2)!.toFixed(2)} g, then ${b.rows.dryG.at(-1)!.toFixed(2)} g. The mass went down, so water was still leaving.`),
                mood: "happy",
              },
            ],
      done: done(benchDone(`weigh-${n}`)),
      allow: ["move_dish", "record_mass"],
      to: "balance",
    },
  );
  return steps;
}

/** The last part's problems. `again`: the second one like it, for a student who missed something. */
function aloneSteps(seed: number, again: boolean): LabStep[] {
  const k = again ? 1 : 0;
  const mass = MASS_PROBLEMS[(seed + k) % 3];
  const limit = LIMIT_PROBLEMS[(Math.floor(seed / 3) + k) % 3];
  const yielded = YIELD_PROBLEMS[(Math.floor(seed / 9) + k) % 3];
  const second = (id: string, name: string): Partial<LabStep> => (again ? { id: `${id}-2`, again: id, say: [tell("Here's another one like it. Use the steps you just saw. This one counts instead, if it goes better.")], task: `Another try: ${name}`, ask: "Another one like it" } : {});
  return [
    {
      id: "alone-mass",
      part: "alone",
      say: [happy("You've done every step with help. Now three problems on your own, with new reactions. You check each one once, and then I'll show you how it works out. If something goes wrong, you get another one like it, and that one counts instead. Get some paper.")],
      task: "Problem 1 of 3: grams to grams",
      ask: "Problem 1 of 3",
      line: focused("Draw a mole table on your paper if it helps."),
      problem: { kind: "mass", p: mass },
      fields: () => {
        const m = mass.m;
        const z = m.reaction.species[m.to].formula;
        const [a, b] = [m.reaction.species[m.from], m.reaction.species[m.to]];
        return [
          molesField("moles", m),
          { ...ratioField("ratio", `Moles of ${z}`, m, m.to), follows: (g) => carried(Number(g.moles) * (b.coef / a.coef), `${g.moles} × ${b.coef}/${a.coef}`, "mol", sig(m.toMol)) },
          { ...gramsField("grams", `Grams of ${z}`, m), follows: (g) => carried(Number(g.ratio) * b.molarMass, `${g.ratio} × ${b.molarMass.toFixed(2)}`, "g", sig(m.toGrams)) },
        ];
      },
      final: true,
      ...second("alone-mass", "grams to grams"),
    },
    {
      id: "alone-limit",
      part: "alone",
      say: [],
      task: "Problem 2 of 3: the limiting reactant",
      ask: "Problem 2 of 3",
      line: focused("Work out how much product each reactant could make."),
      problem: { kind: "limit", p: limit },
      fields: () => {
        const l = limit.l;
        const z = l.reaction.species[l.to].formula;
        const n = l.makes[l.limiting];
        const i = l.limiting;
        return [
          whichField(l),
          num("made", `${z} that forms`, "mol", n, share(n), (g) =>
            near(g, l.makes[1 - i])
              ? `That's what ${l.reaction.species[1 - i].formula} could make, but ${l.reaction.species[i].formula} runs out first. Only ${sig(n)} mol forms.`
              : `Start from the limiting reactant: ${sig(l.mol[i])} mol ${l.reaction.species[i].formula} × ${l.reaction.species[l.to].coef}/${l.reaction.species[i].coef} = ${sig(n)} mol ${z}.`,
          ),
          leftField(l),
        ];
      },
      final: true,
      ...second("alone-limit", "the limiting reactant"),
    },
    {
      id: "alone-yield",
      part: "alone",
      say: [],
      task: "Problem 3 of 3: percent yield",
      ask: "Problem 3 of 3",
      line: focused("Last one!"),
      problem: { kind: "yield", p: yielded },
      fields: () => [
        percentField(yielded.actual, yielded.theoretical),
        again
          ? {
              id: "under",
              label: "Another student gets only 60%. What most likely happened?",
              kind: "choice",
              choices: ["The product was still wet", "Some product was spilled", "The equation wasn't balanced"],
              right: "Some product was spilled",
              help: (g) => (g.startsWith("The product") ? "Water adds mass, so the yield would look too high. " : "The student did the same reaction whatever is written down. ") + "Below 100% means some product never got weighed: it was spilled, or left in the dish.",
            }
          : {
              id: "over",
              label: "Another student gets 104%. What most likely happened?",
              kind: "choice",
              choices: ["The product was still wet", "Some product was spilled", "The reaction made extra product"],
              right: "The product was still wet",
              help: (g) => (g.startsWith("Some") ? "Spilling loses product, so the yield would be below 100%. Over 100% means something extra was weighed, most likely water." : "A reaction can't make more than its theoretical yield. Over 100% means something extra was weighed, most likely water."),
            },
      ],
      final: true,
      ...second("alone-yield", "percent yield"),
    },
  ];
}

export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ weigh
    { id: "goggles", part: "weigh", say: [], task: "Put on your goggles", line: focused("Goggles first: we're using acid and a hot plate.", "goggles"), done: benchDone("goggles"), allow: ["goggles"] },
    {
      id: "dish-on",
      part: "weigh",
      say: [],
      task: "Put the empty dish on the balance",
      line: focused("This is an evaporating dish. Everything will happen in it, so weigh it empty first. Click it to put it on the balance.", "dish"),
      done: (b) => b.dishAt === "balance" || b.rows.dishG !== null,
      allow: ["move_dish"],
      to: "balance",
    },
    { id: "weigh-dish", part: "weigh", say: [], task: "Record the mass of the empty dish", line: focused("Wait for the number to settle, then type it in the box."), done: benchDone("dish"), allow: ["record_mass"] },
    {
      id: "carbonate",
      part: "weigh",
      say: [],
      task: "Add 1.5 to 2.5 g, then record the mass",
      line: focused((b) => `Now a reactant, a substance that gets used up: ${variantOf(b).name}, ${carbonate(b)}. It will make our product, the salt. Add a scoop at a time until the balance shows between ${(b.rows.dishG! + CARBONATE_G.aimMin).toFixed(2)} and ${(b.rows.dishG! + CARBONATE_G.aimMax).toFixed(2)} g. Then record it.`),
      done: benchDone("carbonate"),
      allow: ["scoop", "unscoop", "record_mass"],
    },
    {
      id: "powder-mass",
      part: "weigh",
      say: [],
      task: "Find the mass of the powder alone",
      ask: "Your powder",
      line: tell("The balance weighed the dish and the powder together. Subtract the dish to get the powder."),
      fields: (b) => [
        num("grams", `Mass of ${carbonate(b)}`, "g", ownGrams(b), 0.0051, () => `Take the empty dish away from the dish with powder: ${b.rows.dishCarbonateG!.toFixed(2)} − ${b.rows.dishG!.toFixed(2)} = ${ownGrams(b).toFixed(2)} g.`, ownGrams(b).toFixed(2)),
      ],
    },
    // ------------------------------------------------ predict
    {
      id: "ratio",
      part: "predict",
      say: [
        tell(`Before we react it, let's predict how much salt we'll get. Here's how, with a different reaction: ${equationText(AMMONIA)}. Factories use it to make ammonia for fertilizer.`, 0),
        tell("The number in front of a formula is its coefficient. No number means 1. Coefficients count moles: 1 mole of N₂ reacts with 3 moles of H₂ and makes 2 moles of NH₃.", 1),
        tell("So the mole ratio of N₂ to NH₃ is 1 : 2. A mole ratio compares the moles of two substances, and it always comes from the coefficients. The small numbers, like the 3 in NH₃, are subscripts. They count atoms, so leave them out of the ratio.", 2),
      ],
      worked: "equation",
      own: "equation",
      task: "Find the mole ratios in our equation",
      ask: "Our balanced equation",
      line: tell("Your turn. This is the reaction in your dish, already balanced."),
      fields: (b) => {
        const v = variantOf(b);
        const f = (id: string, z: string, coef: number): Field => ({
          id,
          label: `${v.formula} to ${z}`,
          kind: "choice",
          choices: coef === 2 ? ["1 : 1", "1 : 2", "2 : 1"] : ["1 : 1", "1 : 2", "3 : 1"],
          right: `1 : ${coef}`,
          help: (g) =>
            (g === "2 : 1" ? `The small 2 in ${v.formula} is a subscript: it counts sodium atoms. ` : g === "3 : 1" ? `The small 3 in ${v.formula} is a subscript: it counts oxygen atoms. ` : "") + `Look at the coefficients. ${v.formula} has no number in front, so it's 1. ${z} has ${coef === 1 ? "no number either" : "a 2"}: 1 : ${coef}.`,
        });
        return [f("salt", "NaCl", v.saltPer), f("acid", "HCl", v.acidPer)];
      },
    },
    {
      id: "own-moles",
      part: "predict",
      say: [
        tell("Now a whole problem, one step at a time. A factory starts with 5.60 g of N₂ and plenty of H₂. How many grams of NH₃ can it make? This kind of problem is called stoichiometry.", 0),
        tell("We can't use the ratio on grams. A mole is a counted number of particles, like a dozen is 12, and coefficients count moles. A gram of N₂ and a gram of H₂ don't hold the same number of particles, because the particles don't weigh the same.", 0),
        tell(`So step 1 is grams to moles. Divide by the molar mass, the mass of one mole. It comes from the periodic table: add up the atoms in the formula. 5.60 g ÷ ${N2.molarMass.toFixed(2)} g/mol = ${sig(WORKED.mol)} mol.`, 1),
      ],
      worked: "mass",
      own: "mass",
      task: "Turn your grams into moles",
      ask: "Your prediction, step 1",
      line: tell("Your turn, with your powder. Its mass and its molar mass are on the card."),
      fields: (b) => [molesField("moles", ownMass(b))],
    },
    {
      id: "own-change",
      part: "predict",
      say: [
        tell("This is a BCA mole table: Before, Change, After. B is what we start with: 0.200 mol of N₂. There's more H₂ than we need, so write XS, for excess. There's no NH₃ yet, so 0.", 2),
        tell("C is the change. All the N₂ is used: −0.200. To get NH₃, multiply by the mole ratio, with the coefficient you want on top: 0.200 × 2/1 = +0.400. Follow the arrow.", 3),
        tell("A is after: Before plus Change. The N₂ is gone, and there's 0.400 mol of NH₃.", 4),
      ],
      worked: "mass",
      own: "mass",
      task: "Fill in the Change row",
      ask: "Your prediction, step 2",
      line: tell("Your turn. We'll add plenty of acid, so HCl is XS. Use the mole ratios to find how much HCl is used and how much NaCl is made. Which coefficient goes on top?"),
      fields: (b) => [ratioField("acid", "HCl used", ownMass(b), 1), ratioField("salt", "NaCl made", ownMass(b), 2)],
    },
    {
      id: "own-grams",
      part: "predict",
      say: [
        tell(`Last, turn moles back into grams. Multiply by the molar mass of NH₃: 0.400 × ${NH3.molarMass.toFixed(2)} = ${sig(WORKED.toGrams)} g. This is the theoretical yield: the most the reaction can make.`, 5),
      ],
      worked: "mass",
      own: "mass",
      task: "Find the theoretical yield of NaCl",
      ask: "Your prediction, step 3",
      line: tell(`Your turn: turn your moles of NaCl into grams. One mole of NaCl is ${NACL_MOLAR_MASS} g.`),
      fields: (b) => [gramsField("grams", "Theoretical yield", ownMass(b))],
    },
    {
      id: "why-mass",
      part: "predict",
      say: [],
      own: null,
      task: "Say why the two masses aren't equal",
      ask: "Does that make sense?",
      line: tell((b) => `You have ${ownGrams(b).toFixed(2)} g of powder, but you predicted ${sig(ownMass(b).toGrams)} g of salt. No atoms are made or destroyed in a reaction. Look at the equation: which atoms does the salt have?`),
      fields: (b) => {
        const f = carbonate(b);
        const right = "Some atoms leave as CO₂ and H₂O, and Cl atoms join from the HCl";
        return [
          {
            id: "why",
            label: `Why isn't the mass of NaCl the same as the mass of ${f}?`,
            kind: "choice",
            choices: ["The reaction makes or destroys some mass", right, "The molar masses were rounded"],
            right,
            help: (g) => `${g.startsWith("The reaction") ? "Mass is never made or destroyed in a reaction. " : g.startsWith("The molar") ? "Rounding changes the last digit, not this much. " : ""}Only the Na in the salt came from the powder. The Cl came from the HCl. The powder's ${variantOf(b).id === "bicarbonate" ? "C, H and O" : "C and O"} left in the CO₂ and H₂O. All the products together weigh the same as all the reactants together.`,
          },
        ];
      },
      then: [cheer((b) => `So the equation says ${sig(ownMass(b).toGrams)} g of salt, at most. Let's make it and see!`)],
    },
    // ------------------------------------------------ react
    { id: "to-plate", part: "react", say: [], task: "Move the dish to the hot plate", line: focused("Put the dish on the hot plate. Leave the plate off for now.", "dish"), done: benchDone("to-plate"), allow: ["move_dish"], to: "hotplate" },
    {
      id: "acid",
      part: "react",
      say: [],
      own: "live",
      task: "Add acid until the fizzing stops",
      line: focused((b) => `Squeeze in the hydrochloric acid, HCl. The bubbles are CO₂. The table counts the moles in your dish: ${carbonate(b)} goes down and NaCl goes up. HCl stays at 0 because every drop reacts right away.`, "acid"),
      done: benchDone("acid"),
      allow: ["squeeze"],
    },
    {
      id: "extra-acid",
      part: "react",
      say: [],
      own: "live",
      task: "Add two more squeezes and watch the table",
      line: { ...focused((b) => `The fizzing stopped, and ${carbonate(b)} is at 0. Add two more squeezes. What changes now?`, "acid"), mood: "excited" },
      done: (b) => b.carbonateG <= 1e-9 && b.acidMol - ownMass(b).mol * variantOf(b).acidPer >= 1.9 * SQUEEZE_MOL,
      allow: ["squeeze"],
    },
    {
      id: "ran-out",
      part: "react",
      say: [
        tell((b) => `No bubbles, and no more NaCl. Only the HCl went up, because it has nothing left to react with. The ${carbonate(b)} ran out first, so it stopped the reaction. That makes it the limiting reactant. The one left over, HCl, is the excess reactant.`),
      ],
      worked: "live",
      own: "live",
      task: "Say what would happen next",
      ask: "What if?",
      line: tell("Think about which one ran out."),
      fields: (b) => [
        { id: "more-acid", label: "Ten more squeezes of HCl would make", kind: "choice", choices: ["more NaCl", "no more NaCl"], right: "no more NaCl", help: () => `HCl needs ${carbonate(b)} to react with, and there's none left. Your last squeezes made no NaCl either.` },
        { id: "more-powder", label: `Another scoop of ${carbonate(b)} would make`, kind: "choice", choices: ["more NaCl", "no more NaCl"], right: "more NaCl", help: () => `There's HCl left over, waiting for something to react with. More ${carbonate(b)} would start the fizzing again and make more NaCl.` },
      ],
    },
    // ------------------------------------------------ limiting
    {
      id: "own-limit",
      part: "limiting",
      say: [
        tell("You saw which reactant ran out. You can also work it out. Back at the factory: this time there's 0.200 mol of N₂ and 0.450 mol of H₂. Which one is the limiting reactant?", 0),
        tell("Find how much NH₃ each one could make by itself. For N₂: 0.200 × 2/1 = 0.400 mol of NH₃.", 1),
        tell("For H₂: 0.450 × 2/3 = 0.300 mol of NH₃.", 2),
        tell("H₂ makes less, so it runs out first. H₂ is the limiting reactant, even though there were more moles of it. The factory gets 0.300 mol of NH₃, not 0.400.", 3),
      ],
      worked: "limit",
      own: "limit",
      task: "Find how much NaCl each reactant could make",
      ask: "Your limiting reactant",
      line: tell((b) => `Your turn. You added ${squeezes(b)} squeezes of acid, and each one holds ${SQUEEZE_MOL} mol of HCl. That's ${sig(ownLimit(b).mol[1])} mol.`),
      fields: (b) => [makesField("from-powder", ownLimit(b), 0), makesField("from-acid", ownLimit(b), 1), whichField(ownLimit(b))],
    },
    {
      id: "own-left",
      part: "limiting",
      say: [
        tell(`The numbers match what you saw. Now, the reactant left over. Back at the factory, how much N₂ is left? The H₂ uses up 0.450 × 1/3 = ${sig(WORKED_LIMIT.used)} mol of N₂. Then 0.200 − 0.150 = ${sig(WORKED_LIMIT.left)} mol is left over.`, 4),
      ],
      worked: "limit",
      own: "limit",
      task: "Find how much HCl is left over",
      ask: "Your limiting reactant",
      line: tell((b) => `Your turn. Your ${carbonate(b)} used up ${sig(ownLimit(b).used)} mol of HCl. How much is left?`),
      fields: (b) => [leftField(ownLimit(b))],
      then: [happy("That's how a chemist knows what's left without looking.")],
    },
    // ------------------------------------------------ dry
    ...heating(1),
    ...heating(2),
    ...heating(3),
    // ------------------------------------------------ percent yield
    {
      id: "actual",
      part: "yield",
      say: [],
      own: "yield",
      task: "Find the mass of your salt",
      ask: "Your percent yield",
      line: tell("How much salt did you really make? Take the empty dish away from your last weighing. This is the actual yield."),
      fields: (b) => [num("actual", "Actual yield of NaCl", "g", ownActual(b), 0.0051, () => `Take the empty dish away from the last weighing: ${b.rows.dryG.at(-1)!.toFixed(2)} − ${b.rows.dishG!.toFixed(2)} = ${ownActual(b).toFixed(2)} g.`, ownActual(b).toFixed(2))],
    },
    {
      id: "percent",
      part: "yield",
      say: [
        tell("Percent yield compares what you got with the most you could get. The factory's theoretical yield was 6.81 g of NH₃, but it collected 6.47 g.", 0),
        tell("Put the actual yield on top, divide by the theoretical yield, and multiply by 100: 6.47 ÷ 6.81 × 100 = 95.0%.", 1),
      ],
      worked: "yield",
      own: "yield",
      task: "Work out your percent yield",
      ask: "Your percent yield",
      line: tell("Now yours. Both numbers are on the card."),
      fields: (b) => [percentField(ownActual(b), ownMass(b).toGrams)],
      then: [cheer((b) => `${sig(ownPercent(b))}%! ${ownPercent(b) >= 95 ? "That's careful work." : "Some salt went missing on the way."}`)],
    },
    {
      id: "why",
      part: "yield",
      say: [tell((b) => (ownPercent(b) < 99.95 ? "Why isn't it exactly 100%? A little salt splashes out as the water boils, so it never reaches the balance. That makes the actual yield too low." : "That's as close as this balance can tell: it only reads to 0.01 g. Most real reactions come out below 100%, because a little product always gets lost."))],
      own: "yield",
      task: "Say what each mistake would do",
      ask: "Would the percent yield be too high or too low?",
      line: tell("Now think about two mistakes. What would each one do to the percent yield?"),
      fields: () => [
        { id: "damp", label: "The salt is still a little wet when it's weighed", kind: "choice", choices: ["Too high", "Too low"], right: "Too high", help: () => "The water gets weighed with the salt, so the actual yield looks bigger than it is. The percent yield is too high, and can even pass 100%. That's why we heated it twice." },
        { id: "spatter", label: "Salt jumps out because the plate is on High", kind: "choice", choices: ["Too high", "Too low"], right: "Too low", help: () => "Salt that leaves the dish isn't weighed. The actual yield is smaller, so the percent yield is too low." },
      ],
    },
    // ------------------------------------------------ on your own
    // Each problem, then another like it (passed over when the first was all right).
    ...aloneSteps(seed, false).flatMap((s, i) => [s, aloneSteps(seed, true)[i]]),
  ];
}

/** The dish is waiting to cool (or dry): time runs faster. */
export const waitingOnHeat = (b: Bench) => (b.dishAt === "hotplate" && b.plate !== "off") || (b.dishAt !== "balance" && feel(b.tempC) !== "cool");
export { looksDry, ratioOf };
