import type { LabInfo } from "@/lib/labs/registry";
import type { LessonInfo } from "./types";

// Every lesson students can be given (docs/lessons-design.md). A lesson is
// kept in the database as a lab, so due dates, late work, grades and copying
// a class work the same way for both; `lesson` on the entry is what makes it
// a lesson everywhere people see it. Its id always starts "lesson-".

export type LessonEntry = LabInfo & { lesson: LessonInfo };

export const LESSON_VERSION = "1.0.0";

const shared = { modes: ["guided" as const], status: "available" as const, trials: "", picture: { from: "from-brand-600", to: "to-brand-800", emoji: "" } };

export const LESSONS: LessonEntry[] = [
  {
    ...shared,
    id: "lesson-mole-ratios",
    subject: "chemistry",
    name: "Mole ratios",
    unit: "Stoichiometry",
    summary: "Use a balanced equation to work out how much a reaction makes, or how much it needs.",
    story: "It starts in a kitchen, with eggs and waffles. By the end you can look at a chemical equation and work out how much it makes, or how much it needs.",
    teacherSummary: "Teaches mole ratios from a kitchen recipe, then does problems with students before they try any alone. Includes the BCA table and a page of notes.",
    minutes: 35,
    standards: ["HS-PS1-7"],
    keywords: ["mole ratio", "stoichiometry", "coefficient", "subscript", "BCA table", "conversion factor", "excess", "moles"],
    steps: [],
    lesson: {
      parts: ["Kitchen", "Equation", "Watch one", "Together", "Table", "Notes", "Your turn", "Show it"],
      partNotes: [
        "A waffle recipe, and how many batches 12 eggs make",
        "Coefficients, subscripts, moles and what a mole ratio is",
        "One problem solved step by step, and a mistake to avoid",
        "Two problems with arrows showing where each number goes",
        "The same steps on one line, then in a BCA table",
        "A page of notes from memory, checked against a finished one",
        "Two problems alone, then a mistake to fix and explain",
        "Six questions with no hints, and one explanation in their own words",
      ],
      goals: [
        "Name the coefficient, subscripts, reactants and products in an equation.",
        "Write the mole ratio of any two chemicals in a balanced equation.",
        "Work out moles of one chemical from moles of another, in either direction.",
        "Fill in a BCA table.",
        "Explain why coefficients give the ratio and subscripts don't.",
      ],
      mistakes: ["Using the subscripts in place of the coefficients", "Dividing by the chemical they want, not the one they know"],
      words: ["reactant", "product", "coefficient", "subscript", "balanced equation", "mole", "mole ratio", "conversion factor", "stoichiometry", "excess", "BCA mole table"],
      skills: [
        { id: "kitchen", name: "Finding the number of batches" },
        { id: "parts", name: "Naming the parts of an equation" },
        { id: "ratio", name: "Writing a mole ratio" },
        { id: "steps", name: "The two steps" },
        { id: "back", name: "Working backward from the product" },
        { id: "table", name: "Filling in a BCA table" },
        { id: "half", name: "Amounts that don't divide evenly" },
        { id: "mistake", name: "Subscripts and coefficients" },
        { id: "flip", name: "Which number to divide by" },
      ],
      before: "What a mole is, and how to read a chemical formula. Both get a quick review.",
      minutesRange: [15, 55],
    },
  },
  {
    ...shared,
    id: "lesson-balancing-equations",
    subject: "chemistry",
    name: "Balancing equations",
    unit: "Chemical equations",
    summary: "Count the atoms on both sides of an equation, and make them match.",
    story: "Atoms never appear or disappear. In this lesson you'll count them, find what doesn't match, and fix it in four steps.",
    teacherSummary: "Teaches the four steps: count, choose, change, verify. Goes on to polyatomic ions, acids with bases, and burning fuels, with a page of notes.",
    minutes: 40,
    standards: ["HS-PS1-7"],
    keywords: ["balancing", "balance", "coefficient", "subscript", "conservation of matter", "conservation of mass", "polyatomic ion", "combustion"],
    steps: [],
    lesson: {
      parts: ["Matter", "Count", "Check", "Change", "Four steps", "Ions", "Burning", "Notes", "Your turn", "Show it"],
      partNotes: [
        "Why atoms must match, and what the two kinds of numbers mean",
        "Counting atoms, with parentheses and in two places",
        "Deciding whether an equation is balanced",
        "Changing coefficients, never subscripts, with pictures",
        "Count, choose, change, verify: watched, then done together",
        "Counting polyatomic ions as one piece, and acids with bases",
        "Fuels, fractions and clearing them",
        "A page of notes from memory, checked against a finished one",
        "Two equations with only a count table or paper to help",
        "Six questions with no hints, and one explanation in their own words",
      ],
      goals: [
        "Explain why both sides of an equation must have the same atoms.",
        "Count atoms using coefficients, subscripts and parentheses.",
        "Decide whether an equation is balanced.",
        "Balance an equation with the smallest whole numbers, including polyatomic ions and burning.",
        "Explain why a subscript can't be changed.",
      ],
      mistakes: ["Changing a subscript to make the atoms match", "Missing an element that's in two substances", "Stopping before the smallest whole numbers"],
      words: ["law of conservation of matter", "reactant", "product", "balanced", "coefficient", "subscript", "polyatomic ion", "acid", "base", "combustion", "hydrocarbon"],
      skills: [
        { id: "coef", name: "Coefficients and subscripts" },
        { id: "paren", name: "Counting atoms" },
        { id: "two", name: "An element in two places" },
        { id: "check", name: "Checking for balance" },
        { id: "start", name: "Where to start" },
        { id: "bal", name: "Balancing step by step" },
        { id: "lcm", name: "When the counts don't divide evenly" },
        { id: "unit", name: "Polyatomic ions as one piece" },
        { id: "water", name: "Acids and bases" },
        { id: "odd", name: "Using a fraction" },
        { id: "fuel", name: "Fuels with oxygen in them" },
        { id: "sub", name: "Never change a subscript" },
      ],
      before: "How to read a chemical formula, and the common polyatomic ions.",
      minutesRange: [20, 60],
    },
  },
];

export const getLesson = (id: string | null | undefined): LessonEntry | null => LESSONS.find((l) => l.id === id) ?? null;
/** Whether something kept as a lab is a lesson. The database's functions use the same rule: the id starts "lesson-". */
export const isLesson = (labId: string | null | undefined): boolean => typeof labId === "string" && labId.startsWith("lesson-");
/** "Lesson" or "Lab", for what's kept as a lab. */
export const labWord = (labId: string | null | undefined): "Lesson" | "Lab" => (isLesson(labId) ? "Lesson" : "Lab");
export const skillName = (lesson: LessonEntry, skill: string) => lesson.lesson.skills.find((s) => s.id === skill)?.name ?? skill;
