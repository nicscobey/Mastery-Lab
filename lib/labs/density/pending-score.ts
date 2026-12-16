import { recordOf, type SavedDensityAttempt } from "./saved";
import { SCORING_VERSION, scoreAttempt, type Score } from "./scoring";

// The score of a handed-in guided density attempt, as titration's
// (lib/labs/titration/pending-score.ts): a stored score always counts; one
// never stored (no signing key yet, a lost reply) is worked out again from
// the frozen record and the server's metal, the same result every time, and
// handed back to be signed and stored.

export type DensityScore = { score: Score | null; toStore: string | null };

export function densityScoreFor(attempt: SavedDensityAttempt): DensityScore {
  if (attempt.mode !== "guided" || attempt.status !== "handed_in" || !attempt.unknown) return { score: null, toStore: null };
  if (attempt.score) {
    const stored = storedDensityScore(attempt.score);
    if (stored) return { score: stored, toStore: null };
  }
  const score = scoreAttempt(recordOf(attempt), attempt.unknown, attempt.labVersion);
  return { score, toStore: attempt.score ? null : JSON.stringify({ total: score.total, outOf: score.outOf, areas: score.areas }) };
}

/** A stored score as the report shows it, with the rubric version it was worked out with. */
export function storedDensityScore(s: { total: number; areas: unknown[]; scoringVersion?: string }): Score | null {
  if (!Number.isFinite(s.total) || !Array.isArray(s.areas)) return null;
  return { total: s.total, outOf: 100, version: s.scoringVersion ?? SCORING_VERSION, areas: s.areas as Score["areas"] };
}
