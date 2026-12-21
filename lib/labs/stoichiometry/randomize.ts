import { seededRandom } from "@/lib/labs/core/sim/random";
import { DISH_G, FIRST_DAMP, SCOOP_G, SCOOPS_DRAWN, STUCK, VARIANTS, type VariantId } from "./constants";

// Everything random in an attempt comes from its seed (lab framework §7),
// so a run can be replayed exactly.

export type Randomized = {
  variant: VariantId;
  /** The empty dish, g (to 0.01). */
  dishG: number;
  /** Each scoop's mass in order, g (to 0.01). */
  scoopsG: number[];
  /** Share of the salt left on the dropper and the rim (a careful run's real loss). */
  stuck: number;
  /** Damp left when the dish first looks dry, as a share of the salt. */
  firstDamp: number;
};

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
const between = (rand: () => number, r: { min: number; max: number }) => r.min + rand() * (r.max - r.min);

export function randomize(seed: number): Randomized {
  const rand = seededRandom(seed);
  const variant = VARIANTS[Math.floor(rand() * VARIANTS.length)].id;
  const dishG = round(between(rand, DISH_G), 2);
  const scoopsG = Array.from({ length: SCOOPS_DRAWN }, () => round(between(rand, SCOOP_G), 2));
  return { variant, dishG, scoopsG, stuck: between(rand, STUCK), firstDamp: between(rand, FIRST_DAMP) };
}
