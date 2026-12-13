// Controls (docs/labs/lab-framework.md §9a): a value the student holds, not
// a timed action: the burette's stopcock (0 to 1, left hand), swirling
// (on/off), later a burner's flame or a syringe's plunger. Declared by the
// tool; the student sets it at any time; the model's `tick` reads it.

export type ControlSpec = {
  id: string;
  name: string;
  hand: "left" | "right";
  /** A range (0 … 1, in steps for the keyboard) or on/off. */
  kind: { range: [number, number]; step: number } | { toggle: true };
  /** Keys and what each does (for the Controls list and the key handler). */
  keys: { key: string; does: string }[];
};

/** A range control's next value from a key: up or down a step, within its range, to a hundredth. */
export function stepControl(c: ControlSpec, value: number, direction: 1 | -1): number {
  if (!("range" in c.kind)) throw new Error(`${c.id} isn't a range.`);
  const [lo, hi] = c.kind.range;
  return Math.max(lo, Math.min(hi, Math.round((value + direction * c.kind.step) * 100) / 100));
}
