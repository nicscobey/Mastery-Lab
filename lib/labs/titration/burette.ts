import type { Instrument } from "@/lib/labs/core/sim/instrument";
import { BURETTE_CAPACITY_ML, DROP_ML } from "./constants";

// The burette. Volumes are kept in hundredths of a mL (integers) so adding
// drops never accumulates floating-point error. The scale reads 0.00 at the
// top and 50.00 at the bottom: the reading is the volume already let out
// below the top mark.

export type BuretteState = {
  /** Liquid left in the burette, hundredths of a mL. */
  remaining: number;
};

const HUNDREDTHS = 100;
const CAPACITY = Math.round(BURETTE_CAPACITY_ML * HUNDREDTHS);
const DROP = Math.round(DROP_ML * HUNDREDTHS);

const toHundredths = (mL: number) => Math.round(mL * HUNDREDTHS);
const toML = (hundredths: number) => hundredths / HUNDREDTHS;

/** The burette as an instrument: read to a drop, and a typed reading counts within one drop. */
export const BURETTE_SCALE: Instrument = { resolution: DROP_ML, tolerance: DROP_ML, min: 0, max: BURETTE_CAPACITY_ML };

/** A burette filled so it reads `initialReadingML` (default 0.00, i.e. full). */
export function fillBurette(initialReadingML = 0): BuretteState {
  const reading = toHundredths(initialReadingML);
  if (!(reading >= 0 && reading <= CAPACITY)) {
    throw new RangeError(`A reading must be between 0.00 and ${BURETTE_CAPACITY_ML.toFixed(2)} mL.`);
  }
  return { remaining: CAPACITY - reading };
}

/** Liquid left, mL. */
export function remainingML(state: BuretteState): number {
  return toML(state.remaining);
}

export function isEmpty(state: BuretteState): boolean {
  return state.remaining <= 0;
}

/** The scale reading, rounded to the nearest 0.05 mL (one drop). */
export function readBurette(state: BuretteState): number {
  const used = CAPACITY - state.remaining;
  return toML(Math.round(used / DROP) * DROP);
}

/** The reading as written in a lab notebook, e.g. "12.35". */
export function formatReading(mL: number): string {
  return mL.toFixed(2);
}

/**
 * Lets out up to `mL` (≥ 0). The burette can't go below empty: the amount
 * actually delivered is returned and may be less than asked.
 */
export function dispense(state: BuretteState, mL: number): { state: BuretteState; deliveredML: number } {
  if (!(mL >= 0)) throw new RangeError("Volume to dispense must be a non-negative number.");
  const delivered = Math.min(state.remaining, toHundredths(mL));
  return { state: { remaining: state.remaining - delivered }, deliveredML: toML(delivered) };
}

/** Lets out `count` drops of 0.05 mL each (stops when empty). */
export function addDrops(state: BuretteState, count: number): { state: BuretteState; deliveredML: number } {
  if (!Number.isInteger(count) || count < 0) throw new RangeError("Drop count must be a whole number ≥ 0.");
  return dispense(state, toML(count * DROP));
}
