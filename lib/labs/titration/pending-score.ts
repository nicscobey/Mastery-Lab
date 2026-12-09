import { LAB_VERSION } from "./constants";
import { SALTY_QUESTIONS } from "./salty-script";
import { recordOf, type SavedAttempt } from "./saved";
import { scoreAttempt, type Score } from "./scoring";

// The score of a handed-in guided attempt (docs/lab-attempts-design.md §5.2).
// A stored score always counts. One that was never stored (no signing key
// yet, a lost reply) is worked out again from the frozen record, the same
// result every time, and handed back to be signed and stored: whenever the
// student's report or a teacher loads the attempt, until it's stored.

export type LabScore = {
  /** What the report shows: the stored score, or else the one worked out now. */
  score: Score | null;
  /** The score text to sign and store with record_lab_score; null if nothing needs storing. */
  toStore: string | null;
};

export function labScoreFor(attempt: SavedAttempt): LabScore {
  if (attempt.mode !== "guided" || attempt.status !== "handed_in" || !attempt.unknown) return { score: null, toStore: null };
  if (attempt.score) {
    const stored = storedScore(attempt.score);
    if (stored) return { score: stored, toStore: null };
  }
  const score = scoreAttempt(recordOf(attempt, LAB_VERSION), SALTY_QUESTIONS);
  if (!score) return { score: null, toStore: null };
  return { score, toStore: attempt.score ? null : JSON.stringify({ total: score.total, outOf: score.outOf, areas: score.areas }) };
}

/** A stored score as the report shows it, with the rubric it was worked out with (older scores keep theirs). */
export function storedScore(s: { total: number; areas: unknown[]; scoringVersion?: string }): Score | null {
  if (!Number.isFinite(s.total) || !Array.isArray(s.areas)) return null;
  return { total: s.total, outOf: 100, areas: s.areas as Score["areas"], ...(s.scoringVersion ? { scoringVersion: s.scoringVersion } : {}) };
}
