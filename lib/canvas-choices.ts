// Canvas "Multiple answers" (multiple_answers_question) → STEMwise All that
// apply (K2). Shared by the course import (lib/canvas-course/question.ts) and
// the one-quiz import (lib/canvas-qti.ts), which read the XML differently but
// hand the scoring rules over in the same shape.
//
// Canvas writes the right set as the one rule that gives full marks: every
// right choice as a <varequal>, every wrong one as <not><varequal>, usually
// inside an <and>. Anything else can't be read safely, so the question stays
// behind ("Its right answers couldn't be read").

import type { Cond } from "@/lib/canvas-number";

/**
 * The right choices' idents, from the conditions of the rules that set the
 * score to 100. Null when there isn't exactly one such rule, or it has a form
 * that isn't a plain list of right and not-right choices, or nothing is right.
 */
export function canvasRightSet(rules: Cond[]): string[] | null {
  if (rules.length !== 1) return null;
  let parts = rules[0].children;
  // <conditionvar><and>…</and></conditionvar>, or the list straight in it.
  if (parts.length === 1 && parts[0].op === "and") parts = parts[0].children;
  const right: string[] = [];
  for (const p of parts) {
    if (p.op === "varequal") right.push(p.text.trim());
    else if (p.op === "not" && p.children.length === 1 && p.children[0].op === "varequal") continue;
    else return null;
  }
  const unique = [...new Set(right.filter(Boolean))];
  return unique.length === right.length && unique.length > 0 ? unique : null;
}

/**
 * The right set as 1-based positions among `idents` (the choices in order),
 * or null if a right ident isn't one of them.
 */
export function rightPositions(idents: string[], right: string[]): number[] | null {
  const at = right.map((r) => idents.indexOf(r));
  if (at.some((i) => i < 0)) return null;
  return at.map((i) => i + 1).sort((a, b) => a - b);
}
