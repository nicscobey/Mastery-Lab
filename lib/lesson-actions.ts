"use server";

import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { getAttempt, startAttempt } from "@/lib/labs/core/attempt-server";
import { finalState, lessonLab, type LessonFinal, type LessonPlace } from "@/lib/lessons/attempt";
import { getLesson } from "@/lib/lessons/catalog";
import { findQuestion, pickQuestion, type SavedAnswer } from "@/lib/lessons/final";
import { FINAL_COUNT, type Checked } from "@/lib/lessons/types";
import { createClient } from "@/lib/supabase/server";

// Playing a lesson (docs/lessons-design.md). The page never holds the six
// end questions' answers: it gets one question at a time, sends what the
// student put, and is told whether it was right only after the database has
// kept it. The first answer to a question is the one that counts. Every call
// runs as the signed-in user; the database checks whose attempt it is, the
// order, and that it's still open to them.

export type LessonError = { error: "not_student" | "unavailable" | "ended" | "elsewhere" | "someone_else" };

export type OpenLesson = {
  attemptId: string;
  revision: number;
  lastEventSeq: number;
  place: LessonPlace | null;
  final: LessonFinal;
};

/** Resumes the student's attempt at this lesson, or starts one (`startNew` leaves the one in progress behind). */
export async function openLessonAttempt(lessonId: string, assignmentId: string, startNew: boolean, me: string): Promise<OpenLesson | LessonError> {
  if (!getLesson(lessonId)) return { error: "unavailable" };
  const r = await startAttempt(lessonLab(lessonId), "guided", startNew === true, assignmentId, me);
  if ("error" in r) return r;
  return opened(lessonId, r.attempt);
}

/** An attempt whose six are answered but not explained yet, opened again to write that. */
export async function openLessonToExplain(lessonId: string, attemptId: string): Promise<OpenLesson | LessonError> {
  if (!getLesson(lessonId)) return { error: "unavailable" };
  const [r, user] = await Promise.all([getAttempt(lessonLab(lessonId), attemptId), getCurrentUser()]);
  if ("error" in r) return r;
  if (r.attempt.studentId !== user?.id || r.attempt.status !== "handed_in" || r.attempt.why) return { error: "ended" };
  return opened(lessonId, r.attempt);
}

const opened = (lessonId: string, a: Parameters<typeof lessonState>[1] & Pick<OpenLesson, "attemptId" | "revision" | "lastEventSeq" | "place">): OpenLesson => ({
  attemptId: a.attemptId,
  revision: a.revision,
  lastEventSeq: a.lastEventSeq,
  place: a.place,
  final: lessonState(lessonId, a),
});
const lessonState = (lessonId: string, a: { studentId: string; draw: number; answers: SavedAnswer[] }) => finalState(lessonId, a.studentId, a.draw, a.answers);

export type AnswerReply = { result: Pick<Checked, "right" | "missed" | "reveal">; final: LessonFinal };

const isAnswer = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x) && JSON.stringify(x).length <= 4000;

/** Keeps and checks one end question's answer. Sent twice, it gives the same reply. */
export async function answerLesson(lessonId: string, attemptId: string, number: number, answer: Record<string, unknown>): Promise<AnswerReply | LessonError> {
  if (!getLesson(lessonId) || !isUuid(attemptId) || !Number.isInteger(number) || number < 1 || number > FINAL_COUNT || !isAnswer(answer)) return { error: "unavailable" };
  const lab = lessonLab(lessonId);
  const r = await getAttempt(lab, attemptId);
  if ("error" in r) return r;
  const { attempt } = r;

  let saved = attempt.answers.find((a) => a.number === number);
  if (!saved) {
    const question = pickQuestion(lessonId, attempt.studentId, attempt.draw, number);
    if (!question?.check(answer)) return { error: "unavailable" };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("answer_lesson_question", { p_attempt_id: attemptId, p_number: number, p_question: question.id, p_answer: answer });
    if (error) return { error: error.code === "55000" ? "ended" : "unavailable" };
    // What the database kept, which is the first answer if two arrived.
    saved = { number, question: (data as SavedAnswer).question, answer: (data as SavedAnswer).answer };
    // The sixth hands it in: loading it again scores it and stores the score.
    if (number === FINAL_COUNT) await getAttempt(lab, attemptId);
  }
  const checked = findQuestion(lessonId, number, saved.question)?.check(saved.answer);
  if (!checked) return { error: "unavailable" };
  const answers = [...attempt.answers.filter((a) => a.number !== number), saved].sort((a, b) => a.number - b.number);
  return {
    result: { right: checked.right, missed: checked.missed, reveal: checked.reveal },
    final: finalState(lessonId, attempt.studentId, attempt.draw, answers),
  };
}

/** Keeps the explanation written after the sixth question. */
export async function explainLesson(lessonId: string, attemptId: string, text: string, help: boolean): Promise<{ ok: true } | LessonError> {
  if (!getLesson(lessonId) || !isUuid(attemptId) || typeof text !== "string" || !text.trim()) return { error: "unavailable" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("answer_lesson_question", {
    p_attempt_id: attemptId,
    p_number: FINAL_COUNT + 1,
    p_question: "why",
    p_answer: { text: text.trim().slice(0, 1500), help: help === true },
  });
  if (error) return { error: error.code === "55000" ? "ended" : "unavailable" };
  return { ok: true };
}

/**
 * The six in a teacher's preview: nothing is kept, so the page sends back
 * every answer so far. `draw` picks the versions.
 */
export async function previewLessonFinal(
  lessonId: string,
  draw: number,
  answers: Record<string, unknown>[],
): Promise<{ result: AnswerReply["result"] | null; final: LessonFinal } | LessonError> {
  const user = await getCurrentUser();
  if (!user?.isTeacher) return { error: "unavailable" };
  if (!getLesson(lessonId) || !Number.isInteger(draw) || draw < 0 || !Array.isArray(answers) || answers.length > FINAL_COUNT || !answers.every(isAnswer)) {
    return { error: "unavailable" };
  }
  const saved: SavedAnswer[] = [];
  let result: AnswerReply["result"] | null = null;
  for (const [k, answer] of answers.entries()) {
    const question = pickQuestion(lessonId, "preview", draw, k + 1);
    const checked = question?.check(answer);
    if (!question || !checked) return { error: "unavailable" };
    saved.push({ number: k + 1, question: question.id, answer });
    result = { right: checked.right, missed: checked.missed, reveal: checked.reveal };
  }
  return { result, final: finalState(lessonId, "preview", draw, saved) };
}
