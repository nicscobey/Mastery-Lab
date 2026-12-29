"use server";

import { getAttempt, handInAttempt, startAttempt, type AttemptLab, type AttemptResult, type HandIn } from "@/lib/labs/core/attempt-server";
import { isDissection, regionIdOf } from "@/lib/labs/dissection/labs";
import { dissectionScoreFor, storedDissectionScore } from "@/lib/labs/dissection/pending-score";
import { regionOn } from "@/lib/labs/dissection/regions";
import { parseSavedDissection, type LabEvent, type SavedDissection } from "@/lib/labs/dissection/saved";
import { LAB_VERSION, SCORING_VERSION, type LayerRow, type Score } from "@/lib/labs/dissection/scoring";

// Saved dissections, through the actions every lab shares
// (lib/labs/core/attempt-server.ts). One lab id for each region; the page says
// which, and the database checks it's the one that was assigned.

function lab(labId: unknown): AttemptLab<SavedDissection, Score> | null {
  if (typeof labId !== "string" || !isDissection(labId)) return null;
  const region = regionOn("male", regionIdOf(labId));
  return {
    labId,
    labVersion: LAB_VERSION,
    scoringVersion: SCORING_VERSION,
    parse: (data) => parseSavedDissection(data, labId, region),
    scoreFor: (attempt) => dissectionScoreFor(attempt, region),
    stored: storedDissectionScore,
  };
}

export type DissectionResult = AttemptResult<SavedDissection, Score>;
export type DissectionHandIn = HandIn<LabEvent, LayerRow, string>;

/** Resumes the student's attempt at this region, or starts one (`startNew` abandons the one in progress). */
export async function startDissection(labId: string, startNew: boolean, assignmentId: string | null): Promise<DissectionResult> {
  const l = lab(labId);
  return l ? startAttempt(l, "guided", startNew, assignmentId) : { error: "unavailable" };
}

/** Hands the attempt in (a final save in the same call), then scores it here and stores the signed score. */
export async function handInDissection(labId: string, input: DissectionHandIn): Promise<DissectionResult> {
  const l = lab(labId);
  return l ? handInAttempt(l, input) : { error: "unavailable" };
}

/** An attempt and its score, for the student's report and a teacher's view. */
export async function getDissection(labId: string, attemptId: string): Promise<DissectionResult> {
  const l = lab(labId);
  return l ? getAttempt(l, attemptId) : { error: "unavailable" };
}
