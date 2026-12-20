// The video's Results tab (docs/unit-videos-design.md, Teacher 5): tiles,
// each question's results, the "parts students rewatched" strip, and what
// needs attention. Pure: the page loads the rows (lib/video-data.ts), these
// turn them into what's on screen. Tested in lib/test/video-results.test.ts.

import { decOf, decText, showNumber } from "@/lib/number-answer";
import type { TeacherQuestion } from "@/lib/video-questions";
import { formatTime } from "@/lib/videos";

/** One try a student made (video_answers). `correctThen`: right when they answered. */
export type VideoAnswer = {
  assignmentId: string;
  questionId: string;
  studentId: string;
  try: number;
  choiceId: string | null;
  /** A written answer, or a number try's number (the plain form). */
  text: string | null;
  /** A number try's unit. */
  unit?: string | null;
  correctThen: boolean;
  at: string;
};

/** What the tiles need from each student row. */
export type ResultStudent = {
  studentId: string;
  assignmentId: string;
  status: "not_started" | "in_progress" | "watched";
  questionsDone: number;
  pointsEarned: number;
  pointsPossible: number;
  finishedAt: string | null;
  excused: boolean;
  effectiveDueAt: string | null;
};

export type ResultTiles = { finished: number; started: number; notStarted: number; averagePct: number | null; of: number };

/**
 * Finished (every question answered; with no questions: watched to the end),
 * Started, Not started, and the average score of those who finished.
 * Excused students aren't counted.
 */
export function resultTiles(students: ResultStudent[], questionCount: number): ResultTiles {
  const counted = students.filter((s) => !s.excused);
  const isFinished = (s: ResultStudent) => (questionCount > 0 ? s.finishedAt !== null : s.status === "watched");
  const finished = counted.filter(isFinished);
  const notStarted = counted.filter((s) => s.status === "not_started" && s.questionsDone === 0);
  const scored = finished.filter((s) => s.pointsPossible > 0).map((s) => (100 * s.pointsEarned) / s.pointsPossible);
  return {
    finished: finished.length,
    started: counted.length - finished.length - notStarted.length,
    notStarted: notStarted.length,
    averagePct: scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : null,
    of: counted.length,
  };
}

export type QuestionResult = {
  /** Students who made a first try. */
  tried: number;
  /** Of those, right on the first try (by the right answer as it is now); null when nobody tried. */
  rightFirstPct: number | null;
  /** The wrong answer picked most often (any try), with how many times. */
  commonWrong: { body: string; count: number } | null;
};

/** One multiple-choice question's results, from every student's tries. */
export function questionResult(q: Pick<TeacherQuestion, "id" | "choices" | "correctIndex">, answers: VideoAnswer[]): QuestionResult {
  const key = q.correctIndex === null ? null : (q.choices[q.correctIndex]?.id ?? null);
  const mine = answers.filter((a) => a.questionId === q.id && a.choiceId !== null);
  const firsts = mine.filter((a) => a.try === 1);
  const wrong = new Map<string, number>();
  for (const a of mine) if (a.choiceId !== key) wrong.set(a.choiceId!, (wrong.get(a.choiceId!) ?? 0) + 1);
  let top: { id: string; count: number } | null = null;
  for (const [id, count] of wrong) if (!top || count > top.count) top = { id, count };
  const body = top ? q.choices.find((c) => c.id === top.id)?.body : undefined;
  return {
    tried: firsts.length,
    rightFirstPct: firsts.length ? (100 * firsts.filter((a) => a.choiceId === key).length) / firsts.length : null,
    commonWrong: top && body !== undefined ? { body, count: top.count } : null,
  };
}

/**
 * One number question's results. Its key can't change once answered, so a
 * try is right as it was checked. Wrong answers group by value with their
 * unit: 0.25 and 0.250 are one answer, 0.25 M and 0.25 mL two.
 */
