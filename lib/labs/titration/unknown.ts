import { UNKNOWN_MAX_M, UNKNOWN_MIN_M } from "./constants";
import { seededRandom } from "./random";

export type Unknown = {
  /** Unknown HCl concentration, mol/L, 3 decimal places (0.080–0.120). */
  concentrationM: number;
  /** The seed used, so the same unknown can be recreated. */
  seed: number;
};

/**
 * A random unknown HCl concentration between 0.080 and 0.120 M (inclusive),
 * rounded to 3 decimal places. Pass a seed for a repeatable result.
 */
export function generateUnknown(options: { seed?: number } = {}): Unknown {
  const seed = options.seed ?? Math.floor(Math.random() * 2 ** 32);
  const random = seededRandom(seed);
  // Work in thousandths so every value is exactly 3 decimal places.
  const min = Math.round(UNKNOWN_MIN_M * 1000);
  const max = Math.round(UNKNOWN_MAX_M * 1000);
  const thousandths = min + Math.floor(random() * (max - min + 1));
  return { concentrationM: thousandths / 1000, seed };
}
