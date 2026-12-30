"use server";

import { withPaperPassages } from "@/lib/passages";
import { withPaperPictures } from "@/lib/question-pictures-data";
import { readGiven } from "@/lib/graded-answers";
import { wasKept, type KeptRow } from "@/lib/kept-answers";
import { readAnyPlaced } from "@/lib/placed-answers";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { toResult, withResultPictures, type MyResult } from "@/lib/student-tests";
import { createClient } from "@/lib/supabase/server";
import { isSomeoneElses, SOMEONE_ELSE } from "@/lib/whose-page";
import type { AttemptState } from "@/lib/test-sitting";
import type { SittingSave } from "@/lib/test-sitting-send";

// The student's sitting (docs/redesign-phase-8-plan.md, 8a): starting,
// saving each answer, submitting, and the result. The database decides
// everything (who may start, the deadline and its 10-second grace, grading,
// when results are released); these pass the call on and say what failed.
// No revalidatePath: that would re-render the sitting's page mid-sitting
// (and log a resume); the pages read live data on the next visit.

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Starts the attempt (the clock starts now), or resumes the one in progress.
 * `codeError`: the access code was wrong, missing or locked out (the box is
 * cleared for another try). `codeWait`: refused unchecked because the last
 * wrong code was under 2 seconds ago (what they typed stays).
 * `someoneElse`: refused by the check of who is signed in (`me`: whose page asked).
 */
export async function startTestAttempt(
  periodTestId: string,
  accessCode: string | null = null,
  pageId: string | null = null,
  me: string | null = null,
): Promise<Result<AttemptState> | { ok: false; error: string; someoneElse: true } | { ok: false; error: string; codeError: true; codeWait: boolean }> {
  if (!isUuid(periodTestId) || (accessCode !== null && (typeof accessCode !== "string" || accessCode.length > 40)) || (pageId !== null && !isUuid(pageId))) {
    return { ok: false, error: RELOAD };
  }
  if (await isSomeoneElses(me)) return { ok: false, error: SOMEONE_ELSE, someoneElse: true };
  const supabase = await createClient();
  const code = accessCode?.trim() ? accessCode.trim() : null; // the case matters: kept as typed
  const { data, error } = await supabase.rpc("start_assessment_attempt", { p_assignment_id: periodTestId, p_access_code: code, p_page: pageId });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  // A wrong or refused access code comes back as data (so its log row stays).
  const { code_error: codeError, code_wait: codeWait } = data as { code_error?: unknown; code_wait?: unknown };
  if (typeof codeError === "string") return { ok: false, error: codeError, codeError: true, codeWait: codeWait === true };
  // The wait between attempts isn't over (the result page says until when).
  if ((data as { attempt_wait_until?: unknown }).attempt_wait_until) {
    return { ok: false, error: "Your next attempt can't start yet. Your result page says when." };
  }
  const state = data as AttemptState;
  await Promise.all([withPaperPictures(supabase, state.paper), withPaperPassages(supabase, state.paper)]);
  return { ok: true, value: state };
}

/**
 * Opens the attempt in progress, for one page (`pageId`, new each time a page
 * loads). Where leaving locks, the database takes any other page for "opened
 * again", and gives no paper until a teacher lets them back in. `askedId`:
 * what this page was given when it was asked for (pageAskedFor), if they were looking at it ever since.
 */
export async function openTestAttempt(attemptId: string, pageId: string, askedId: string | null = null): Promise<Result<AttemptState>> {
  if (!isUuid(attemptId) || !isUuid(pageId) || (askedId !== null && !isUuid(askedId))) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("open_assessment_attempt", { p_attempt_id: attemptId, p_page: pageId, p_asked: askedId });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  const state = data as AttemptState;
  await Promise.all([withPaperPictures(supabase, state.paper), withPaperPassages(supabase, state.paper)]);
  return { ok: true, value: state };
}

/** One question at a time: the student moved on to `position` (1-based). Returns the furthest reached. */
export async function reachQuestion(attemptId: string, position: number): Promise<Result<number>> {
  if (!isUuid(attemptId) || !Number.isInteger(position) || position < 1 || position > 500) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assessment_reached", { p_attempt_id: attemptId, p_position: position });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: Number(data) };
}

export type SaveReply = { saved: boolean; status: AttemptState["status"]; deadline_at: string; server_now: string; paused_at?: string | null; locked_at?: string | null };

/** Saves one question's answer (null clears it) and flag. */
export async function saveTestAnswer(
  attemptId: string,
  questionId: string,
  choiceId: string | null,
  flagged: boolean,
  clientAt: string,
): Promise<Result<SaveReply>> {
  if (!isUuid(attemptId) || !isUuid(questionId) || (choiceId !== null && !isUuid(choiceId)) || typeof flagged !== "boolean") {
    return { ok: false, error: RELOAD };
  }
  const at = Number.isNaN(Date.parse(clientAt)) ? null : clientAt;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assessment_answer", {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_choice_id: choiceId,
    p_flagged: flagged,
    p_client_at: at,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: data as SaveReply };
}

