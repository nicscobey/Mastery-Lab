"use server";

import { createClient } from "@/lib/supabase/server";
import type { AnswerValue, LabEvent, TrialData } from "@/lib/labs/titration/attempt";
import { LAB_ID, LAB_VERSION } from "@/lib/labs/titration/constants";
import { labScoreFor, storedScore } from "@/lib/labs/titration/pending-score";
import { parseSavedAttempt, type SavedAttempt } from "@/lib/labs/titration/saved";
import { SCORING_VERSION, type Score } from "@/lib/labs/titration/scoring";
import { signingKey, signScore } from "@/lib/labs/signing";
import { isUuid } from "@/lib/classes";

// Saved lab attempts (docs/lab-attempts-design.md). Starting and handing in
// go through here; progress saves go through the route handler
// app/api/labs/attempts/[attemptId]/save (so the page can save as it closes).
// Every call runs as the signed-in student; the database checks the rest.

export type LabAttemptResult =
  | { attempt: SavedAttempt; score: Score | null }
  | { error: "not_student" | "unavailable" | "ended" | "elsewhere" };

type DbError = { code?: string; message?: string } | null;
const failure = (error: DbError): { error: "not_student" | "unavailable" | "ended" | "elsewhere" } => {
  if (error?.code === "42501") return { error: "not_student" };
  if (error?.code === "55000" && error.message?.includes("open somewhere else")) return { error: "elsewhere" };
  if (error?.code === "55000") return { error: "ended" };
  return { error: "unavailable" };
};

/**
 * Resumes the student's attempt in this mode, or starts one (`startNew`:
 * abandons the one in progress first). With `assignmentId`, the attempt is
 * for that lab assignment (guided only; phase 7): it never touches free play
 * or another class's attempt.
 */
export async function startLabAttempt(
  mode: "guided" | "free_play",
  startNew = false,
  assignmentId: string | null = null,
): Promise<LabAttemptResult> {
  if (mode !== "guided" && mode !== "free_play") return { error: "unavailable" };
  if (assignmentId !== null && (typeof assignmentId !== "string" || !isUuid(assignmentId) || mode !== "guided")) {
    return { error: "unavailable" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_lab_attempt", {
    p_lab_id: LAB_ID,
    p_lab_version: LAB_VERSION,
    p_mode: mode,
    p_start_new: startNew === true,
    p_assignment_id: assignmentId,
  });
  // An assignment that's closed or archived isn't "not a student": say it can't be saved.
  if (error) return assignmentId && error.code === "42501" ? { error: "unavailable" } : failure(error);
  try {
    return { attempt: parseSavedAttempt(data), score: null };
  } catch {
    return { error: "unavailable" };
  }
}

export type HandInInput = {
  attemptId: string;
  revision: number;
  tabId: string;
  /** Events not yet saved. */
  events: LabEvent[];
  trials: TrialData[];
  answers: Record<string, AnswerValue>;
};

/**
 * Hands the attempt in (a final save in the same call), then, for a guided
 * attempt, scores it here on the server and stores the signed score (§5.2).
 */
export async function handInLabAttempt(input: HandInInput): Promise<LabAttemptResult> {
  if (!input || typeof input.attemptId !== "string" || !isUuid(input.attemptId) || typeof input.tabId !== "string" || !isUuid(input.tabId)) {
    return { error: "unavailable" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hand_in_lab_attempt", {
    p_attempt_id: input.attemptId,
    p_revision: input.revision,
    p_tab_id: input.tabId,
    p_events: input.events,
    p_trials: input.trials,
    p_answers: input.answers,
  });
  if (error) return failure(error);
  let attempt: SavedAttempt;
  try {
    attempt = parseSavedAttempt(data);
  } catch {
    return { error: "unavailable" };
  }
  return { attempt, score: await scoreAndStore(attempt) };
}

/**
 * A handed-in attempt and its score. A guided attempt handed in without a
 * score (the signing failed, or it was handed in some other way) is scored
 * now: the record is frozen, so the score is the same whenever it's worked out.
 * The student's report and a teacher's view both load attempts through here.
 */
export async function getLabAttempt(attemptId: string): Promise<LabAttemptResult> {
  if (typeof attemptId !== "string" || !isUuid(attemptId)) return { error: "unavailable" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_lab_attempt", { p_attempt_id: attemptId });
  if (error) return failure(error);
  let attempt: SavedAttempt;
  try {
    attempt = parseSavedAttempt(data);
  } catch {
    return { error: "unavailable" };
  }
  if (attempt.status !== "handed_in") return { attempt, score: null };
  return { attempt, score: await scoreAndStore(attempt) };
}

/** The attempt's score; one never stored is signed and stored now (it's retried on every load until it is). */
async function scoreAndStore(attempt: SavedAttempt): Promise<Score | null> {
  const { score, toStore } = labScoreFor(attempt);
  if (!toStore) return score;
  const key = signingKey();
  if (!key) return score; // Shown, but stored only once the key is set.
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_lab_score", {
    p_attempt_id: attempt.attemptId,
    p_scoring_version: SCORING_VERSION,
    p_score_text: toStore,
    p_key_id: key.id,
    p_signature: signScore(key, attempt.attemptId, SCORING_VERSION, toStore),
  });
  if (error || !data) return score;
  return storedScore({ total: Number(data.total), areas: data.areas, scoringVersion: SCORING_VERSION }) ?? score;
}
