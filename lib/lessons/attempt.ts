import type { AttemptLab } from "@/lib/labs/core/attempt-server";
import { LESSON_VERSION } from "./catalog";
import { findQuestion, pickQuestion, scoreLesson, type LessonScore, type SavedAnswer } from "./final";
import { FINAL_COUNT, type WhyPrompt } from "./types";

// A lesson's saved attempt (docs/lessons-design.md): what the database
// returns, checked before anything uses it, and what the page may know about
// the six end questions. Server code only: final.ts holds the answers.

export const LESSON_SCORING_VERSION = "1.0.0";

/** Where the student was, as the player saved it (lib/lessons/play/shell.js). */
export type LessonPlace = { v: 1; part: string; reached: string; hard: string[]; at: Record<string, unknown> };

export type LessonEvent = { seq: number; at: string; type: string; detail: Record<string, unknown> };

export type SavedLesson = {
  attemptId: string;
  studentId: string;
  labId: string;
  status: "in_progress" | "handed_in" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  revision: number;
  lastEventSeq: number;
  place: LessonPlace | null;
  events: LessonEvent[];
  /** How many attempts came before this one: it picks the versions asked. */
  draw: number;
  /** The end questions answered, in order. */
  answers: SavedAnswer[];
  /** What they wrote after the sixth, and whether they looked at an example first. */
  why: { text: string; help: boolean } | null;
  score: { total: number; areas: unknown[] } | null;
};

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);

export function parsePlace(x: unknown): LessonPlace | null {
  if (!isObject(x) || x.v !== 1 || typeof x.part !== "string") return null;
  return { v: 1, part: x.part, reached: typeof x.reached === "string" ? x.reached : x.part, hard: strings(x.hard), at: isObject(x.at) ? x.at : {} };
}

const WHY = FINAL_COUNT + 1;

export function parseSavedLesson(data: unknown): SavedLesson {
  if (!isObject(data) || typeof data.attempt_id !== "string" || typeof data.lab_id !== "string" || !isObject(data.lesson)) {
    throw new Error("Not a lesson attempt.");
  }
  if (data.status !== "in_progress" && data.status !== "handed_in" && data.status !== "abandoned") throw new Error("Not a lesson attempt.");
  const answers = (Array.isArray(data.lesson.answers) ? data.lesson.answers : [])
    .filter(isObject)
    .filter((a) => typeof a.question === "string" && isObject(a.answer))
    .map((a) => ({ number: Number(a.number), question: a.question as string, answer: a.answer as Json }));
  const why = answers.find((a) => a.number === WHY)?.answer;
  const score = isObject(data.score) ? data.score : null;
  return {
    attemptId: data.attempt_id,
    studentId: typeof data.student_id === "string" ? data.student_id : "",
    labId: data.lab_id,
    status: data.status,
    startedAt: String(data.started_at ?? ""),
    endedAt: typeof data.ended_at === "string" ? data.ended_at : null,
    revision: Number(data.revision) || 0,
    lastEventSeq: Number(data.last_event_seq) || 0,
    place: parsePlace(data.resume_state),
    events: (Array.isArray(data.events) ? data.events : [])
      .filter(isObject)
      .map((e) => ({ seq: Number(e.seq), at: String(e.at ?? e.received_at ?? ""), type: String(e.type), detail: isObject(e.detail) ? e.detail : {} })),
    draw: Number(data.lesson.draw) || 0,
    answers: answers.filter((a) => a.number >= 1 && a.number <= FINAL_COUNT),
    why: why && typeof why.text === "string" ? { text: why.text, help: why.help === true } : null,
    score: score && Array.isArray(score.areas) ? { total: Number(score.total), areas: score.areas } : null,
  };
}

/** A lesson, as the attempt actions every lab shares see it. */
export function lessonLab(lessonId: string): AttemptLab<SavedLesson, LessonScore> {
  return {
    labId: lessonId,
    labVersion: LESSON_VERSION,
    scoringVersion: LESSON_SCORING_VERSION,
    parse: (data) => {
      const attempt = parseSavedLesson(data);
      if (attempt.labId !== lessonId) throw new Error("Another lesson's attempt.");
      return attempt;
    },
    scoreFor: (attempt) => {
      if (attempt.status !== "handed_in") return { score: null, toStore: null };
      if (attempt.score) return { score: storedLessonScore(attempt.score), toStore: null };
      const score = scoreLesson(lessonId, attempt.answers);
      return { score, toStore: score && JSON.stringify(score) };
    },
    stored: storedLessonScore,
  };
}

const storedLessonScore = (s: { total: number; areas: unknown[] }): LessonScore | null =>
  Number.isFinite(s.total) ? { total: s.total, outOf: 100, areas: s.areas as LessonScore["areas"] } : null;

/** What the page knows about the six: which are done and right, the next one to ask, and what to explain once they're all answered. */
export type LessonFinal = {
  answered: { number: number; right: boolean }[];
  next: { number: number; view: Record<string, unknown> } | null;
  why: WhyPrompt | null;
};

/** `who` and `draw` pick the versions; `answered` are the ones already saved. */
export function finalState(lessonId: string, who: string, draw: number, answered: readonly SavedAnswer[]): LessonFinal {
  const done = answered.map((a) => ({ number: a.number, right: findQuestion(lessonId, a.number, a.question)?.check(a.answer)?.right ?? false }));
  const number = answered.length + 1;
  const next = number <= FINAL_COUNT ? pickQuestion(lessonId, who, draw, number) : null;
  const last = answered.find((a) => a.number === FINAL_COUNT);
  return {
    answered: done,
    next: next && { number, view: next.view },
    why: (last && findQuestion(lessonId, FINAL_COUNT, last.question)?.why) || null,
  };
}
