"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Practice writes. Grading, mastery and question selection all happen in the
// database (start_attempt, submit_response, complete_attempt); the answer key
// is only revealed after the student's own answer is recorded.

export type AnswerFeedback = {
  isCorrect: boolean;
  correctChoiceId: string;
  explanation: string | null;
  objective: {
    objectiveId: string;
    distinctAnswered: number;
    windowCorrect: number;
    recent5Correct: number;
    mastered: boolean;
  } | null;
  /** The skill's newest answers with this one, newest first; null if they couldn't be read. */
  marks: boolean[] | null;
  currentPct: number;
  /** Server-measured time for this answer (null for pre-loop sessions). */
  responseMs: number | null;
  /** The student's previous time on this question in this assignment. */
  previousResponseMs: number | null;
};

export type Card = {
  itemId: string;
  objectiveId: string;
  prompt: string;
  choices: { id: string; body: string }[];
};

export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: string };

function practiceError(message: string): string {
  if (message.includes("this practice has closed")) return "This practice has closed: its grade lock has passed.";
  if (message.includes("practice is not available")) {
    return "This assignment isn't open for practice right now.";
  }
  if (message.includes("already been answered")) return "You've already answered this question.";
  if (message.includes("was voided")) return "You left the review while this question was on screen, so it won't count.";
  if (message.includes("no questions to practice")) return "There aren't any questions to practice right now. Ask your teacher.";
  if (message.includes("attempt has ended") || message.includes("already ended")) {
    return "This practice session has ended. Start a new one from the assignment page.";
  }
  return "Something went wrong. Please try again.";
}

function refresh(assignmentId?: string) {
  revalidatePath("/");
  if (assignmentId) revalidatePath(`/assignments/${assignmentId}`);
}

/** Resumes the in-progress attempt or starts a new one, then opens it. */
export async function startPractice(assignmentId: string): Promise<{ error?: string } | undefined> {
  if (!isUuid(assignmentId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_attempt", { p_assignment_id: assignmentId });
  if (error || !data) return { error: practiceError(error?.message ?? "") };
  const attempt = data as { attempt_id: string };
  refresh(assignmentId);
  redirect(`/attempts/${attempt.attempt_id}`);
}

/** The card on screen, or a newly dealt one (one at a time, server-chosen). */
export async function nextCard(
  attemptId: string,
): Promise<ActionResult<Card | { sessionEnded: true }>> {
  if (!isUuid(attemptId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("next_card", { p_attempt_id: attemptId });
  if (error || !data) return { ok: false, error: practiceError(error?.message ?? "") };
  const c = data as {
    session_ended?: boolean;
    item_id: string;
    objective_id: string;
    prompt: string;
    choices: { id: string; body: string }[];
  };
  if (c.session_ended) return { ok: true, value: { sessionEnded: true } };
  return { ok: true, value: { itemId: c.item_id, objectiveId: c.objective_id, prompt: c.prompt, choices: c.choices } };
}

export async function submitAnswer(
  assignmentId: string,
  itemId: string,
  choiceId: string,
): Promise<ActionResult<AnswerFeedback>> {
  if (!isUuid(assignmentId) || !isUuid(itemId) || !isUuid(choiceId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_response", {
    p_attempt_item_id: itemId,
    p_choice_id: choiceId,
  });
  if (error || !data) return { ok: false, error: practiceError(error?.message ?? "") };
  const r = data as {
    is_correct: boolean;
    correct_choice_id: string;
    explanation: string | null;
    objective: {
      objective_id: string;
      distinct_answered: number;
      window_correct: number;
      recent5_correct: number;
      is_mastered: boolean;
    } | null;
    current_pct: number | string | null;
    response_ms: number | null;
    previous_response_ms: number | null;
  };
  // For the next-goal meter. The answer is already saved: if this read fails,
  // practice goes on without the meter. (The view only holds the caller's own.)
  const recent = r.objective
    ? await supabase
        .from("my_recent_answers")
        .select("is_correct")
        .eq("assignment_id", assignmentId)
        .eq("objective_id", r.objective.objective_id)
        .order("recency", { ascending: true })
    : null;
  return {
    ok: true,
    value: {
      isCorrect: r.is_correct,
      correctChoiceId: r.correct_choice_id,
      explanation: r.explanation,
      objective: r.objective && {
        objectiveId: r.objective.objective_id,
        distinctAnswered: r.objective.distinct_answered,
        windowCorrect: r.objective.window_correct,
        recent5Correct: r.objective.recent5_correct,
        mastered: r.objective.is_mastered,
      },
      marks: recent?.data?.length ? recent.data.map((m) => Boolean(m.is_correct)) : null,
      currentPct: Number(r.current_pct ?? 0),
      responseMs: r.response_ms,
      previousResponseMs: r.previous_response_ms,
    },
  };
}

/**
 * Ends the session and returns its final counts from the server (the
 * browser's tally can miss a card voided as the page reloaded).
 */
export async function finishAttempt(
  attemptId: string,
  assignmentId: string,
): Promise<{ error?: string; counts?: { answered: number; correct: number; voided: number } }> {
  if (!isUuid(attemptId) || !isUuid(assignmentId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_attempt", { p_attempt_id: attemptId });
  // Already ended is fine: the goal state is reached.
  if (error && !/already ended/.test(error.message)) return { error: practiceError(error.message) };
  refresh(assignmentId);
  const { data } = await supabase.rpc("get_attempt", { p_attempt_id: attemptId });
  const p = data as { answered_count?: number; correct_count?: number; voided_count?: number } | null;
  return p
    ? { counts: { answered: Number(p.answered_count), correct: Number(p.correct_count), voided: Number(p.voided_count) } }
    : {};
}

/** Refreshes the overview pages after answers were submitted. */
export async function refreshPractice(assignmentId: string): Promise<void> {
  if (isUuid(assignmentId)) refresh(assignmentId);
}
