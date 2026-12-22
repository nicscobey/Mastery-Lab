import type { Briefing, Mood } from "@/lib/labs/core/guide";
import type { RefusalReason } from "./model";

// Salty's guided script for the stoichiometry lab (DRAFT for Nic to edit).
// Every lab's briefing says the goal, why it matters, the key ideas and the
// plan before the first step (the lab briefing standard). Each step's first
// line lives with the step (steps.ts); these are the rest.

export type Line = { text: string; mood?: Mood };

/** The whole briefing, on the start card (docs/labs/unified-lab-ux.md). */
export const STOICH_BRIEFING: Briefing = {
  goal: { text: "Predict how much salt a weighed amount of carbonate should make, then make it and see how close you get." },
  why: [{ text: "Factories, pharmacies and kitchens all scale recipes with mole ratios. Percent yield is how chemists judge how well a reaction went." }],
  ideas: [
    { term: "Mole ratio", text: "the numbers in front of each formula in the balanced equation: how many moles of product per mole of reactant." },
    { term: "Limiting reactant", text: "the one that runs out first. Here it's the carbonate: we add acid until nothing more happens." },
    { term: "Theoretical yield", text: "the product the equation predicts, in grams." },
    { term: "Percent yield", text: "actual ÷ theoretical × 100." },
    { term: "Constant mass", text: "heat, cool, weigh, and repeat until two weighings agree: then it's really dry." },
  ],
  plan: [{ text: "Weigh the dish, weigh in the carbonate, add acid until the fizzing stops, boil it dry, cool and weigh, heat and weigh again, then calculate." }],
};

/** Salty's opening, before the first step (the start card has the rest). */
export const BRIEFING: Line[] = [
  { text: "Hey, I'm Salty! Today we're making salt. Click things on the bench to use them; point at something first to see what a click will do.", mood: "happy" },
  {
    text: "The balanced equation tells us exactly how much salt a weighed amount of carbonate should make. Let's see how close we get, and find out where the rest went.",
    mood: "confident",
  },
];

/** What Salty says when the bench won't do something (guided). */
export const REPLIES: Record<RefusalReason, string> = {
  no_goggles: "Goggles first, please: acid splashes, and the plate gets hot.",
  not_on_balance: "Put the dish on the balance first.",
  not_steady: "The balance is still settling. Wait for the number to stop changing.",
  misread: "Hmm, that's not what I read. Look again: the balance reads to 0.01 g.",
  dish_not_empty: "Weigh the dish while it's empty, before anything goes in.",
  weigh_dish_first: "Weigh the empty dish first, so we can subtract it later.",
  carbonate_recorded: "You've recorded the carbonate's mass already, so the amount has to stay as it is.",
  too_much_carbonate: "That's plenty. Over 3 g takes too long to dry. Tip a scoop back if you went past 2.5 g.",
  amount_out_of_range: "Aim for 1.5 to 2.5 g of carbonate: the balance shows the dish plus what's in it.",
  nothing_to_unscoop: "There's nothing in the dish to tip back.",
  already_reacting: "The acid's in now, so the carbonate stays.",
  carbonate_first: "Record the dish plus carbonate before the acid goes in, while it's still just carbonate.",
  acid_on_balance: "Not on the balance! Acid can damage it. Move the dish to the hot plate first.",
  add_acid_first: "Acid first: the carbonate has to react before there's any salt to dry.",
  still_fizzing: "It's still fizzing a little: some carbonate hasn't reacted yet. A few more squeezes, until a squeeze makes no bubbles.",
  high_spatters: "High boils it so hard the salt jumps out. Medium is safer: slower, but we keep all the salt.",
  hot_by_hand: "Tongs! That dish is far too hot to touch.",
  already_there: "The dish is already there.",
  not_dry: "There's still liquid in the dish. Heat it until it looks dry.",
  weighed_hot: "Let it cool first. Warm air rising off a hot dish lifts it a little, so the balance reads light.",
  heat_again_first: "Heat it again for 2 minutes first, then cool it and weigh. That's how we know it's really dry.",
  enough_weighings: "That's enough weighings. Use the last two.",
};

/** A squeeze with no more fizzing. */
export const FIZZ_DONE_LINE: Line = { text: "No more bubbles: the carbonate's all used up. That makes it the limiting reactant.", mood: "excited" };
/** Two weighings within 0.02 g. */
export const CONSTANT_LINE: Line = { text: "Those two agree, so it's really dry. That's constant mass!", mood: "happy" };
export const CALCULATIONS_LINE: Line = {
  text: "Now the notebook: moles of carbonate, the mole ratio from the equation, moles of salt, the theoretical yield, and your percent yield.",
  mood: "confident",
};
export const QUESTIONS_LINE: Line = { text: "Two quick questions, then hand it in.", mood: "confident" };
export const SPATTER_LINE: Line = { text: "Hear that crackle? Salt is jumping out of the dish. Turn it down to Medium.", mood: "worried" };
export const DONE_LINE: Line = { text: "Great work. Hand it in when you're ready.", mood: "happy" };
