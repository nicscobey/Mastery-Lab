// "Grade answers" (docs/review/question-types.md, part 5): the typed and
// paper answers of one assessment in one period, graded one question at a
// time or one student at a time. Pure; the data comes from
// lib/test-grading-data.ts, and each score is saved by gradeTestAnswer.

import type { AnswerPage } from "@/lib/answer-files";
import type { GradedType, PaperAsk, WrittenAsk, Given } from "@/lib/graded-answers";
import type { ShownPassage } from "@/lib/passages";
import type { PictureMap } from "@/lib/question-pictures";
import type { RowPoints, Rubric } from "@/lib/rubric";

export type GradingQuestion = {
  id: string;
  /** Its number in the assessment; null when a random draw gives it (there's no one number). */
  number: number | null;
  type: GradedType;
  ask: WrittenAsk | PaperAsk;
  looking: string | null;
  /** Scored row by row with this; null: one number. */
  rubric: Rubric | null;
  prompt: string;
  promptHtml: string | null;
  pictures: PictureMap;
  passage: ShownPassage | null;
};

/** One submitted attempt. */
export type GradingPaper = {
  attemptId: string;
  studentId: string;
  name: string;
  /** With more than one attempt by this student: "attempt 2". */
  attempt: string | null;
  /** Grading every period together: this student's. */
  period?: string;
  /** The teacher set a score for the whole paper: nothing waits. */
  settled: boolean;
  /** Who did. */
  settledBy: string | null;
  answers: GradingAnswer[];
  /** Files, and photos of the paper answers. */
  pages: AnswerPage[];
};

export type GradingAnswer = {
  questionId: string;
  /** The question's number on this student's paper. */
  position: number;
  max: number;
  given: Given | null;
  points: number | null;
  /** Who gave them. */
  by: string | null;
  comment: string;
  /** With a rubric: its rows' points and comments. */
  rows: RowPoints;
  rowComments: string[];
  /** The teacher's own points, when they aren't the rubric's. */
  own: number | null;
};

export type Grade = { points: number | null; comment: string; rows: RowPoints; rowComments: string[]; own: number | null };
export type Grades = Record<string, Grade>;

/** The same score, whatever shape its empty rows are kept in. */
export function sameGrade(a: Grade, b: Grade): boolean {
  const plain = (g: Grade) => [g.points, g.own, g.comment.trim(), g.rows.some((p) => p !== null) ? g.rows : [], g.rowComments.some((c) => c.trim()) ? g.rowComments.map((c) => c.trim()) : []];
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}
export const gradeKey = (attemptId: string, questionId: string) => `${attemptId}.${questionId}`;

/** Nothing typed, or no file: worth 0 without waiting for the teacher (they can still give points). */
export const isEmpty = (q: Pick<GradingQuestion, "type" | "ask">, given: Given | null) => given === null && !("how" in q.ask && q.ask.how === "paper");

export const isWaiting = (q: Pick<GradingQuestion, "type" | "ask">, paper: Pick<GradingPaper, "settled">, given: Given | null, points: number | null) =>
  points === null && !paper.settled && !isEmpty(q, given);

export type GradingCard = { paper: GradingPaper; question: GradingQuestion; answer: GradingAnswer; waiting: boolean };

/** Every answer, with whether it still waits, by the points given so far. */
export function gradingCards(questions: GradingQuestion[], papers: GradingPaper[], grades: Grades): GradingCard[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return papers.flatMap((paper) =>
    paper.answers.flatMap((answer) => {
      const question = byId.get(answer.questionId);
      if (!question) return [];
      const points = grades[gradeKey(paper.attemptId, question.id)]?.points ?? null;
      return [{ paper, question, answer, waiting: isWaiting(question, paper, answer.given, points) }];
    }),
  );
}

/** "2 to grade" or "All graded". */
export const leftText = (n: number) => (n > 0 ? `${n} to grade` : "All graded");
export const leftOverall = (n: number) => (n > 0 ? `${n} ${n === 1 ? "answer" : "answers"} left to grade` : "All graded");

/** "Question 3", or the start of its words when a random draw gives it. */
export const questionName = (q: GradingQuestion, words: string) => (q.number !== null ? `Question ${q.number}` : words.length > 40 ? `${words.slice(0, 38).trimEnd()}…` : words || "Question");