export function numberQuestionResult(q: Pick<TeacherQuestion, "id">, answers: VideoAnswer[]): QuestionResult {
  const mine = answers.filter((a) => a.questionId === q.id && a.text !== null);
  const firsts = mine.filter((a) => a.try === 1);
  const wrong = new Map<string, { body: string; count: number }>();
  for (const a of mine) {
    if (a.correctThen) continue;
    const d = decOf(a.text!);
    const unit = a.unit?.trim() || "";
    const key = `${d ? decText(d) : a.text}|${unit}`;
    const seen = wrong.get(key);
    if (seen) seen.count += 1;
    else wrong.set(key, { body: `${showNumber(a.text!)}${unit ? ` ${unit}` : ""}`, count: 1 });
  }
  let top: { body: string; count: number } | null = null;
  for (const w of wrong.values()) if (!top || w.count > top.count) top = w;
  return {
    tried: firsts.length,
    rightFirstPct: firsts.length ? (100 * firsts.filter((a) => a.correctThen).length) / firsts.length : null,
    commonWrong: top,
  };
}

/** A written answer to read, with who wrote it. */
export function reflectionAnswers(questionId: string, answers: VideoAnswer[], names: Map<string, string>) {
  return answers
    .filter((a) => a.questionId === questionId && a.text !== null)
    .map((a) => ({ studentId: a.studentId, name: names.get(a.studentId) ?? "A student", text: a.text!, at: a.at }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const PART_SECONDS = 5;

/**
 * "Parts students rewatched": one cell per 5-second part of what students
 * watch, with how many students watched it more than once. `level` is 0–4
 * (none to most) for the strip's shading; `label` says it in words.
 */
export function heatStrip(watchCounts: number[][], range: { start: number; end: number | null }) {
  const end = range.end ?? Math.max(0, ...watchCounts.map((c) => c.length * PART_SECONDS));
  const first = Math.floor(range.start / PART_SECONDS);
  const last = Math.max(first, Math.ceil(end / PART_SECONDS) - 1);
  const parts = [];
  for (let i = first; i <= last; i += 1) {
    const rewatched = watchCounts.filter((c) => (c[i] ?? 0) > 1).length;
    parts.push({ from: i * PART_SECONDS, to: Math.min((i + 1) * PART_SECONDS, end), rewatched });
  }
  const most = Math.max(0, ...parts.map((p) => p.rewatched));
  return {
    most,
    parts: parts.map((p) => ({
      ...p,
      level: most === 0 || p.rewatched === 0 ? 0 : Math.max(1, Math.ceil((4 * p.rewatched) / most)),
      label: `${formatTime(p.from)}–${formatTime(p.to)}: ${p.rewatched} ${p.rewatched === 1 ? "student" : "students"} rewatched`,
    })),
  };
}

/** Not started, due within this long (or less): "Needs attention". */
export const NEAR_DUE_MS = 2 * 24 * 3600_000;

/** Students who haven't started and whose due time is in the next two days (not past it: then it's Missing). */
export function notStartedNearDue<T extends ResultStudent>(students: T[], now: number): T[] {
  return students.filter((s) => {
    if (s.excused || s.status !== "not_started" || s.questionsDone > 0 || !s.effectiveDueAt) return false;
    const due = Date.parse(s.effectiveDueAt);
    return due > now && due - now <= NEAR_DUE_MS;
  });
}

/** "Not applied yet: this changes 3 students' scores." */
export function pendingText(students: number): string {
  if (students === 0) return "No score students have now would change; it applies to answers from now on.";
  return `This changes ${students} ${students === 1 ? "student's score" : "students' scores"}.`;
}

/** The Apply button: "Apply to 3 scores" (or just "Apply"). */
export const applyLabel = (students: number) => (students > 0 ? `Apply to ${students} ${students === 1 ? "score" : "scores"}` : "Apply");

/** A student's tries on one question, in order, for the per-student detail. */
export function studentTries(answers: VideoAnswer[], studentId: string, assignmentId: string, questionId: string) {
  return answers
    .filter((a) => a.studentId === studentId && a.assignmentId === assignmentId && a.questionId === questionId)
    .sort((a, b) => a.try - b.try);
}
