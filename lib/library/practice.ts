// Practice in the library (docs/library-design.md §6): what each one is about
// and the skills in it. The questions aren't here: they're in the database
// (private.library_practice), because this repository is public and they come
// with their answers. The counts are for the page; the database has the last word.

export type PracticeSkill = { title: string; about: string; questions: number };
export type PracticeNote = {
  id: string;
  /** The lesson it goes with. Its subject, part and topics are the lesson's. */
  with: string;
  name: string;
  summary: string;
  use: string;
  skills: PracticeSkill[];
};

export const PRACTICE: PracticeNote[] = [
  {
    id: "practice-mole-ratios",
    with: "lesson-mole-ratios",
    name: "Practice: Introduction to Stoichiometry",
    summary: "Questions on reading an equation, writing mole ratios, going from moles to moles, and BCA tables.",
    use: "After the lesson, or to review before stoichiometry.",
    skills: [
      { title: "Read an equation", about: "Name the coefficients, subscripts, reactants and products.", questions: 22 },
      { title: "Write a mole ratio", about: "Use the coefficients to write a ratio or a conversion factor.", questions: 12 },
      { title: "Moles of one substance from moles of another", about: "Use a mole ratio to go from moles to moles.", questions: 14 },
      { title: "Fill in a BCA table", about: "Work out the Before, Change and After rows.", questions: 10 },
    ],
  },
  {
    id: "practice-balancing-equations",
    with: "lesson-balancing-equations",
    name: "Practice: Balancing equations",
    summary: "Questions on counting atoms, telling if an equation is balanced, and balancing easy and harder ones.",
    use: "After the lesson, or a little at a time while you teach reactions.",
    skills: [
      { title: "Count atoms", about: "Count the atoms in a formula, with coefficients and parentheses.", questions: 19 },
      { title: "Tell if an equation is balanced", about: "Compare both sides, and say why they have to match.", questions: 33 },
      { title: "Change coefficients, never subscripts", about: "Say why a changed subscript makes a different substance.", questions: 10 },
      { title: "Balance an equation", about: "Find the coefficients that make both sides match.", questions: 27 },
      { title: "Balance harder equations", about: "Balance equations with polyatomic ions, fuels and more than two products.", questions: 26 },
    ],
  },
];

/** "4 skills, 58 questions" */
export const practiceSize = (skills: PracticeSkill[]) => `${skills.length} skills, ${skills.reduce((n, s) => n + s.questions, 0)} questions`;
