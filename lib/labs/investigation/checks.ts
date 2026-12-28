import type { TestId } from "./constants";

// The quick checks all through the lab (docs/labs/investigation-lab.md §4):
// two before starting, one before and one after each test, and one in the
// case. Not scored: a miss says what to look at, "Show me how" tells, and
// the student goes on once it's right. `lead` teaches first.

export type QuickCheck = {
  id: string;
  lead: string;
  ask: string;
  options: readonly { id: string; label: string; /** Why it isn't this one (every wrong option has it). */ help?: string }[];
  how: string;
};

export const INTRO_CHECKS: readonly QuickCheck[] = [
  {
    id: "molecular",
    lead: "Ionic compounds are made of ions, such as Na⁺ and Cl⁻, and usually have a metal in them. Molecular compounds are made of whole molecules of nonmetals.",
    ask: "Which of these is molecular?",
    options: [
      { id: "NaCl", label: "NaCl", help: "Na is sodium, a metal, so NaCl is made of ions." },
      { id: "MgSO4", label: "MgSO₄", help: "Mg is magnesium, a metal, so MgSO₄ is made of ions." },
      { id: "sugar", label: "C₁₂H₂₂O₁₁" },
      { id: "CaCO3", label: "CaCO₃", help: "Ca is calcium, a metal, so CaCO₃ is made of ions." },
    ],
    how: "Look for the formula with no metal. Carbon, hydrogen and oxygen are all nonmetals, so it’s C₁₂H₂₂O₁₁, sugar.",
  },
  {
    id: "carbonates",
    lead: "Two ions to look for in the formulas: carbonate, CO₃²⁻, and bicarbonate, HCO₃⁻.",
    ask: "How many of the six have carbonate or bicarbonate in them?",
    options: [
      { id: "1", label: "1", help: "There are more. Look for CO₃ or HCO₃ in each of the six formulas." },
      { id: "2", label: "2", help: "One more. HCO₃ counts too." },
      { id: "3", label: "3" },
      { id: "4", label: "4", help: "Too many. SO₄ is sulfate, and sugar has C and O but no CO₃." },
    ],
    how: "There are 3: Na₂CO₃ and CaCO₃ have carbonate, and NaHCO₃ has bicarbonate.",
  },
];

