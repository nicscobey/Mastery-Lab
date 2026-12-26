// The density lab's numbers (docs/labs/density-lab.md §2–3).

/** The registry's id, and the version saved with each attempt. */
export const LAB_ID = "density";
// 1.1.0 (2026-12-15): reading at eye level is one click, so its technique
// check became "Fill to a readable level" (scoring.ts). Attempts started
// before keep the 1.0.0 rubric.
// 1.2.0 (2026-12-25): a percent error under 1 % may have one significant
// figure (scoring.ts). Attempts started before keep the 1.1.0 rubric.
export const LAB_VERSION = "1.2.0";

export const METALS = [
  { id: "aluminum", name: "Aluminum", density: 2.7 },
  { id: "zinc", name: "Zinc", density: 7.14 },
  { id: "iron", name: "Iron", density: 7.87 },
  { id: "copper", name: "Copper", density: 8.96 },
  { id: "lead", name: "Lead", density: 11.34 },
] as const;
export type MetalId = (typeof METALS)[number]["id"];
export const metalById = (id: string) => METALS.find((m) => m.id === id) ?? null;

/** Three samples, each with a true volume from 15 to 25 cm³ (decided 2026-12-13). */
export const SAMPLES = 3;
export const SAMPLE_VOLUME = { min: 15, max: 25 };
/** Real samples aren't perfect: the water they push up is their nominal volume ±0.5 %. */
export const VOLUME_NOISE = 0.005;

/** Balance: 400 g capacity, reads to 0.01 g, steady about 1 s after a change. */
export const BALANCE = { capacityG: 400, resolutionG: 0.01, settleSeconds: 1 };
/** The weigh boat's mass: on the balance untared, it adds this. */
export const BOAT_G = 1.84;

/** The 100 mL graduated cylinder (1 mL marks): read to 0.1 mL, a reading counts within ±0.2 mL. */
export const CYLINDER = { capacityML: 100, resolutionML: 0.1, toleranceML: 0.2 };
/** Starting water for sample 1, random (decided 2026-12-13), and the range a refill must reach. */
export const START_WATER = { min: 40, max: 50 };
/** A sample is started with the water between these (outside: hard to read, or it may overflow). */
export const READABLE_FILL = { minML: 30, maxML: 70 };
/** Water lost in a splash when a sample is dropped in. */
export const SPLASH_ML = 1.5;
