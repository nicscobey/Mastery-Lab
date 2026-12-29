// Short checks in the library (docs/library-design.md §7): what each one is
// about. The questions aren't here, for the same reason as practice's
// (./practice.ts): they're in private.library_checks, with their answers.

export type CheckNote = {
  id: string;
  /** The lesson it goes with. Its subject, part and topics are the lesson's. */
  with: string;
  name: string;
  summary: string;
  use: string;
  /** What each question asks for. */
  goals: string[];
  minutes: number;
  questions: number;
};

export const CHECKS: CheckNote[] = [
  {
    id: "check-mole-ratios",
    with: "lesson-mole-ratios",
    name: "Check: Introduction to Stoichiometry",
    summary: "Five questions on writing a mole ratio, going from moles to moles, and a BCA table, to see who’s ready to move on.",
    use: "After the lesson and its practice, or before stoichiometry to see who needs the lesson.",
    goals: ["Write a mole ratio from an equation.", "Go from moles of one substance to moles of another.", "Fill in the Change row of a BCA table.", "Find the mistake in someone’s work."],
    minutes: 15,
    questions: 5,
  },
  {
    id: "check-balancing-equations",
    with: "lesson-balancing-equations",
    name: "Check: Balancing equations",
    summary: "Five questions on counting atoms, telling if an equation is balanced, and balancing two, to see who’s ready to move on.",
    use: "After the lesson and its practice, or before mole ratios to see who needs the lesson.",
    goals: ["Count atoms in a formula with parentheses.", "Tell if an equation is balanced.", "Change coefficients, never subscripts.", "Balance an easier equation and a harder one."],
    minutes: 15,
    questions: 5,
  },
];
