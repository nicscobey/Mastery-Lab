"use server";

import { getAttempt, handInAttempt, startAttempt, type AttemptLab, type AttemptResult, type HandIn } from "@/lib/labs/core/attempt-server";
import { LAB_ID, LAB_VERSION, SCORING_VERSION } from "@/lib/labs/investigation/constants";
import type { TestRow } from "@/lib/labs/investigation/progress";
import { investigationScore, parseSavedInvestigation, type LabEvent, type SavedInvestigation } from "@/lib/labs/investigation/saved";
import type { Score } from "@/lib/labs/investigation/scoring";

// Saved attempts at the unlabeled jar, through the actions every lab shares
// (lib/labs/core/attempt-server.ts). The database draws the jar
// (private.jar_secrets). No score is stored at hand-in: the teacher reads the
// proof first (lib/lab-reading-actions.ts), so until then the attempt is
// "handed in, score pending" and stays out of the class grade.

const JAR: AttemptLab<SavedInvestigation, Score> = {
  labId: LAB_ID,
  labVersion: LAB_VERSION,
  scoringVersion: SCORING_VERSION,
  parse: parseSavedInvestigation,
  usable: (attempt) => attempt.jar !== null,
  scoreFor: (attempt) => ({ score: investigationScore(attempt), toStore: null }),
  stored: () => null,
};

export type InvestigationResult = AttemptResult<SavedInvestigation, Score>;
export type InvestigationHandIn = HandIn<LabEvent, TestRow, string>;

/** Resumes the student's attempt, or starts one (`startNew` abandons the one in progress). */
export async function startInvestigation(startNew = false, assignmentId: string | null = null, me: string | null = null): Promise<InvestigationResult> {
  return startAttempt(JAR, "guided", startNew, assignmentId, me);
}

/** Hands it in, with whatever hasn't been saved yet. */
export async function handInInvestigation(input: InvestigationHandIn): Promise<InvestigationResult> {
  return handInAttempt(JAR, input);
}

/** An attempt and its score so far, for the student's report and the teacher's. */
export async function getInvestigation(attemptId: string): Promise<InvestigationResult> {
  return getAttempt(JAR, attemptId);
}
