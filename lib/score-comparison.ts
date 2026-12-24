import { oneDecimal } from "@/lib/letters";

// How the class did on one score (docs/grades-page-design.md): five numbers
// from the database, in percent. Pure, safe in client components.

export type ScoreComparison =
  /** "off": the teacher doesn't show it. "none": no score to compare. "few": fewer than MIN_SCORES. */
  | { state: "off" | "none" | "few" }
  | { state: "shown"; count: number; low: number; q1: number; middle: number; q3: number; high: number };

/** The database's own limit (my_score_comparison). */
export const MIN_SCORES = 10;

export function toComparison(raw: unknown): ScoreComparison {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.state === "shown") {
    const [count, low, q1, middle, q3, high] = [r.count, r.low, r.q1, r.middle, r.q3, r.high].map(Number);
    return { state: "shown", count, low, q1, middle, q3, high };
  }
  return { state: r.state === "off" || r.state === "few" ? r.state : "none" };
}

/** "You got 91%. Half the class scored between 74% and 90%." */
export function comparisonText(c: Extract<ScoreComparison, { state: "shown" }>, score: number, who = "You"): string {
  const half = oneDecimal(c.q1) === oneDecimal(c.q3) ? `Half the class or more scored ${oneDecimal(c.q1)}%.` : `Half the class scored between ${oneDecimal(c.q1)}% and ${oneDecimal(c.q3)}%.`;
  return `${who} got ${oneDecimal(score)}%. ${half}`;
}
