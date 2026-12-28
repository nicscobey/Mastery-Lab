// A library practice as the database holds it (private.library_practice), read
// for its page: each question's words, what's right, and the note after it.
// Pure: unit-tested in lib/test/library.test.ts.

import type { BankQuestion } from "@/lib/question-bank";

export type PracticeQuestion = {
  prompt: string;
  html: string | null;
  /** One answer, or true or false. */
  choices: { text: string; right: boolean }[];
  /** Fill in the blanks: what goes in each. */
  blanks: string[];
  /** A number to type. */
  number: string | null;
  note: string | null;
};
export type PracticeContent = { title: string; questions: PracticeQuestion[] }[];

type Raw = { prompt: string; prompt_html?: string; choices?: string[]; correct?: number; blanks?: { answers: string[] }[]; number?: { answers: { written: string }[] }; note?: string };

export function readPracticeContent(data: unknown): PracticeContent | null {
  const skills = (data as { skills?: { title: string; questions: Raw[] }[] } | null)?.skills;
  if (!Array.isArray(skills)) return null;
  return skills.map((s) => ({
    title: s.title,
    questions: s.questions.map(readQuestion),
  }));
}

/** A check's questions (private.library_checks). */
export function readCheckContent(data: unknown): PracticeQuestion[] | null {
  const questions = (data as { questions?: Raw[] } | null)?.questions;
  return Array.isArray(questions) ? questions.map(readQuestion) : null;
}

const readQuestion = (q: Raw): PracticeQuestion => ({
  prompt: q.prompt,
  html: q.prompt_html ?? null,
  choices: (q.choices ?? []).map((text, i) => ({ text, right: i + 1 === q.correct })),
  blanks: (q.blanks ?? []).map((b) => b.answers[0]),
  number: q.number?.answers[0].written ?? null,
  note: q.note ?? null,
});

/** A question in a class (lib/question-bank.ts), as the library shows one. */
export const answerShown = (q: Pick<BankQuestion, "prompt" | "promptHtml" | "choices" | "correctChoiceId" | "correctChoiceIds" | "blanks" | "number" | "explanation">): PracticeQuestion => {
  const first = q.number?.answers[0];
  return {
    prompt: q.prompt,
    html: q.promptHtml,
    choices: q.choices.map((c) => ({ text: c.body, right: c.id === q.correctChoiceId || q.correctChoiceIds.includes(c.id) })),
    blanks: q.blanks.map((b) => b.answers[b.kind === "dropdown" ? (b.correct_option ?? 1) - 1 : 0]),
    number: first ? (first.kind === "range" ? `${first.low} to ${first.high}` : first.written) : null,
    note: q.explanation,
  };
};

/** Fill in the blanks as a teacher reads it: each blank's answer in its place, underlined. */
export const answersInPlace = (html: string, answers: string[]) => html.replace(/<span data-blank="(\d+)"><\/span>/g, (_, n: string) => `<u>${answers[Number(n) - 1] ?? ""}</u>`);