/** All that apply: the ticked boxes (none clears the answer) and flag. */
export async function saveTestChoicesAnswer(
  attemptId: string,
  questionId: string,
  choiceIds: string[],
  flagged: boolean,
  clientAt: string,
): Promise<Result<SaveReply>> {
  if (
    !isUuid(attemptId) ||
    !isUuid(questionId) ||
    !Array.isArray(choiceIds) ||
    choiceIds.length > 20 ||
    !choiceIds.every((c) => isUuid(c)) ||
    typeof flagged !== "boolean"
  ) {
    return { ok: false, error: RELOAD };
  }
  const at = Number.isNaN(Date.parse(clientAt)) ? null : clientAt;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assessment_choices_answer", {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_choice_ids: choiceIds,
    p_flagged: flagged,
    p_client_at: at,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: data as SaveReply };
}

/** Fill in the blanks: what's in each blank, in order (all empty clears the answer), and flag. */
export async function saveTestBlanksAnswer(
  attemptId: string,
  questionId: string,
  blanks: string[],
  flagged: boolean,
  clientAt: string,
): Promise<Result<SaveReply>> {
  if (
    !isUuid(attemptId) ||
    !isUuid(questionId) ||
    !Array.isArray(blanks) ||
    blanks.length < 1 ||
    blanks.length > 20 ||
    !blanks.every((b) => typeof b === "string" && b.length <= 500) ||
    typeof flagged !== "boolean"
  ) {
    return { ok: false, error: RELOAD };
  }
  const at = Number.isNaN(Date.parse(clientAt)) ? null : clientAt;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assessment_blanks_answer", {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_blanks: blanks,
    p_flagged: flagged,
    p_client_at: at,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: data as SaveReply };
}

/** A question the teacher grades (what was typed, or "done on paper"), or what was matched, ordered, sorted or clicked. Null clears it. */
export async function saveTestGivenAnswer(attemptId: string, questionId: string, given: unknown, flagged: boolean, clientAt: string): Promise<Result<SaveReply>> {
  if (!isUuid(attemptId) || !isUuid(questionId) || typeof flagged !== "boolean") return { ok: false, error: RELOAD };
  const at = Number.isNaN(Date.parse(clientAt)) ? null : clientAt;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assessment_given_answer", {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_given: readGiven(given) ?? readAnyPlaced(given),
    p_flagged: flagged,
    p_client_at: at,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: data as SaveReply };
}

/** The plain form the database reads (lib/number-answer.ts writes it). */
const PLAIN = /^-?[0-9]+(?:\.[0-9]*)?(?:e[+-]?[0-9]{1,3})?$/;

/** Saves a number question's answer (the plain form and unit; null clears it) and flag. */
export async function saveTestNumberAnswer(
  attemptId: string,
  questionId: string,
  typed: string | null,
  unit: string | null,
  flagged: boolean,
  clientAt: string,
): Promise<Result<SaveReply>> {
  if (
    !isUuid(attemptId) ||
    !isUuid(questionId) ||
    (typed !== null && (typed.length > 100 || !PLAIN.test(typed))) ||
    (unit !== null && (typeof unit !== "string" || unit.length > 30)) ||
    typeof flagged !== "boolean"
  ) {
    return { ok: false, error: RELOAD };
  }
  const at = Number.isNaN(Date.parse(clientAt)) ? null : clientAt;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assessment_number_answer", {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_typed: typed,
    p_unit: typed === null ? null : unit,
    p_flagged: flagged,
    p_client_at: at,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: data as SaveReply };
}

/** Submits (grades at once), and returns the result the student may see. */
export async function submitTestAttempt(attemptId: string): Promise<Result<MyResult>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_assessment_attempt", { p_attempt_id: attemptId });
  if (error) return { ok: false, error: explain(error) };
  const { data, error: readError } = await supabase.rpc("get_assessment_result", { p_attempt_id: attemptId });
  if (readError || !data) return { ok: false, error: readError ? explain(readError) : TRY_AGAIN };
  return { ok: true, value: await withResultPictures(supabase, attemptId, toResult(data as Record<string, unknown>)) };
}

/** Of these answers, the questions whose saved answer is the same. The database shows a student only their own. */
export async function keptAnswers(attemptId: string, answers: SittingSave[]): Promise<Result<string[]>> {
  if (!isUuid(attemptId) || !Array.isArray(answers) || answers.length > 500 || !answers.every((a) => a && isUuid(a.questionId))) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assessment_answers")
    .select("question_id, choice_id, choice_ids, typed_answer, typed_unit, blank_answers, given")
    .eq("attempt_id", attemptId);
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  const rows = new Map((data as KeptRow[]).map((r) => [r.question_id, r]));
  try {
    return { ok: true, value: answers.filter((a) => wasKept(a, rows.get(a.questionId))).map((a) => a.questionId) };
  } catch {
    return { ok: false, error: RELOAD };
  }
}

export type HeartbeatReply = { status: AttemptState["status"]; server_now: string; deadline_at: string; paused_at?: string | null; locked_at?: string | null; back_at?: string | null; /** Questions with an answer saved. */ answered: number };

/** A sign of life for the teacher's live view (every 20 seconds); returns the server's clock and deadline. */
export async function testHeartbeat(attemptId: string): Promise<Result<HeartbeatReply>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assessment_heartbeat", { p_attempt_id: attemptId });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: data as HeartbeatReply };
}
