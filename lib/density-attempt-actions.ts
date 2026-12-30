"use server";

import { LAB_ID, LAB_VERSION } from "@/lib/labs/density/constants";
import type { Row } from "@/lib/labs/density/model";
import { densityScoreFor, storedDensityScore } from "@/lib/labs/density/pending-score";
import { parseSavedDensityAttempt, type LabEvent, type SavedDensityAttempt } from "@/lib/labs/density/saved";
import { SCORING_VERSION, scoringVersionFor, type AnswerValue, type Score } from "@/lib/labs/density/scoring";
import { getAttempt, handInAttempt, startAttempt, type AttemptLab, type AttemptResult, type HandIn } from "@/lib/labs/core/attempt-server";

// Saved density attempts, through the actions every lab shares
// (lib/labs/core/attempt-server.ts): the same checks on what the page sends,
// the same RPCs and tables, the same signed scores. The database draws the
// metal and keeps it in private.density_secrets; the page gets only the
// bench (masses, volumes, the starting water) until the attempt is handed
// in. Every call runs as the signed-in user; the database checks the rest.

const DENSITY: AttemptLab<SavedDensityAttempt, Score> = {
  labId: LAB_ID,
  labVersion: LAB_VERSION,
  scoringVersion: SCORING_VERSION,
  scoringVersionOf: (attempt) => scoringVersionFor(attempt.labVersion),
  parse: parseSavedDensityAttempt,
  // The bench can't be drawn without its samples.
  usable: (attempt) => attempt.sim !== null,
  scoreFor: densityScoreFor,
  stored: storedDensityScore,
};

export type DensityAttemptResult = AttemptResult<SavedDensityAttempt, Score>;
export type DensityHandIn = HandIn<LabEvent, Row, AnswerValue>;

/** Resumes the student's density attempt in this mode, or starts one (`startNew` abandons the one in progress). */
export async function startDensityAttempt(mode: "guided" | "free_play", startNew = false, assignmentId: string | null = null, me: string | null = null): Promise<DensityAttemptResult> {
  return startAttempt(DENSITY, mode, startNew, assignmentId, me);
}

/** Hands the attempt in (a final save in the same call), then, guided, scores it here and stores the signed score. */
export async function handInDensityAttempt(input: DensityHandIn): Promise<DensityAttemptResult> {
  return handInAttempt(DENSITY, input);
}

/** A density attempt and its score, for the student's report and a teacher's view (a score never stored is stored now). */
export async function getDensityAttempt(attemptId: string): Promise<DensityAttemptResult> {
  return getAttempt(DENSITY, attemptId);
}
