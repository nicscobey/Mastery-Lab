// The kinds of question a teacher can write (docs/review/question-types.md):
// what the "Choose a question type" pop-up lists, in its groups. "truefalse"
// is a One answer question with two ready-made choices; the rest are stored
// as `questions.answer_type`.

export const ANSWER_TYPES = ["choice", "choices", "number", "blanks", "match", "order", "sort", "click", "written", "paper"] as const;
/** `questions.answer_type`. */
export type AnswerType = (typeof ANSWER_TYPES)[number];
export type QuestionKind = AnswerType | "truefalse";
/** What practice can ask: it checks itself, so not the kinds a teacher grades. */
export type PracticeAnswerType = Exclude<AnswerType, "written" | "paper">;

type KindInfo = { kind: QuestionKind; label: string; hint: string };

export const KIND_GROUPS: { title: string; graded?: boolean; kinds: KindInfo[] }[] = [
  {
    title: "Students choose",
    kinds: [
      { kind: "choice", label: "One answer", hint: "Pick one choice" },
      { kind: "truefalse", label: "True or false", hint: "Two choices, ready made" },
      { kind: "choices", label: "All that apply", hint: "Tick every right one" },
      { kind: "match", label: "Matching", hint: "Pair items with answers" },
      { kind: "order", label: "Put in order", hint: "First to last" },
      { kind: "sort", label: "Sort into groups", hint: "Two or more groups" },
      { kind: "click", label: "Click the picture", hint: "A map, diagram or table" },
    ],
  },
  {
    title: "Students type",
    kinds: [
      { kind: "number", label: "Number", hint: "With units if you like" },
      { kind: "blanks", label: "Fill in the blanks", hint: "Typed, a menu, or a word bank" },
    ],
  },
  {
    title: "You grade it",
    graded: true,
    kinds: [
      { kind: "written", label: "Typed answer", hint: "A few words up to an essay" },
      { kind: "paper", label: "Paper or file", hint: "Drawings, worked problems, a PDF" },
    ],
  },
];

export const KIND_LABEL = Object.fromEntries(KIND_GROUPS.flatMap((g) => g.kinds.map((k) => [k.kind, k.label]))) as Record<QuestionKind, string>;

const isIn = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);
export const toAnswerType = (v: unknown): AnswerType => (isIn(ANSWER_TYPES, v) ? v : "choice");
export const toPracticeType = (v: unknown): PracticeAnswerType => {
  const type = toAnswerType(v);
  return type === "written" || type === "paper" ? "choice" : type;
};
/** From a page address ("?type=number"); null when it isn't one. */
export const readKind = (v: unknown): QuestionKind | null => (v === "truefalse" || isIn(ANSWER_TYPES, v) ? v : null);

export const TRUE_FALSE = ["True", "False"];
export const isTrueFalse = (choices: string[]) => choices.length === 2 && choices.every((c, i) => c.trim() === TRUE_FALSE[i]);

// Where a question's page goes back to: the practice or assessment it was
// opened from, in the address as "practice.<id>" or "test.<id>".
export type QuestionBack = { kind: "practice" | "test"; id: string };
export function readBack(v: unknown): QuestionBack | null {
  const m = typeof v === "string" ? /^(practice|test)\.([0-9a-f]{8}-[0-9a-f-]{27})$/.exec(v) : null;
  return m ? { kind: m[1] as QuestionBack["kind"], id: m[2] } : null;
}
export const backParam = (b: QuestionBack | null) => (b ? `${b.kind}.${b.id}` : null);
