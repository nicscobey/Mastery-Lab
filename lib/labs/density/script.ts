import type { RefusalReason } from "./model";

// Salty's guided script for the density lab (DRAFT for the teacher and PM to
// edit). Every lab's briefing says the goal, why it matters, the key ideas
// and the plan before the first step (docs: lab briefing standard). Each
// step's first line lives with the step (steps.ts); these are the rest.

export type Line = { text: string; mood?: "happy" | "focused" | "confident" | "concerned" };

/** Before the first step: goal, why, key ideas, plan. */
export const BRIEFING: Line[] = [
  { text: "I found a box of shiny metal pieces in the stockroom with no label. Let's find out what metal they are.", mood: "happy" },
  { text: "Why it works: every pure metal has its own density, its mass divided by its volume. A big piece and a small piece of the same metal have the same density.", mood: "confident" },
  { text: "The balance gives the mass. For the volume, we'll drop… no, slide! each piece into water and see how far the level rises. That's water displacement.", mood: "focused" },
  { text: "The plan: mass each of the three pieces, measure each one's volume in the cylinder, then work out the densities and compare them with the table.", mood: "confident" },
];

/** What Salty says when the bench won't do something (guided). */
export const REPLIES: Record<RefusalReason, string> = {
  no_goggles: "Goggles first, please. Then we can handle the samples and the water.",
  not_steady: "The balance is still settling. Wait for the number to stop changing.",
  not_tared: "That number includes the weigh boat. Lift the sample off, put the boat back, and press Tare first.",
  wet_sample: "That sample is still wet, so the water adds mass. Dry it on the paper towel first.",
  misread: "Hmm, that's not what I read. Look again: masses to 0.01 g, volumes to 0.1 mL.",
  not_eye_level: "Get down to eye level first (the Cylinder view). From above, the level looks off.",
  one_at_a_time: "One sample at a time: pour the cylinder out before the next one goes in.",
  splashed: "That splash lost some water, so this reading can't be trusted. Pour it out, dry the sample, refill and try again.",
  balance_busy: "Something is already on the balance. Lift it off first.",
  already_in: "That sample is already in the cylinder.",
  no_boat: "Put the weigh boat on the balance first: samples go in the boat, not straight on the pan.",
  nothing_on_balance: "There's nothing on the balance to lift.",
  wrong_sample: "That sample isn't on the balance.",
  would_overflow: "That would overflow the cylinder. 40–50 mL is plenty.",
  no_water: "The cylinder needs water in it first.",
  already_dry: "That sample is already dry.",
  mass_first: "Mass this sample first, while it's dry.",
  initial_first: "Read the starting water level first, so you know how far it rises.",
  not_in: "Slide the sample in before reading the new level.",
};

/** After the last reading, before the notebook's calculations. */
export const CALCULATIONS_LINE: Line = { text: "All three measured! Open the notebook: volume first (final minus initial), then density (mass ÷ volume).", mood: "happy" };
export const QUESTIONS_LINE: Line = { text: "A few quick questions, then hand it in.", mood: "confident" };
export const DROPPED_LINE: Line = { text: "Whoa, a splash! Dropping it in throws water out of the cylinder, and can crack the glass. Tilt and slide next time.", mood: "concerned" };
export const DONE_LINE: Line = { text: "Nice work. Hand it in when you're ready.", mood: "happy" };
