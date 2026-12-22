// The stoichiometry lab's numbers (docs/labs/stoichiometry-lab.md §2–4).

/** The registry's id, and the version saved with each attempt. */
export const LAB_ID = "stoichiometry";
export const LAB_VERSION = "1.0.0";

/** Sodium chloride, the product we weigh (the reference sheet's value). */
export const NACL_MOLAR_MASS = 58.44;

/**
 * The two carbonates (§2): one per attempt, so the mole ratio isn't always
 * 1 : 1 and neighbours can't share numbers.
 */
export const VARIANTS = [
  {
    id: "bicarbonate",
    name: "sodium hydrogen carbonate",
    formula: "NaHCO₃",
    molarMass: 84.01,
    /** Moles of NaCl from one mole of the carbonate. */
    saltPer: 1,
    /** Moles of HCl one mole of the carbonate uses up. */
    acidPer: 1,
    equation: "NaHCO₃ + HCl → NaCl + H₂O + CO₂",
  },
  {
    id: "carbonate",
    name: "sodium carbonate",
    formula: "Na₂CO₃",
    molarMass: 105.99,
    saltPer: 2,
    acidPer: 2,
    equation: "Na₂CO₃ + 2 HCl → 2 NaCl + H₂O + CO₂",
  },
] as const;
export type VariantId = (typeof VARIANTS)[number]["id"];
export type Variant = (typeof VARIANTS)[number];
export const variantById = (id: string): Variant | null => VARIANTS.find((v) => v.id === id) ?? null;

/** The mole ratios the notebook offers (carbonate : NaCl); the variant's is right. */
export const RATIO_CHOICES = ["1 : 1", "1 : 2", "2 : 1"] as const;
export const ratioIndex = (v: Variant) => (v.saltPer === 1 ? 0 : 1);

/** Balance: 400 g capacity, reads to 0.01 g, steady about 1 s after a change (the density lab's). */
export const BALANCE = { capacityG: 400, resolutionG: 0.01, settleSeconds: 1 };

/** The evaporating dish's own mass, random per attempt. */
export const DISH_G = { min: 38, max: 46 };
/** One scoop of the carbonate; each attempt draws its scoops in advance. */
export const SCOOP_G = { min: 0.4, max: 0.6 };
export const SCOOPS_DRAWN = 12;
/** How much carbonate: Salty asks for 1.5–2.5 g; outside 1.0–3.0 g is refused even in free play. */
export const CARBONATE_G = { aimMin: 1.5, aimMax: 2.5, min: 1.0, max: 3.0 };

/** 3 M hydrochloric acid from a dropper bottle; one squeeze is 0.5 mL. */
export const ACID = { molar: 3, squeezeML: 0.5, densityGmL: 1.05 };
/** Over this many times the acid needed counts as far too much (more spatter risk). */
export const TOO_MUCH_ACID = 2;

/** The hot plate's settings: how fast water leaves (mL/s), how fast the last damp leaves once it looks dry (g/s), and how hot it gets (°C). */
export const HOT_PLATE = {
  low: { evaporateMLs: 0.03, dryGs: 0.0002, tempC: 110 },
  medium: { evaporateMLs: 0.08, dryGs: 0.0006, tempC: 180 },
  high: { evaporateMLs: 0.2, dryGs: 0.0012, tempC: 260 },
} as const;
export type Setting = "off" | keyof typeof HOT_PLATE;

/** On High with liquid in the dish, this share of the dissolved salt spatters out each second. */
export const SPATTER_PER_S = 0.0008;
/** The room, and how fast the dish heats (on the plate) and cools (anywhere else), seconds. */
export const ROOM_C = 22;
export const HEAT_TAU_S = 20;
export const COOL_TAU_S = 40;
/** "Cool to the touch" below this; "Hot" above WARM_C. */
export const COOL_C = 35;
export const WARM_C = 60;
/** A dish weighed hot reads low: warm air rising lifts it, up to this much at 180 °C. */
export const HOT_LIFT_G = 0.05;

/** Damp left when the dish first looks dry, as a share of the salt (0–3 %). */
export const FIRST_DAMP = { min: 0, max: 0.03 };
/** Salt left on the dropper and the dish's rim in a careful run (1–4 %). */
export const STUCK = { min: 0.01, max: 0.04 };

/** Two dry weighings within this are constant mass. */
export const CONSTANT_MASS_G = 0.02;
/** "Heat again" means at least this long on the plate since the last weighing (2 minutes). */
export const HEAT_AGAIN_S = 120;
/** At most this many dry weighings. */
export const MAX_DRY_WEIGHINGS = 4;
