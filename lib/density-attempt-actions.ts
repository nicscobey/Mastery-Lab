"use server";

import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/classes";
import { LAB_ID, LAB_VERSION } from "@/lib/labs/density/constants";
import type { Row } from "@/lib/labs/density/model";
import { densityScoreFor, storedDensityScore } from "@/lib/labs/density/pending-score";
import { parseSavedDensityAttempt, type LabEvent, type SavedDensityAttempt } from "@/lib/labs/density/saved";
import { SCORING_VERSION, type AnswerValue, type Score } from "@/lib/labs/density/scoring";
import { signingKey, signScore } from "@/lib/labs/signing";

// Saved density attempts, as titration's (lib/lab-attempt-actions.ts): the
// same RPCs and tables. The database draws the metal and keeps it in
// private.density_secrets; the page gets only the bench (masses, volumes,
// the starting water) until the attempt is handed in. Scoring runs here, on
// the server, with the metal the database returns at hand-in, and is stored
// only with a valid signature. Progress saves go through the shared route
// app/api/labs/attempts/[attemptId]/save. Every call runs as the signed-in
// user; the database checks the rest.

export type DensityAttemptResult =
  | { attempt: SavedDensityAttempt; score: Score | null }
  | { error: "not_student" | "unavailable" | "ended" | "elsewhere" };

type DbError = { code?: string; message?: string } | null;
const failure = (error: DbError): { error: "not_student" | "unavailable" | "ended" | "elsewhere" } => {
  if (error?.code === "42501") return { error: "not_student" };
  if (error?.code === "55000" && error.message?.includes("open somewhere else")) return { error: "elsewhere" };
  if (error?.code === "55000") return { error: "ended" };
  return { error: "unavailable" };
};

/** Resumes the student's density attempt in this mode, or starts one (`startNew` abandons the one in progress). */
export async function startDensityAttempt(mode: "guided" | "free_play", startNew = false, assignmentId: string | null = null): Promise<DensityAttemptResult> {
  if (mode !== "guided" && mode !== "free_play") return { error: "unavailable" };
  if (assignmentId !== null && (typeof assignmentId !== "string" || !isUuid(assignmentId) || mode !== "guided")) return { error: "unavailable" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_lab_attempt", {
    p_lab_id: LAB_ID,
    p_lab_version: LAB_VERSION,
    p_mode: mode,
    p_start_new: startNew === true,
    p_assignment_id: assignmentId,
  });
  if (error) return assignmentId && error.code === "42501" ? { error: "unavailable" } : failure(error);
  try {
    const attempt = parseSavedDensityAttempt(data);
    // The bench can't be drawn without its samples.
    if (!attempt.sim) return { error: "unavailable" };
    return { attempt, score: null };
  } catch {
    return { error: "unavailable" };
  }
}

export type DensityHandIn = {
  attemptId: string;
  revision: number;
  tabId: string;
  /** Events not yet saved. */
  events: LabEvent[];
  rows: Row[];
  answers: Record<string, AnswerValue>;
};

/** Hands the attempt in (a final save in the same call), then, guided, scores it here and stores the signed score. */
export async function handInDensityAttempt(input: DensityHandIn): Promise<DensityAttemptResult> {
  if (!input || typeof input.attemptId !== "string" || !isUuid(input.attemptId) || typeof input.tabId !== "string" || !isUuid(input.tabId)) {
    return { error: "unavailable" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hand_in_lab_attempt", {
    p_attempt_id: input.attemptId,
    p_revision: input.revision,
    p_tab_id: input.tabId,
    p_events: input.events,
    p_trials: input.rows,
    p_answers: input.answers,
  });
  if (error) return failure(error);
  let attempt: SavedDensityAttempt;
  try {
    attempt = parseSavedDensityAttempt(data);
  } catch {
    return { error: "unavailable" };
  }
  return { attempt, score: await scoreAndStore(attempt) };
}

/** A density attempt and its score, for the student's report and a teacher's view (a score never stored is stored now). */
export async function getDensityAttempt(attemptId: string): Promise<DensityAttemptResult> {
  if (typeof attemptId !== "string" || !isUuid(attemptId)) return { error: "unavailable" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_lab_attempt", { p_attempt_id: attemptId });
  if (error) return failure(error);
  let attempt: SavedDensityAttempt;
  try {
    attempt = parseSavedDensityAttempt(data);
  } catch {
    return { error: "unavailable" };
  }
  if (attempt.status !== "handed_in") return { attempt, score: null };
  return { attempt, score: await scoreAndStore(attempt) };
}

async function scoreAndStore(attempt: SavedDensityAttempt): Promise<Score | null> {
  const { score, toStore } = densityScoreFor(attempt);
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
  return storedDensityScore({ total: Number(data.total), areas: data.areas, scoringVersion: SCORING_VERSION }) ?? score;
}
