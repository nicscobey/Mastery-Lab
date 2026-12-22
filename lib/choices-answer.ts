// All that apply (K2): the words a student sees, and the part points a test
// gives. The database decides right and wrong and the points; these only say
// it (docs/canvas-import-phase-2-design.md step 1).
import { choiceLetter } from "@/lib/choice-letters";

/**
 * No element has this id: a control with form={NO_FORM} belongs to no form, so
 * the reset React does after a form action leaves it alone (a controlled tick
 * box would otherwise go back to how it was first drawn while its state stays).
 */
export const NO_FORM = "stemwise-no-form";

/** Added under the question by STEMwise, on screen and on paper. */
export const SELECT_ALL = "Select all that apply.";

/** "A", "A and C", "A, C and E". */
export function listLetters(letters: string[]): string {
  if (letters.length <= 1) return letters.join("");
  return `${letters.slice(0, -1).join(", ")} and ${letters[letters.length - 1]}`;
}

/** The letters of the right choices, in the order the student saw them. */
export function rightLetters(choices: { id: string }[], rightIds: string[]): string[] {
  const right = new Set(rightIds);
  return choices.flatMap((c, i) => (right.has(c.id) ? [choiceLetter(i)] : []));
}

/** How many right and wrong boxes were ticked. */
export function tickCounts(ticked: string[], rightIds: string[]) {
  const right = new Set(rightIds);
  const rightTicked = ticked.filter((id) => right.has(id)).length;
  return { rightTicked, wrongTicked: ticked.length - rightTicked, rightTotal: right.size };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** "Not quite. You found 2 of the 3 right answers, and ticked 1 that isn't right." */
export function notQuiteLine({ rightTicked, wrongTicked, rightTotal }: { rightTicked: number; wrongTicked: number; rightTotal: number }): string {
  const found = `You found ${rightTicked} of the ${rightTotal} right ${plural(rightTotal, "answer", "answers")}`;
  const extra = wrongTicked > 0 ? `, and ticked ${wrongTicked} that ${plural(wrongTicked, "isn't", "aren't")} right` : "";
  return `Not quite. ${found}${extra}.`;
}

/** "The answers: A and C" (or "The answer: B" when only one is right). */
export function answersLine(letters: string[]): string {
  return `${letters.length === 1 ? "The answer" : "The answers"}: ${listLetters(letters)}`;
}

/**
 * A test's part points: (right ticked - wrong ticked) / right answers, never
 * below 0, times the points, to 2 places; ticking every box (when that isn't
 * exactly right) earns nothing. The database's
 * private.grade_assessment_attempt is the one that counts; this is for words.
 */
export function partPoints(
  points: number,
  c: { rightTicked: number; wrongTicked: number; rightTotal: number },
  choiceCount = Infinity,
): number {
  if (c.rightTotal <= 0) return 0;
  if (c.rightTicked === c.rightTotal && c.wrongTicked === 0) return points;
  if (c.rightTicked + c.wrongTicked >= choiceCount) return 0;
  const part = Math.max(0, (c.rightTicked - c.wrongTicked) / c.rightTotal);
  return Math.round(points * part * 100) / 100;
}
