"use server";

import type { BlankLayout } from "@/lib/blanks-answer";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import type { OffPart, ShownAnswer } from "@/lib/number-answer";
import { readAnyPlaced, type PlacedAsk, type PlacedMarks } from "@/lib/placed-answers";
import { toPracticeType, type PracticeAnswerType } from "@/lib/question-types";
import { parseStarAward, parseStarsInfo, type StarAward, type StarsInfo } from "@/lib/quest";
import type { PictureMap } from "@/lib/question-pictures";
import { cardPassages, type ShownPassage } from "@/lib/passages";
import { cardPictures } from "@/lib/question-pictures-data";
import { createClient } from "@/lib/supabase/server";

// Practice writes. Grading, mastery and question selection all happen in the
// database (start_attempt, submit_response, complete_attempt); the answer key
// is only revealed after the student's own answer is recorded.

export type AnswerFeedback = {
  isCorrect: boolean;
  /** Null for a number question. */
  correctChoiceId: string | null;
  /** What the choices they picked say, by choice. */
  choiceFeedback?: Record<string, string> | null;
  explanation: string | null;
  explanationHtml?: string | null;
  /** The explanation's pictures, by picture id; absent when it has none. */
  explanationPictures?: PictureMap;
  /** A number answer that's wrong: the first part that's off (the hint). */
  offPart: OffPart | null;
  /** A number question: the answer to show ("The answer: 0.250 M"). */
  numberAnswer: ShownAnswer | null;
  /** All that apply: the right boxes, and how many the student got right and wrong. */
  choices?: ChoicesFeedback | null;
  /** Fill in the blanks: each blank right or wrong, and the right answers. */
  blanks?: { results: boolean[]; shown: string[] } | null;
  /** Matching, order, sort, click the picture: each part right or wrong, and the right answers. */
  placed?: PlacedMarks | null;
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
  /** Stars this answer earned, as the server decided (null when stars are off). */
  stars: StarAward | null;
};

export type ChoicesFeedback = {
  correctChoiceIds: string[];
  rightTicked: number;
  wrongTicked: number;
  rightTotal: number;
};

export type Card = {
  itemId: string;
  objectiveId: string;
  prompt: string;
  promptHtml?: string | null;
  choices: { id: string; body: string; body_html?: string | null }[];
  answerType: PracticeAnswerType;
  /** Matching, order, sort, click the picture: what to place (never the answers). */
  ask?: PlacedAsk | null;
  /** Fill in the blanks: how to draw each blank (never its answers). */
  blanks?: BlankLayout[] | null;
  /** A number question that asks for units. */
  asksUnit: boolean;
  /** The card's pictures, by picture id. */
  pictures?: PictureMap;
  /** Its shared passage (K5), shown above the question. */
  passage?: ShownPassage;
};

export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: string };

function refresh(assignmentId?: string) {
  revalidatePath("/");
  if (assignmentId) revalidatePath(`/assignments/${assignmentId}`);
}

