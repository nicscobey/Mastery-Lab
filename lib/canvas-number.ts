// Canvas "Numerical" questions → a STEMwise number key
// (docs/number-and-picture-questions-design.md, "Canvas import of number
// answers"). Shared by the Canvas course import (lib/canvas-course/question.ts)
// and the single-quiz import (lib/canvas-qti.ts): each turns the XML of an
// answer rule into a Cond, and this reads it, so both bring the same
// questions over the same way.
//
// What Canvas writes (classic quizzes and New Quizzes export the same QTI),
// one rule per right answer, each setting the score to 100:
//   exact answer ± margin   or( varequal V, and( vargte V−m, varlte V+m ) )
//   precision answer        or( varequal V (precision="N"), and( vargt V−½, varlte V+½ ) )
//   answer in a range       and( vargte L, varlte H )
// A margin given as a percent arrives already worked out into the bounds.
// Sig figs and units are never turned on: Canvas didn't ask for them.

import { decCompare, decMinus, decOf, decText, decTimes, readNumber, type NumberAnswer, type NumberSpec } from "@/lib/number-answer";

/** One node of an answer rule's <conditionvar>. */
export type Cond = { op: string; text: string; children: Cond[] };

/** At most this many accepted answers (the editor's limit). */
const MAX_ANSWERS = 10;

/** A number Canvas wrote ("6", "12.5", "6.02E+23", "-0.5") as the plain form, or null. */
function plain(text: string): string | null {
  const t = text.trim();
  if (!t || t.length > 60) return null;
  const r = readNumber(t);
  return r && r.unit === null ? r.plain : null;
}

/** One right answer from its rule, or null if it isn't a form STEMwise knows. */
function answerOf(cond: Cond): NumberAnswer | null {
  // The rule's own node is <conditionvar>; look inside it.
  const top = cond.op === "conditionvar" ? cond.children : [cond];
  if (top.length !== 1) return null;
  const node = top[0];
  const bounds = (and: Cond) => {
    const lo = and.children.find((c) => c.op === "vargte" || c.op === "vargt");
    const hi = and.children.find((c) => c.op === "varlte");
    if (and.children.length !== 2 || !lo || !hi) return null;
    const l = plain(lo.text);
    const h = plain(hi.text);
    if (l === null || h === null) return null;
    const ld = decOf(l)!;
    const hd = decOf(h)!;
    if (decCompare(ld, hd) > 0) return null;
    return { lo: ld, hi: hd, l, h, strict: lo.op === "vargt" };
  };

  if (node.op === "varequal") {
    const v = plain(node.text);
    return v === null ? null : { kind: "exact", written: v };
  }
  if (node.op === "and") {
    const b = bounds(node);
    if (!b) return null;
    return decCompare(b.lo, b.hi) === 0 ? { kind: "exact", written: b.l } : { kind: "range", low: b.l, high: b.h };
  }
  if (node.op === "or" && node.children.length === 2) {
    const eq = node.children.find((c) => c.op === "varequal");
    const and = node.children.find((c) => c.op === "and");
    if (!eq || !and) return null;
    const v = plain(eq.text);
    const b = bounds(and);
    if (v === null || !b) return null;
    const vd = decOf(v)!;
    if (decCompare(vd, b.lo) < 0 || decCompare(vd, b.hi) > 0) return null;
    const below = decMinus(vd, b.lo);
    const above = decMinus(b.hi, vd);
    if (decCompare(below, above) === 0) {
      // Exactly, or within ± the margin (a precision answer's margin is half its last place).
      if (below.m === BigInt(0)) return { kind: "exact", written: v };
      return { kind: "absolute", written: v, tolerance: decText(below) };
    }
    // A margin that isn't the same both ways (rare): the bounds themselves.
    if (b.strict) {
      // Half the window either side of the middle, as "rounds to" means.
      const half = decTimes(decMinus(b.hi, b.lo), { m: BigInt(5), e: -1 });
      return { kind: "absolute", written: v, tolerance: decText(half) };
    }
    return { kind: "range", low: b.l, high: b.h };
  }
  return null;
}

/**
 * The number key from a question's right-answer rules (those that set the
 * score to 100), or null when any of them can't be read: the question then
 * stays behind with "Its right answer couldn't be read".
 */
export function canvasNumberSpec(rules: Cond[]): NumberSpec | null {
  if (rules.length === 0 || rules.length > MAX_ANSWERS) return null;
  const answers: NumberAnswer[] = [];
  for (const rule of rules) {
    const a = answerOf(rule);
    if (!a) return null;
    answers.push(a);
  }
  return { answers, sig_figs: null, unit: null, unit_aliases: [] };
}
