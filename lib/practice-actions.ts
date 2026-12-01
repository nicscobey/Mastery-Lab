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
  currentPct: number;
};

export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: string };

function practiceError(message: string): string {
  if (message.includes("practice is not available")) {
    return "This assignment isn't open for practice right now.";
  }
  if (message.includes("already been answered")) return "You've already answered this question.";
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
  const attempt = data as { attempt_id: string; items: unknown[] };
  if (attempt.items.length === 0) {
    return { error: "There aren't any questions to practice right now. Ask your teacher." };
  }
  refresh(assignmentId);
  redirect(`/attempts/${attempt.attempt_id}`);
}

export async function submitAnswer(itemId: string, choiceId: string): Promise<ActionResult<AnswerFeedback>> {
  if (!isUuid(itemId) || !isUuid(choiceId)) return { ok: false, error: "Invalid request." };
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
  };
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
      currentPct: Number(r.current_pct ?? 0),
    },
  };
}

/** Ends the attempt. Unanswered questions come back first next time. */
export async function finishAttempt(attemptId: string, assignmentId: string): Promise<{ error?: string }> {
  if (!isUuid(attemptId) || !isUuid(assignmentId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_attempt", { p_attempt_id: attemptId });
  // Already ended is fine: the goal state is reached.
  if (error && !/already ended/.test(error.message)) return { error: practiceError(error.message) };
  refresh(assignmentId);
  return {};
}

/** Refreshes the overview pages after answers were submitted. */
export async function refreshPractice(assignmentId: string): Promise<void> {
  if (isUuid(assignmentId)) refresh(assignmentId);
}
