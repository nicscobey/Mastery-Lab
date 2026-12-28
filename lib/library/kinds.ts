// A library thing's shape and kinds, apart from the things themselves
// (./items.ts): the browser's code uses these without loading every lab.

import type { PracticeSkill } from "./practice";

export type LibraryKind = "lesson" | "lab" | "notes" | "practice" | "check" | "test";

export type LibraryItem = {
  /** The lab's or lesson's id (lib/labs/registry.ts), or the notes' (./lesson-notes.ts), practice's (./practice.ts), check's (./checks.ts) or test's (./tests.ts). */
  id: string;
  kind: LibraryKind;
  name: string;
  /** lib/school-year.ts SUBJECTS. */
  subject: string;
  group: string;
  topics: string[];
  unitWords: string[];
  summary: string;
  minutes: number;
  standards: string[];
  goals: string[];
  mistakes: string[];
  /** Words it teaches (lessons). */
  teaches: string[];
  words: string[];
  use: string;
  skip: string | null;
  /** Can be added to a class. Otherwise it's only a preview so far. */
  ready: boolean;
  /** Opens it as a student sees it, with nothing saved. Null for notes, practice, checks and tests: their pages show what's in them. */
  preview: string | null;
  /** A lesson's practice, and the lesson of notes, a practice, check or test. */
  goesWith: string | null;
  /** A lesson's notes. */
  notes: string | null;
  /** A lesson's check. */
  check: string | null;
  /** A lesson's test. */
  test: string | null;
  /** Practice only. */
  skills: PracticeSkill[];
  /** Checks and tests: how many. */
  questions: number | null;
  /** Notes: how many. */
  slides: number | null;
};

/** Goes with a lesson: a search or a list shows the lesson, unless one of these is asked for. */
export const isExtra = (kind: LibraryKind) => kind === "notes" || kind === "practice" || kind === "check" || kind === "test";

export const KINDS: Record<LibraryKind, { one: string; many: string; about: string }> = {
  lesson: { one: "Lesson", many: "Lessons", about: "Teaches a topic to a student working alone" },
  lab: { one: "Lab", many: "Labs", about: "Done on screen, in 3D" },
  notes: { one: "Notes", many: "Notes", about: "Slides to teach from, with a handout and an answer key" },
  practice: { one: "Practice", many: "Practice", about: "Questions on each skill, checked right away" },
  check: { one: "Check", many: "Checks", about: "A short quiz, to see who’s ready to move on" },
  test: { one: "Test draft", many: "Tests", about: "A draft with questions picked for your class, for you to check" },
};
