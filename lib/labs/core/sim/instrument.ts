// Instruments (docs/labs/lab-framework.md §10): what a scale shows at its
// resolution, and whether a typed reading is acceptable. Settling and noise
// arrive with the first lab that needs them (the density lab's balance).

export type Instrument = {
  /** Smallest step the student can read, in the instrument's unit (0.05 mL for a burette read to a drop). */
  resolution: number;
  /** How far a typed reading may be from the true one and still count (a burette: one drop). */
  tolerance: number;
  /** The scale's range; readings outside it are off the scale. */
  min: number;
  max: number;
};

const EPS = 1e-9;

/** The value rounded to the instrument's resolution (what the scale shows). */
export function shown(instrument: Instrument, value: number): number {
  const steps = Math.round(value / instrument.resolution);
  return Math.round(steps * instrument.resolution * 1e9) / 1e9;
}

export type ReadingVerdict = { accepted: true } | { accepted: false; reason: "off_scale" | "misread" };

/** Is a typed reading acceptable for the true value? Off the scale first, then within the tolerance. */
export function judgeReading(instrument: Instrument, typed: number, actual: number): ReadingVerdict {
  if (actual < instrument.min - EPS || actual > instrument.max + EPS) return { accepted: false, reason: "off_scale" };
  if (Math.abs(typed - actual) > instrument.tolerance + EPS) return { accepted: false, reason: "misread" };
  return { accepted: true };
}
