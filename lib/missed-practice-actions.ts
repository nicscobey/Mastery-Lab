"use server";

import { parseMissed, type MissedWork } from "@/lib/after-score";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { readAnyPlaced } from "@/lib/placed-answers";
import type { ActionResult, AnswerFeedback, Card } from "@/lib/practice-actions";
import { cardFrom, feedbackOf } from "@/lib/practice-cards";
import { createClient } from "@/lib/supabase/server";
import { isSomeoneElses, SOMEONE_ELSE } from "@/lib/whose-page";

// "Practice what you missed" (docs/after-score-design.md): questions on one
// skill a quiz or test cost points on. The database picks the question,
// checks the answer, and decides when the skill is finished and what it earns
// back. The right answer is only sent once the student's own is recorded.

/** The skills that cost points on one score, when it's opened on Grades. `studentId`: the student an observer is looking at. Null: nothing to say. */
export async function getMissedOnScore(courseId: string, periodTestId: string, studentId: string | null): Promise<{ work?: MissedWork | null; error?: string }> {
  await requireUser();
  if (!isUuid(courseId) || !isUuid(periodTestId) || (studentId !== null && !isUuid(studentId))) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } =
    studentId === null
      ? await supabase.rpc("my_missed_skills", { p_assignment_id: periodTestId })
      : await supabase.rpc("observer_missed_skills", { p_student_id: studentId, p_course_id: courseId, p_assignment_id: periodTestId });
  return error ? { error: explain(error) } : { work: parseMissed(data) };
}

/** The question on screen in this skill, or a new one. `swap`: they left it, so it counts for nothing. `me`: whose page asked, for the check of who is signed in. */
export async function nextMissedCard(periodTestId: string, skillId: string, swap: boolean, me: string): Promise<ActionResult<Card>> {
  if (!isUuid(periodTestId) || !isUuid(skillId) || typeof swap !== "boolean") return { ok: false, error: RELOAD };
  if (await isSomeoneElses(me)) return { ok: false, error: SOMEONE_ELSE, someoneElse: true };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("next_missed_card", { p_assignment_id: periodTestId, p_objective_id: skillId, p_swap: swap });
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  return { ok: true, value: await cardFrom(supabase, data, "missed_practice_cards") };
}

/** One whole answer: exactly one of these, by the question's type. */
export type MissedAnswer = {
  choice?: string | null;
  boxes?: string[] | null;
  blanks?: string[] | null;
  placed?: unknown;
  /** A number in its plain form ("2.5e-1"), and the unit as typed. */
  plain?: string | null;
  unit?: string | null;
};

export type MissedFeedback = {
  feedback: AnswerFeedback;
  /** The skill's newest answers with this one, newest first (5 at most). */
  marks: boolean[];
  finished: boolean;
  finishedNow: boolean;
  /** Points this answer earned back. */
  earnedNow: number;
};

const strings = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length > 0 && v.length <= 20 && v.every((s) => typeof s === "string" && s.length <= max);

/** Checks and records an answer. The database refuses one that isn't whole or doesn't fit the question. `me`: whose page this is, as above. */
export async function answerMissedCard(cardId: string, answer: MissedAnswer, me: string): Promise<ActionResult<MissedFeedback>> {
  const bad = { ok: false as const, error: RELOAD };
  if (!isUuid(cardId) || typeof answer !== "object" || answer === null) return bad;
  const args: Record<string, unknown> = { p_card_id: cardId };
  if (answer.choice) {
    if (!isUuid(answer.choice)) return bad;
    args.p_choice_id = answer.choice;
  } else if (answer.boxes) {
    if (!strings(answer.boxes, 40) || !answer.boxes.every((c) => isUuid(c))) return bad;
    args.p_choice_ids = answer.boxes;
  } else if (answer.blanks) {
    if (!strings(answer.blanks, 500)) return bad;
    args.p_blanks = answer.blanks;
  } else if (answer.placed) {
    const clean = readAnyPlaced(answer.placed);
    if (!clean) return bad;
    args.p_given = clean;
  } else if (typeof answer.plain === "string" && answer.plain.length <= 100) {
    if (answer.unit != null && (typeof answer.unit !== "string" || answer.unit.length > 100)) return bad;
    args.p_typed = answer.plain;
    args.p_unit = answer.unit ?? null;
  } else {
    return bad;
  }
  if (await isSomeoneElses(me)) return { ok: false, error: SOMEONE_ELSE, someoneElse: true };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("answer_missed_card", args);
  if (error || !data) return { ok: false, error: error ? explain(error) : TRY_AGAIN };
  const r = data as { marks: boolean[]; finished: boolean; finished_now: boolean; earned_now: number | string };
  return {
    ok: true,
    value: {
      feedback: await feedbackOf(supabase, cardId, data, null, "missed_practice_cards"),
      marks: (r.marks ?? []).map(Boolean),
      finished: r.finished === true,
      finishedNow: r.finished_now === true,
      earnedNow: Number(r.earned_now ?? 0),
    },
  };
}
