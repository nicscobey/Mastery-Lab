import type { Sex } from "./regions";

// Where the student was, to come back to.

export type ResumeState = {
  v: 1;
  sex: Sex;
  /** In the region, not at the whole body. */
  zoomed: boolean;
  /** How many layers are open now, and the most there have been. */
  open: number;
  most: number;
  /** The practical's question (0 is the first); null until it's started. */
  station: number | null;
  /** How many layers or bones there are, and how many questions, for the lab's page: a class's bone list decides. */
  of?: number;
  asks?: number;
};

const count = (x: unknown, max: number): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max;

/** Null if there isn't one, or it isn't valid (then the lab starts at the whole body). */
export function parseResumeState(x: unknown): ResumeState | null {
  if (typeof x !== "object" || x === null) return null;
  const { v, sex, zoomed, open, most, station, of, asks } = x as Record<string, unknown>;
  if (v !== 1 || (sex !== "male" && sex !== "female") || typeof zoomed !== "boolean" || !count(open, 40) || !count(most, 40) || open > most) return null;
  if (station !== null && !count(station, 40)) return null;
  return { v: 1, sex, zoomed, open, most, station, ...(count(of, 40) && of > 0 && { of }), ...(count(asks, 40) && asks > 0 && { asks }) };
}
