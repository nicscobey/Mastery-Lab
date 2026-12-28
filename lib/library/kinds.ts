// A library thing's shape and kinds, apart from the things themselves
// (./items.ts): the browser's code uses these without loading every lab.

import type { PracticeSkill } from "./practice";

export type LibraryKind = "lesson" | "lab" | "practice";

export type LibraryItem = {
  /** The lab's or lesson's id (lib/labs/registry.ts), or the practice's (./practice.ts). */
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
  /** Opens it as a student sees it, with nothing saved. Null for practice: its questions are on its page. */
  preview: string | null;
  /** A lesson's practice, and a practice's lesson. */
  goesWith: string | null;
  /** Practice only. */
  skills: PracticeSkill[];
};

export const KINDS: Record<LibraryKind, { one: string; many: string; about: string }> = {
  lesson: { one: "Lesson", many: "Lessons", about: "Teaches a topic to a student working alone" },
  lab: { one: "Lab", many: "Labs", about: "Done on screen, in 3D" },
  practice: { one: "Practice", many: "Practice", about: "Questions on each skill, checked right away" },
};
