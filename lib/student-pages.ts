import { MASTERY_RULE } from "@/lib/mastery-rule";

// The student pages' rules (docs/redesign-phase-6-plan.md): how close a skill
// is to proficient, the trend, and the order of assignments, units and
// skills. Pure, so it's unit tested (lib/test/student-pages.test.ts) and safe
// to import anywhere.

/** Right (true) or wrong (false), newest first: the evidence the rule checks (my_recent_answers). */
export type Marks = boolean[];

const rightIn = (marks: Marks, n: number) => marks.slice(0, n).filter(Boolean).length;

/** The proficiency rule (private.replay_mastery) on the newest-first evidence. */
export function meetsRule(marks: Marks, distinct: number) {
  return (
    distinct >= MASTERY_RULE.distinct &&
    rightIn(marks, MASTERY_RULE.window) >= MASTERY_RULE.windowRequired &&
    rightIn(marks, MASTERY_RULE.recent) >= MASTERY_RULE.recentRequired
  );
}

/**
 * The fewest right answers in a row, each to a question not answered before,
 * that would make the skill proficient (0 when it already is). Exact for new
 * questions; when a question repeats, its old answer leaves the list, so the
 * real number can differ by one or two.
 */
export function moreRightNeeded(marks: Marks, distinct: number) {
  let list = marks.slice(0, MASTERY_RULE.window);
  let count = distinct;
  let added = 0;
  while (!meetsRule(list, count)) {
    list = [true, ...list].slice(0, MASTERY_RULE.window);
    count += 1;
    added += 1;
  }
  return added;
}

/** "almost there" at 1 or 2, otherwise "N more right to go". */
export function howCloseText(needed: number) {
  if (needed <= 0) return "proficient";
  if (needed <= 2) return "almost there";
  return `${needed} more right to go`;
}

/** The goal beside a practice question: "3 more right puts you at Proficient". */
export function goalText(needed: number) {
  return needed <= 0 ? "You’re at Proficient" : `${needed} more right puts you at Proficient`;
}

/**
 * "1 of 2 right": right answers out of the ones the rule counts (the newest
 * 10 at most), so it reads "N of 10 right" once there are 10.
 */
export function rightOfText(marks: Marks) {
  const counted = marks.slice(0, MASTERY_RULE.window);
  if (counted.length === 0) return "No answers yet";
  return `${counted.filter(Boolean).length} of ${counted.length} right`;
}

/** Right answers in the newest 5, when they beat the 5 before (never a downward label). */
export function improving(marks: Marks): number | null {
  if (marks.length < 10) return null;
  const last5 = rightIn(marks, 5);
  const before = marks.slice(5, 10).filter(Boolean).length;
  return last5 > before ? last5 : null;
}

/** One assignment's evidence for one skill. */
export type Evidence = { assignmentId: string; distinct: number; marks: Marks };

/** The assignment where the skill is closest to proficient (fewest more right needed; then the most answers). */
export function closest<T extends Evidence>(list: T[]): (T & { needed: number }) | null {
  let best: (T & { needed: number }) | null = null;
  for (const e of list) {
    const needed = moreRightNeeded(e.marks, e.distinct);
    if (!best || needed < best.needed || (needed === best.needed && e.marks.length > best.marks.length)) {
      best = { ...e, needed };
    }
  }
  return best;
}

export type SkillState = "proficient" | "developing" | "not_started";

export const SKILL_STATE_WORDS: Record<SkillState, string> = {
  proficient: "Proficient",
  developing: "Developing",
  not_started: "Not started",
};

// Assignments ------------------------------------------------------------------

export type AssignmentLike = {
  mode: "formative" | "graded";
  dueAt: string | null;
  finalized: boolean;
  /** Graded: 100% by the due time. That's the grade, whatever the score is now. */
  fullCredit?: boolean;
  skillsProficient: number;
  skillsTotal: number;
  title: string;
};

/** Graded practice that reached 100% by its due time (the best score counts, so later answers can't lower it). */
export const hasFullCredit = (mode: string, bestPctBeforeDue: number | string | null) => mode === "graded" && Number(bestPctBeforeDue ?? 0) >= 100;

/**
 * Done = proficient in every skill (practice that isn't graded) or a final
 * grade (graded); past due = graded and past their own deadline, no grade yet.
 * Full credit by the deadline is done from then on: there's nothing to redo.
 */
export function assignmentState(a: AssignmentLike, now: Date): "open" | "done" | "past_due" {
  if (a.mode === "graded") {
    if (a.finalized) return "done";
    if (a.dueAt && new Date(a.dueAt).getTime() < now.getTime()) return a.fullCredit ? "done" : "past_due";
    return "open";
  }
  return a.skillsTotal > 0 && a.skillsProficient >= a.skillsTotal ? "done" : "open";
}

/** Soonest due first, no due date last, then by title. */
export function bySoonestDue<T extends { dueAt: string | null; title: string }>(a: T, b: T) {
  if (a.dueAt && b.dueAt && a.dueAt !== b.dueAt) return a.dueAt < b.dueAt ? -1 : 1;
  if (a.dueAt && !b.dueAt) return -1;
  if (!a.dueAt && b.dueAt) return 1;
  return a.title.localeCompare(b.title);
}

// Units ------------------------------------------------------------------------

/** The current unit first, then the rest newest (highest position) first. */
export function unitOrder<T extends { id: string; position: number }>(units: T[], currentUnitId: string | null): T[] {
  return [...units].sort((a, b) => {
    if (a.id === currentUnitId) return -1;
    if (b.id === currentUnitId) return 1;
    return b.position - a.position;
  });
}

/**
 * The unit that starts open: the current unit when the student has work in
 * it, otherwise the unit with the soonest due open assignment.
 */
export function openUnitId(
  units: { id: string; open: { dueAt: string | null; title: string }[] }[],
  currentUnitId: string | null,
): string | null {
  if (currentUnitId && units.some((u) => u.id === currentUnitId)) return currentUnitId;
  let best: { id: string; first: { dueAt: string | null; title: string } } | null = null;
  for (const u of units) {
    const first = [...u.open].sort(bySoonestDue)[0];
    if (first && (!best || bySoonestDue(first, best.first) < 0)) best = { id: u.id, first };
  }
  return best?.id ?? null;
}

// Practice next ------------------------------------------------------------------

/** The most work needed first, then the skill's title. */
export function byMostNeeded<T extends { needed: number; title: string }>(a: T, b: T) {
  return b.needed - a.needed || a.title.localeCompare(b.title);
}

/** "Proficient in 2 of 5 skills" pieces. */
export function skillsWord(n: number) {
  return n === 1 ? "skill" : "skills";
}
