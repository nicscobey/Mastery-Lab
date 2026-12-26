// What every lesson brings to the shared code (docs/lessons-design.md).
// Pure data and functions: no database, no page. The end questions' files
// (lib/lessons/<lesson>/questions.ts) hold answers, so only server code may
// import them; the page gets each question's `view` and nothing more.

/** One thing a lesson teaches, as teachers and students see it named. */
export type LessonSkill = {
  id: string;
  /** "Working backward from the product" */
  name: string;
};

export type LessonInfo = {
  /** The parts, in order, as the bar at the top names them. */
  parts: string[];
  /** One line per part: what a student does there. For teachers. */
  partNotes: string[];
  /** What students should be able to do by the end. */
  goals: string[];
  /** The mistakes it works against. */
  mistakes: string[];
  /** Vocabulary it teaches or reviews. */
  words: string[];
  skills: LessonSkill[];
  /** What it expects students to know already. */
  before: string;
  /** Fastest and slowest, in minutes. A guess until real students have done it. */
  minutesRange: [number, number];
};

/** One answered end question, checked. */
export type Checked = {
  right: boolean;
  /** Skill ids to look at again; empty when right. */
  missed: string[];
  /** What the student put, in words, for the teacher. */
  gave: string;
  /** What the page needs to show the solution. */
  reveal: Record<string, unknown>;
};

/** What a student is asked to explain after the sixth question. */
export type WhyPrompt = {
  who: string;
  did: string;
  /** One good answer, to compare with. */
  model: string;
  /** A word or two that shows the idea is there (a pattern). Never marks it wrong. */
  key: string;
  nudge: string;
  start: string;
  /** What the page needs to draw a picture beside it. */
  picture?: Record<string, unknown>;
};

/** One version of one end question. */
export type FinalQuestion = {
  /** Kept with each answer forever, so a version is never renamed or removed. */
  id: string;
  skill: string;
  /** The question in one line. Formulas in {braces} are drawn as formulas. */
  title: string;
  /** The right answer in one line. */
  answer: string;
  /** Everything the page needs to ask it. No answer in it. */
  view: Record<string, unknown>;
  /** Null when what came in isn't an answer to this question at all. */
  check: (answer: Record<string, unknown>) => Checked | null;
  why?: WhyPrompt;
};

/** Six places, each with every version that can be asked there. */
export type LessonQuestions = readonly (readonly FinalQuestion[])[];

export const FINAL_COUNT = 6;
