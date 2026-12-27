// A library thing's shape and kinds, apart from the things themselves
// (./items.ts): the browser's code uses these without loading every lab.

export type LibraryKind = "lesson" | "lab";

export type LibraryItem = {
  /** The lab's or lesson's id (lib/labs/registry.ts). */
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
  /** Opens it as a student sees it, with nothing saved. */
  preview: string;
};

export const KINDS: Record<LibraryKind, { one: string; many: string; about: string }> = {
  lesson: { one: "Lesson", many: "Lessons", about: "Teaches a topic to a student working alone" },
  lab: { one: "Lab", many: "Labs", about: "Done on screen, in 3D" },
};
