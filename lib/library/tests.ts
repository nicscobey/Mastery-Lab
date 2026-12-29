// Test drafts in the library (docs/library-design.md §8): what each one is
// about, and how many questions it takes from each skill. The questions aren't
// here, for the same reason as practice's (./practice.ts): they're in
// private.library_tests, with their answers. Nobody reads them in the library,
// so a teacher only sees the ones picked for a class.

export type TestSkill = {
  title: string;
  /** How many a class gets, and how many they're picked from. The database has the last word. */
  draw: number;
  of: number;
};
export type TestNote = {
  id: string;
  /** The lesson it goes with. Its subject, part and topics are the lesson's. */
  with: string;
  name: string;
  summary: string;
  use: string;
  minutes: number;
  skills: TestSkill[];
};

export const TESTS: TestNote[] = [
  {
    id: "test-mole-ratios",
    with: "lesson-mole-ratios",
    name: "Test: Introduction to Stoichiometry",
    summary: "Reading an equation, writing mole ratios, going from moles to moles, and BCA tables. It arrives as a draft for you to check.",
    use: "At the end of a unit, by itself or inside a longer test you’ve started.",
    minutes: 30,
    skills: [
      { title: "Read an equation", draw: 2, of: 8 },
      { title: "Write a mole ratio", draw: 2, of: 8 },
      { title: "Moles of one substance from moles of another", draw: 4, of: 12 },
      { title: "Fill in a BCA table", draw: 2, of: 8 },
    ],
  },
  {
    id: "test-balancing-equations",
    with: "lesson-balancing-equations",
    name: "Test: Balancing equations",
    summary: "Counting atoms, telling if an equation is balanced, and balancing easy and harder ones. It arrives as a draft for you to check.",
    use: "At the end of a unit, by itself or inside a longer test you’ve started.",
    minutes: 30,
    skills: [
      { title: "Count atoms", draw: 2, of: 8 },
      { title: "Tell if an equation is balanced", draw: 2, of: 8 },
      { title: "Change coefficients, never subscripts", draw: 1, of: 6 },
      { title: "Balance an equation", draw: 3, of: 12 },
      { title: "Balance harder equations", draw: 2, of: 8 },
    ],
  },
];

export const testSize = (skills: { draw: number }[]) => skills.reduce((n, s) => n + s.draw, 0);

/** The library's test and the skill in it that a question was picked for (questions.library_key: "<test>/<skill>/<question>"). */
export function pickedFor(key: string | null | undefined): { testId: string; skill: number } | null {
  const [testId, skill] = key?.split("/") ?? [];
  return testId && Number(skill) > 0 ? { testId, skill: Number(skill) } : null;
}

/** What a question was picked for, while that waits for the teacher (assessments.library_unread). */
export function waits(q: { libraryKey?: string | null }, waiting: string[]) {
  const from = pickedFor(q.libraryKey);
  return from && waiting.includes(from.testId) ? from : null;
}
