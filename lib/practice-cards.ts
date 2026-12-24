import type { BlankLayout } from "@/lib/blanks-answer";
import type { OffPart, ShownAnswer } from "@/lib/number-answer";
import { cardPassages } from "@/lib/passages";
import type { PlacedAsk, PlacedMarks } from "@/lib/placed-answers";
import type { AnswerFeedback, Card } from "@/lib/practice-actions";
import { parseStarAward } from "@/lib/quest";
import { cardPictures } from "@/lib/question-pictures-data";
import { toPracticeType } from "@/lib/question-types";
import type { createClient } from "@/lib/supabase/server";

// What the database says about a practice question and its answer, as the
// page shows them. Practice and "Practice what you missed" get the same
// shapes (private.card_payload, private.record_practice_answer), from their
// own tables. Server only.

type Supabase = Awaited<ReturnType<typeof createClient>>;
/** Where the cards are kept. */
export type CardTable = "attempt_items" | "missed_practice_cards";

/** A dealt question with its pictures and passage. */
export async function cardFrom(supabase: Supabase, data: unknown, table: CardTable): Promise<Card> {
  const c = data as {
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
  const [pictures, passages] = await Promise.all([
    cardPictures(supabase, [{ itemId: c.item_id, ask: c.ask, texts: [c.prompt, ...(c.choices ?? []).map((x) => x.body)] }], table),
    cardPassages(supabase, [c.item_id], table),
  ]);
  return {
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
  };
}

/** What's said about an answer. `marks`: the skill's newest answers, newest first. */
export async function feedbackOf(supabase: Supabase, itemId: string, data: unknown, marks: boolean[] | null, table: CardTable): Promise<AnswerFeedback> {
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
    objective?: {
      objective_id: string;
      distinct_answered: number;
      window_correct: number;
      recent5_correct: number;
      is_mastered: boolean;
    } | null;
    current_pct?: number | string | null;
    response_ms?: number | null;
    previous_response_ms?: number | null;
    stars?: unknown;
  };
  // Answered now: the explanation's pictures are the student's to see.
  const pictures = await cardPictures(supabase, [{ itemId, texts: [r.explanation] }], table);
  return {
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
    objective: r.objective
      ? {
          objectiveId: r.objective.objective_id,
          distinctAnswered: r.objective.distinct_answered,
          windowCorrect: r.objective.window_correct,
          recent5Correct: r.objective.recent5_correct,
          mastered: r.objective.is_mastered,
        }
      : null,
    marks,
    currentPct: Number(r.current_pct ?? 0),
    responseMs: r.response_ms ?? null,
    previousResponseMs: r.previous_response_ms ?? null,
    stars: parseStarAward(r.stars),
  };
}