export const TEST_CHECKS: Record<TestId, { before: QuickCheck; after: QuickCheck }> = {
  water: {
    before: {
      id: "water-before",
      lead: "When a powder dissolves, its particles spread out evenly between the water molecules. They’re too small to see.",
      ask: "You stir a powder into water, and the liquid turns clear. Where is the powder?",
      options: [
        { id: "gone", label: "It’s gone", help: "Matter doesn’t vanish. If you let the water dry up, you’d get the powder back." },
        { id: "spread", label: "Spread out through the water" },
        { id: "turned", label: "It turned into water", help: "Its particles are still its own. They’re only mixed in with the water." },
      ],
      how: "It’s still there. Its particles have spread out through the water, and they’re too small to see.",
    },
    after: {
      id: "water-after",
      lead: "Whether something dissolves depends on both of its ions. Sodium, potassium and ammonium compounds all dissolve.",
      ask: "Na₂CO₃ dissolves, but CaCO₃ doesn’t. Why?",
      options: [
        { id: "calcium", label: "Calcium compounds never dissolve", help: "Some do. Calcium chloride dissolves very well." },
        { id: "sodium", label: "Sodium compounds always dissolve, and most other carbonates don’t" },
        { id: "ionic", label: "CaCO₃ isn’t ionic", help: "It is: Ca²⁺ and CO₃²⁻. Some ionic compounds just hold together too well for water to pull apart." },
      ],
      how: "The rule for carbonates is that they don’t dissolve, except with sodium, potassium or ammonium. Na₂CO₃ is one of the exceptions, and CaCO₃ isn’t.",
    },
  },
  conduct: {
    before: {
      id: "conduct-before",
      lead: "A current is moving charge. In a metal wire, electrons move. In a liquid, something else with a charge has to move.",
      ask: "What does the liquid need for the bulb to light?",
      options: [
        { id: "ions", label: "Ions that can move" },
        { id: "anything", label: "Anything dissolved in it", help: "Not anything. Whole molecules have no charge, so they can’t carry a current." },
        { id: "powder", label: "Powder at the bottom", help: "Ions in a solid are locked in place. They have to be free in the water." },
      ],
      how: "It needs ions that can move. When an ionic compound dissolves, its ions come apart and can carry the current from one wire to the other.",
    },
    after: {
      id: "conduct-after",
      lead: "Dissolving and conducting aren’t the same thing. What matters is which particles end up in the water.",
      ask: "A powder dissolves, but the bulb stays dark. What’s in the water?",
      options: [
        { id: "ions", label: "Ions", help: "Ions would carry the current, and the bulb would light." },
        { id: "nothing", label: "Only water", help: "The powder dissolved, so its particles are in there too." },
        { id: "molecules", label: "Whole molecules" },
      ],
      how: "Whole molecules. They’re spread through the water, but they have no charge, so they can’t carry a current.",
    },
  },
  acid: {
    before: {
      id: "acid-before",
      lead: "Carbonate reacts with the H⁺ in an acid: CO₃²⁻ + 2H⁺ → H₂O + CO₂. Water stays in the beaker, and the other product comes out as a gas.",
      ask: "If the powder bubbles, which gas is in the bubbles?",
      options: [
        { id: "H2", label: "H₂", help: "Acids make H₂ with some metals, such as zinc. There’s no loose metal here." },
        { id: "O2", label: "O₂", help: "Look at the right side of the equation. O₂ isn’t there." },
        { id: "CO2", label: "CO₂" },
      ],
      how: "The equation makes two things, H₂O and CO₂. Water is a liquid, so the bubbles are CO₂.",
    },
    after: {
      id: "acid-after",
      lead: "This test finds carbonate or bicarbonate. It says nothing about the metal that’s with it.",
      ask: "Another powder bubbles in acid. Can this test alone tell you if it’s Na₂CO₃ or CaCO₃?",
      options: [
        { id: "no", label: "No, both would bubble" },
        { id: "sodium", label: "Yes, only Na₂CO₃ bubbles", help: "CaCO₃ has carbonate in it too, so it also bubbles." },
        { id: "calcium", label: "Yes, only CaCO₃ bubbles", help: "Na₂CO₃ has carbonate in it too, so it also bubbles." },
      ],
      how: "No. Both have carbonate, so both bubble. You’d need a test that shows something only one of them has.",
    },
  },
  mix: {
    before: {
      id: "mix-before",
      lead: "When two solutions mix, each positive ion meets the other solution’s negative ion. If a new pair doesn’t dissolve, it comes out as a solid, called a precipitate.",
      ask: "You mix MgSO₄ and Na₂CO₃. Which two new pairs can form?",
      options: [
        { id: "positive", label: "Mg with Na, and SO₄ with CO₃", help: "Mg²⁺ and Na⁺ are both positive, so they push apart. A positive ion pairs with a negative one." },
        { id: "right", label: "MgCO₃ and Na₂SO₄" },
        { id: "same", label: "MgSO₄ and Na₂CO₃", help: "Those are the pairs you started with. Swap the partners." },
      ],
      how: "Swap the partners: Mg²⁺ goes with CO₃²⁻ to make MgCO₃, and Na⁺ goes with SO₄²⁻ to make Na₂SO₄.",
    },
    after: {
      id: "mix-after",
      lead: "A precipitate is a new solid. That’s why both liquids have to be clear before they mix.",
      ask: "If some powder didn’t dissolve, why filter it out first?",
      options: [
        { id: "new", label: "So any solid you see afterwards is new" },
        { id: "ions", label: "To take the ions out of the water", help: "Dissolved ions go straight through the filter. Only solid is caught." },
        { id: "faster", label: "To make the reaction faster", help: "Filtering doesn’t change the speed. Think about what you’re looking for in this test." },
      ],
      how: "You’re looking for a new solid. If old solid were still there, you couldn’t tell which was which.",
    },
  },
  flame: {
    before: {
      id: "flame-before",
      lead: "Heat gives an atom’s electrons extra energy, and they give it back as light. Each metal gives its own colors. Sodium gives strong yellow.",
      ask: "Which of these would turn the flame strong yellow?",
      options: [
        { id: "MgSO4", label: "MgSO₄", help: "Its metal is magnesium, not sodium." },
        { id: "NaCl", label: "NaCl" },
        { id: "sugar", label: "C₁₂H₂₂O₁₁", help: "There’s no metal in sugar at all." },
      ],
      how: "Look for sodium, Na. Of these three, only NaCl has it.",
    },
    after: {
      id: "flame-after",
      lead: "A flame test tells you about the metal in a compound, not the whole compound.",
      ask: "NaCl and Na₂CO₃ both turn the flame yellow. What does the test tell you?",
      options: [
        { id: "same", label: "They’re the same substance", help: "Same color, same metal. The rest of the formula is different." },
        { id: "carbonate", label: "They both have carbonate", help: "NaCl has no carbonate. Look at what the two formulas share." },
        { id: "sodium", label: "They both have sodium" },
      ],
      how: "The color comes from the metal. Both have sodium, and that’s all this test can tell you.",
    },
  },
  weigh: {
    before: {
      id: "weigh-before",
      lead: "Atoms are never lost in a reaction. The beaker is open, though, so a gas can leave it.",
      ask: "If the balance reads less at the end, what happened?",
      options: [
        { id: "gas", label: "CO₂ went into the air" },
        { id: "destroyed", label: "Some mass was destroyed", help: "Mass is never destroyed in a reaction. Every atom is still somewhere." },
        { id: "used", label: "The acid got lighter as it was used up", help: "The acid’s atoms go into the products. Think about which product can leave the beaker." },
      ],
      how: "The CO₂ gas left the open beaker. The mass that disappears from the balance is the mass of that gas.",
    },
    after: {
      id: "weigh-after",
      lead: "Each of these compounds has one C in its formula, so one mole of it makes one mole of CO₂.",
      ask: "2.00 g of NaHCO₃ gives more CO₂ than 2.00 g of Na₂CO₃. Why?",
      options: [
        { id: "carbon", label: "NaHCO₃ has more C in its formula", help: "Both have one C. Look at their molar masses instead: 84.01 and 105.99 g/mol." },
        { id: "faster", label: "It reacts faster", help: "Speed doesn’t change the total. When both are finished, NaHCO₃ has still made more." },
        { id: "moles", label: "Its molar mass is smaller, so 2.00 g is more moles" },
      ],
      how: "Divide 2.00 g by each molar mass. Dividing by 84.01 gives more moles than dividing by 105.99, and more moles make more CO₂.",
    },
  },
};

export const CASE_CHECK: QuickCheck = {
  id: "case",
  lead: "A proof has two halves: what you saw, and what you would have seen if it were the other substance.",
  ask: "In someone else’s case, the bulb lit up. Which sentence proves their powder isn’t sugar?",
  options: [
    { id: "half", label: "The bulb lit up, so it isn’t sugar.", help: "That’s only the first half. Why does a lit bulb rule out sugar?" },
    { id: "both", label: "Sugar makes no ions, so the bulb would have stayed dark, but it lit up." },
    { id: "looks", label: "It didn’t look like sugar.", help: "All six are white powders. Use what the test showed." },
  ],
  how: "The second one has both halves. It says what sugar would have done, and what happened instead.",
};

export const ALL_CHECKS: readonly QuickCheck[] = [...INTRO_CHECKS, ...Object.values(TEST_CHECKS).flatMap((c) => [c.before, c.after]), CASE_CHECK];
/** The right option is the one with no `help`. */
export const isRight = (check: QuickCheck, option: string) => check.options.some((o) => o.id === option && !o.help);
