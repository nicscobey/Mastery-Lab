import type { Region } from "./region";
import { recordOf, type SavedDissection } from "./saved";
import { scoreAttempt, scoringVersionOf, type Score } from "./scoring";

/** The score of a handed-in guided attempt, as density's: a stored one always counts; one never stored is worked out from the frozen record and handed back to be signed and stored. */
export function dissectionScoreFor(attempt: SavedDissection, region: Region): { score: Score | null; toStore: string | null } {
  if (attempt.mode !== "guided" || attempt.status !== "handed_in") return { score: null, toStore: null };
  const stored = attempt.score && storedDissectionScore(attempt.score);
  if (stored) return { score: stored, toStore: null };
  const score = scoreAttempt(recordOf(attempt), region);
  return { score, toStore: attempt.score ? null : JSON.stringify({ total: score.total, outOf: score.outOf, areas: score.areas }) };
}

export function storedDissectionScore(s: { total: number; areas: unknown[]; scoringVersion?: string }): Score | null {
  if (!Number.isFinite(s.total) || !Array.isArray(s.areas)) return null;
  return { total: s.total, outOf: 100, version: s.scoringVersion ?? scoringVersionOf(null), areas: s.areas as Score["areas"] };
}
