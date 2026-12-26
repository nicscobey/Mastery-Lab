import { BALANCING_QUESTIONS } from "./balancing/questions";
import { MOLE_RATIO_QUESTIONS } from "./mole-ratios/questions";
import { FINAL_COUNT, type FinalQuestion, type LessonQuestions } from "./types";

// Picking and marking the six end questions. Holds every answer: import it
// from server code only.

const QUESTIONS: Record<string, LessonQuestions> = {
  "lesson-mole-ratios": MOLE_RATIO_QUESTIONS,
  "lesson-balancing-equations": BALANCING_QUESTIONS,
};

export const questionsFor = (lessonId: string): LessonQuestions | null => QUESTIONS[lessonId] ?? null;

/** The same text always gives the same number. */
export function textNumber(text: string): number {
  let h = 5381;
  for (const c of text) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0;
  return h;
}

/**
 * The question asked at one place of an attempt. `draw` is how many attempts
 * came before it, so every redo asks a version not seen until they run out,
 * and coming back to an attempt asks the same ones. `who` spreads the first
 * versions across a class.
 */
export function pickQuestion(lessonId: string, who: string, draw: number, number: number): FinalQuestion | null {
  const versions = questionsFor(lessonId)?.[number - 1];
  if (!versions) return null;
  return versions[(textNumber(`${who}:${lessonId}:${number}`) + draw) % versions.length];
}

export const findQuestion = (lessonId: string, number: number, id: string): FinalQuestion | null =>
  questionsFor(lessonId)?.[number - 1]?.find((q) => q.id === id) ?? null;

export type SavedAnswer = { number: number; question: string; answer: Record<string, unknown> };
export type AnswerResult = { number: number; id: string; skill: string; title: string; rightAnswer: string; right: boolean; missed: string[]; gave: string; /** Whose mistake it was about, if anyone's. */ who: string | null };

/** Marks saved answers. An answer to a question that no longer exists counts as wrong, and says so. */
export function markAnswers(lessonId: string, answers: readonly SavedAnswer[]): AnswerResult[] {
  return answers
    .filter((a) => a.number >= 1 && a.number <= FINAL_COUNT)
    .sort((a, b) => a.number - b.number)
    .map((a) => {
      const q = findQuestion(lessonId, a.number, a.question);
      const checked = q?.check(a.answer) ?? null;
      return {
        number: a.number,
        id: a.question,
        skill: q?.skill ?? "",
        title: q?.title ?? "A question that's no longer in this lesson",
        rightAnswer: q?.answer ?? "",
        right: checked?.right ?? false,
        missed: checked?.missed ?? (q ? [q.skill] : []),
        gave: checked?.gave ?? "",
        who: q?.why?.who ?? null,
      };
    });
}

export type LessonScore = { total: number; outOf: 100; areas: { id: string; name: string; points: number; outOf: number; lost: { why: string; points: number }[]; notes: string[] }[] };

/** Right answers out of six, as a score out of 100. Practice, hints, time and the explanation never count. */
export function scoreLesson(lessonId: string, answers: readonly SavedAnswer[]): LessonScore | null {
  const marked = markAnswers(lessonId, answers);
  if (marked.length !== FINAL_COUNT) return null;
  const right = marked.filter((m) => m.right).length;
  return {
    total: Math.round((right / FINAL_COUNT) * 1000) / 10,
    outOf: 100,
    areas: marked.map((m) => ({ id: `q${m.number}`, name: `Question ${m.number}`, points: m.right ? 1 : 0, outOf: 1, lost: m.right ? [] : [{ why: m.missed.join(", ") || "Not right", points: 1 }], notes: [] })),
  };
}
