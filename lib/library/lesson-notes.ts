// Notes in the library (docs/library-design.md §9): what each one is about.
// The slides aren't here, for the same reason as practice's questions
// (./practice.ts): they're in private.library_notes, with their answers.

export type LessonNotes = {
  id: string;
  /** The lesson it goes with. Its subject, part and topics are the lesson's. */
  with: string;
  name: string;
  summary: string;
  use: string;
  /** What students should be able to do after it. */
  goals: string[];
  minutes: number;
  slides: number;
};

export const LESSON_NOTES: LessonNotes[] = [
  {
    id: "notes-mole-ratios",
    with: "lesson-mole-ratios",
    name: "Notes: Introduction to Stoichiometry",
    summary: "Slides to teach mole ratios, the steps for a BCA table and seven problems, with a handout and an answer key.",
    use: "To teach it yourself in class. The lesson covers the same ideas for a student working alone, so it’s a good follow-up, or for anyone who was away.",
    goals: ["Say what the coefficients in an equation mean.", "Write a mole ratio from a balanced equation.", "Go from moles of one substance to moles of another, in either direction.", "Fill in a BCA table."],
    minutes: 45,
    slides: 17,
  },
  {
    id: "notes-balancing-equations",
    with: "lesson-balancing-equations",
    name: "Notes: Balancing equations",
    summary: "Slides to teach counting atoms and the four steps, on to polyatomic ions and burning, with a handout and an answer key.",
    use: "To teach it yourself in class. The lesson covers the same ideas for a student working alone, so it’s a good follow-up, or for anyone who was away.",
    goals: ["Explain why both sides need the same atoms.", "Count atoms in a formula with parentheses.", "Balance an equation in four steps.", "Balance equations with polyatomic ions, and for burning a fuel."],
    minutes: 50,
    slides: 14,
  },
];
