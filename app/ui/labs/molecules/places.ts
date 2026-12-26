import type { El } from "@/lib/labs/molecules/chem";

// The models' own sizes and colors. Meters, before MODEL_SCALE. No React.

/** How much larger the models are in the table's light. */
export const MODEL_SCALE = 1.5;
/** Let go of a piece this near the model and it joins. */
export const MODEL_REACH = 0.25;
/** The two charged plates, either side of the model. */
export const PLATE_X = 0.3;

/** A bond's length, center to center, and the balls' sizes. Not to scale: real atoms overlap where they bond. */
export const BOND_L = 0.088;
export const CENTER_R = 0.03;
const SMALL: Partial<Record<El, number>> = { H: 0.018, F: 0.022, O: 0.023, N: 0.024, C: 0.026 };
export const outerR = (el: El | null) => (el ? (SMALL[el] ?? 0.027) : 0.022);
export const centerR = (el: El | null) => (el === "H" ? 0.022 : CENTER_R);

/** Usual model-kit colors, bright enough for the dark room, except where two would look alike. Every ball has its symbol on it too. */
export const COLORS: Record<El, string> = {
  H: "#f3f5f7",
  B: "#e8a08a",
  C: "#4a5560",
  N: "#3f6fe0",
  O: "#e0453a",
  F: "#a6d86a",
  Mg: "#4fae8c",
  Si: "#c9a46b",
  P: "#f09035",
  S: "#f2d13d",
  Cl: "#4fc15a",
  K: "#a86ae0",
  Br: "#b0573a",
};

/** Two molecules side by side: how far each is from the middle, by how they face. */
export const PAIR_SCALE = 0.68;
export const PAIR_X = { opposite: 0.098, none: 0.104, sideways: 0.115, alike: 0.128, apart: 0.158 };