/** Resumes the in-progress attempt or starts a new one, then opens it. */
export async function startPractice(assignmentId: string): Promise<{ error?: string } | undefined> {
  if (!isUuid(assignmentId)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_attempt", { p_assignment_id: assignmentId });
  if (error || !data) return { error: error ? explain(error) : TRY_AGAIN };
  const attempt = data as { attempt_id: string };
  refresh(assignmentId);
  redirect(`/attempts/${attempt.attempt_id}`);
}

/** The card on screen, or a newly dealt one (one at a time, server-chosen). */
export async function nextCard(
  attemptId: string,
): Promise<ActionResult<Card | { sessionEnded: true }>> {
  if (!isUuid(attemptId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("next_card", { p_attempt_id: attemptId });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  const c = data as {
    session_ended?: boolean;
    item_id: string;
    objective_id: string;
    prompt: string;
    prompt_html?: string | null;
    choices: { id: string; body: string; body_html?: string | null }[] | null;
    answer_type?: string;
    ask?: PlacedAsk | null;
    asks_unit?: boolean;
    blanks?: BlankLayout[] | null;
  };
  if (c.session_ended) return { ok: true, value: { sessionEnded: true } };
  const [pictures, passages] = await Promise.all([
    cardPictures(supabase, [{ itemId: c.item_id, ask: c.ask, texts: [c.prompt, ...(c.choices ?? []).map((x) => x.body)] }]),
    cardPassages(supabase, [c.item_id]),
  ]);
  return {
    ok: true,
    value: {
      itemId: c.item_id,
      objectiveId: c.objective_id,
      prompt: c.prompt,
      promptHtml: c.prompt_html ?? null,
      choices: c.choices ?? [],
      answerType: toPracticeType(c.answer_type),
      blanks: c.blanks ?? null,
      ask: c.ask ?? null,
      asksUnit: c.asks_unit === true,
      ...(pictures[c.item_id] ? { pictures: pictures[c.item_id] } : {}),
      ...(passages[c.item_id] ? { passage: passages[c.item_id] } : {}),
    },
  };
}

export async function submitAnswer(
  assignmentId: string,
  itemId: string,
  choiceId: string,
): Promise<ActionResult<AnswerFeedback>> {
  if (!isUuid(assignmentId) || !isUuid(itemId) || !isUuid(choiceId)) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_response", {
    p_attempt_item_id: itemId,
    p_choice_id: choiceId,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return feedbackFrom(supabase, assignmentId, itemId, data);
}

/** All that apply: the ticked boxes (at least one). */
export async function submitChoicesAnswer(
  assignmentId: string,
  itemId: string,
  choiceIds: string[],
): Promise<ActionResult<AnswerFeedback>> {
  if (!isUuid(assignmentId) || !isUuid(itemId) || !Array.isArray(choiceIds) || choiceIds.length > 20 || !choiceIds.every((c) => isUuid(c))) {
    return { ok: false, error: RELOAD };
  }
  if (choiceIds.length === 0) return { ok: false, error: "Tick at least one box, then check your answer." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_choices_response", {
    p_attempt_item_id: itemId,
    p_choice_ids: choiceIds,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return feedbackFrom(supabase, assignmentId, itemId, data);
}

/** Fill in the blanks: one text per blank, every one filled in. */
export async function submitBlanksAnswer(
  assignmentId: string,
  itemId: string,
  blanks: string[],
): Promise<ActionResult<AnswerFeedback>> {
  if (!isUuid(assignmentId) || !isUuid(itemId) || !Array.isArray(blanks) || blanks.length === 0 || blanks.length > 20 || !blanks.every((b) => typeof b === "string" && b.length <= 500)) {
    return { ok: false, error: RELOAD };
  }
  if (blanks.some((b) => !b.trim())) return { ok: false, error: "Fill in every blank, then check your answer." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_blanks_response", { p_attempt_item_id: itemId, p_blanks: blanks });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return feedbackFrom(supabase, assignmentId, itemId, data);
}

/** Matching, order, sort, click the picture: everything placed (the database checks it's whole). */
export async function submitGivenAnswer(assignmentId: string, itemId: string, given: unknown): Promise<ActionResult<AnswerFeedback>> {
  const clean = readAnyPlaced(given);
  if (!isUuid(assignmentId) || !isUuid(itemId) || !clean) return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_given_response", { p_attempt_item_id: itemId, p_given: clean });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return feedbackFrom(supabase, assignmentId, itemId, data);
}

/** A number answer: the plain form ("2.5e-1") and the unit as typed (or null). Never counted if it can't be read. */
export async function submitNumberAnswer(
  assignmentId: string,
  itemId: string,
  plain: string,
  unit: string | null,
): Promise<ActionResult<AnswerFeedback>> {
  if (!isUuid(assignmentId) || !isUuid(itemId) || typeof plain !== "string" || (unit !== null && typeof unit !== "string")) {
    return { ok: false, error: RELOAD };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_number_response", {
    p_attempt_item_id: itemId,
    p_typed: plain,
    p_unit: unit,
  });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return feedbackFrom(supabase, assignmentId, itemId, data);
}

async function feedbackFrom(
  supabase: Awaited<ReturnType<typeof createClient>>,
  assignmentId: string,
  itemId: string,
  data: unknown,
): Promise<ActionResult<AnswerFeedback>> {
  const r = data as {
    is_correct: boolean;
    correct_choice_id: string | null;
    off_part?: OffPart | null;
    number_answer?: ShownAnswer | null;
    correct_choice_ids?: string[] | null;
    right_ticked?: number | null;
    wrong_ticked?: number | null;
    right_total?: number | null;
    blank_results?: boolean[] | null;
    blanks_shown?: string[] | null;
    placed?: PlacedMarks | null;
    choice_feedback?: Record<string, string> | null;
    explanation: string | null;
    explanation_html?: string | null;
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
    stars?: unknown;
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
  // Answered now: the explanation's pictures are the student's to see.
  const pictures = await cardPictures(supabase, [{ itemId, texts: [r.explanation] }]);
  return {
    ok: true,
    value: {
      isCorrect: r.is_correct,
      correctChoiceId: r.correct_choice_id ?? null,
      choiceFeedback: r.choice_feedback ?? null,
      explanation: r.explanation,
      explanationHtml: r.explanation_html ?? null,
      ...(pictures[itemId] ? { explanationPictures: pictures[itemId] } : {}),
      offPart: r.off_part ?? null,
      numberAnswer: r.number_answer ?? null,
      blanks: r.blank_results ? { results: r.blank_results, shown: r.blanks_shown ?? [] } : null,
      placed: r.placed ?? null,
      choices: r.correct_choice_ids
        ? {
            correctChoiceIds: r.correct_choice_ids,
            rightTicked: Number(r.right_ticked ?? 0),
            wrongTicked: Number(r.wrong_ticked ?? 0),
            rightTotal: Number(r.right_total ?? r.correct_choice_ids.length),
          }
        : null,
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
      stars: parseStarAward(r.stars),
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
  if (!isUuid(attemptId) || !isUuid(assignmentId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_attempt", { p_attempt_id: attemptId });
  // Already ended is fine: the goal state is reached.
  if (error && !/already ended/.test(error.message)) return { error: explain(error) };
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

/** The student's own Plain look switch (docs/game-mode-design.md, GQ1). Kept on their profile. */
export async function setPracticeLook(plain: boolean): Promise<ActionResult<boolean>> {
  if (typeof plain !== "boolean") return { ok: false, error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_practice_look", { p_plain: plain });
  if (error) return { ok: false, error: explain(error) };
  return { ok: true, value: plain };
}

/** The student's own stars, fresh, for the results screen; null if they can't be read. */
export async function getMyStars(assignmentId: string, attemptId: string): Promise<StarsInfo | null> {
  if (!isUuid(assignmentId) || !isUuid(attemptId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_stars", { p_assignment_id: assignmentId, p_attempt_id: attemptId });
  return error ? null : parseStarsInfo(data);
}
