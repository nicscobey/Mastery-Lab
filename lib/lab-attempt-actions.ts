"use server";

import type { AnswerValue, LabEvent, TrialData } from "@/lib/labs/titration/attempt";
import { LAB_ID, LAB_VERSION } from "@/lib/labs/titration/constants";
import { labScoreFor, storedScore } from "@/lib/labs/titration/pending-score";
import { parseSavedAttempt, type SavedAttempt } from "@/lib/labs/titration/saved";
import { SCORING_VERSION, type Score } from "@/lib/labs/titration/scoring";
import { getAttempt, handInAttempt, startAttempt, type AttemptLab, type AttemptResult, type HandIn } from "@/lib/labs/core/attempt-server";

// Titration's saved attempts (docs/lab-attempts-design.md), through the
// actions every lab shares (lib/labs/core/attempt-server.ts): the same
// checks on what the page sends, the same database calls, the same signed
// scores. Every call runs as the signed-in student; the database checks the rest.

const TITRATION: AttemptLab<SavedAttempt, Score> = {
  labId: LAB_ID,
  labVersion: LAB_VERSION,
  scoringVersion: SCORING_VERSION,
  parse: parseSavedAttempt,
  scoreFor: labScoreFor,
  stored: storedScore,
};

export type LabAttemptResult = AttemptResult<SavedAttempt, Score>;
export type HandInInput = HandIn<LabEvent, TrialData, AnswerValue>;

/**
 * Resumes the student's attempt in this mode, or starts one (`startNew`:
 * abandons the one in progress first). With `assignmentId`, the attempt is
 * for that lab assignment (guided only; phase 7): it never touches free play
 * or another class's attempt.
 */
export async function startLabAttempt(mode: "guided" | "free_play", startNew = false, assignmentId: string | null = null, me: string | null = null): Promise<LabAttemptResult> {
  return startAttempt(TITRATION, mode, startNew, assignmentId, me);
}

/** Hands the attempt in (a final save in the same call), then, for a guided attempt, scores it here on the server and stores the signed score (§5.2). */
export async function handInLabAttempt(input: HandInInput): Promise<LabAttemptResult> {
  return handInAttempt(TITRATION, input);
}

/** A handed-in attempt and its score, for the student's report and a teacher's view (a score never stored is stored now). */
export async function getLabAttempt(attemptId: string): Promise<LabAttemptResult> {
  return getAttempt(TITRATION, attemptId);
}
