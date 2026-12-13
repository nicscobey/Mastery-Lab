// Scoring blocks (docs/labs/lab-framework.md §12): small pure pieces a lab's
// rubric is built from. Each returns points lost with a plain-language
// reason, so the report can say what cost what. Labs keep their own
// wording and numbers; these hold the rules every lab shares.

/** A point lost, and why (for the report). */
export type Lost = { why: string; points: number };

export type Area<Id extends string = string> = {
  id: Id;
  name: string;
  points: number;
  outOf: number;
  lost: Lost[];
  notes?: string[];
};

export const EPS = 1e-9;
export const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0);
/** Points without float noise, to a tenth (2.5 points a question, say). */
export const pts = (n: number) => Math.round(n * 10) / 10;
export const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** An area's score: what's left of `outOf` after what was lost, never below 0. */
export function area<Id extends string>(id: Id, name: string, outOf: number, lost: Lost[]): Area<Id> {
  return { id, name, outOf, lost, points: pts(Math.max(0, outOf - sum(lost.map((l) => l.points)))) };
}

/**
 * The corrections rule: the first time a kind of mistake happens (and Salty
 * corrects it) is free; doing it again costs `points`, once.
 */
export function techniqueCheck<E>(events: readonly E[], check: { why: string; is: (e: E) => boolean }, points: number): Lost | null {
  return events.filter(check.is).length >= 2 ? { why: check.why, points } : null;
}

/**
 * Points by how far off a value is: `limits` are [upTo, cost] pairs from
 * the tightest; within the first costs nothing. Past the last limit costs
 * `beyond`. Returns the cost (0 when within the first limit).
 */
export function band(value: number, limits: readonly (readonly [number, number])[], beyond: number): number {
  for (const [upTo, cost] of limits) if (value <= upTo + EPS) return cost;
  return beyond;
}

/** |measured − truth| / truth, as a fraction (0.05 is 5%). */
export const percentError = (measured: number, truth: number) => Math.abs(measured - truth) / truth;

/** The smallest difference between any two of the values (precision), rounded to 0.01; Infinity for fewer than two. */
export function spread(values: readonly number[]): number {
  let best = Infinity;
  for (let i = 0; i < values.length; i += 1) for (let j = i + 1; j < values.length; j += 1) best = Math.min(best, round(Math.abs(values[i] - values[j])));
  return best;
}

/** How far apart values are, relative to their mean: (largest − smallest) ÷ mean (0.03 is 3%); Infinity for fewer than two. */
export function relativeRange(values: readonly number[]): number {
  if (values.length < 2) return Infinity;
  const mean = sum(values) / values.length;
  return (Math.max(...values) - Math.min(...values)) / mean;
}

/**
 * Multiple-choice questions worth `outOf` together, split evenly: one
 * reason for each not answered right.
 */
export function questionsScore(
  questions: readonly { id: string; text: string; choices: string[]; correct: number }[],
  answers: Readonly<Record<string, unknown>>,
  outOf: number,
): Lost[] {
  const each = questions.length ? outOf / questions.length : 0;
  const lost: Lost[] = [];
  for (const q of questions) {
    const a = answers[q.id];
    if (a === q.correct) continue;
    const picked = typeof a === "number" ? q.choices[a] : undefined;
    lost.push({
      why: picked === undefined ? `"${q.text}": not answered` : `"${q.text}": you chose "${picked}"; the answer is "${q.choices[q.correct]}"`,
      points: pts(each),
    });
  }
  return lost;
}
