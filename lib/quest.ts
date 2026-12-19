// The Quest look for practice (docs/game-mode-design.md, step 2, GQ1). Only
// how the page looks: nothing here decides an answer, a level or a grade.
// Safe to import from client components.
import { MASTERY_RULE } from "@/lib/mastery-rule";
import { meetsRule, moreRightNeeded } from "@/lib/student-pages";

export type SkillStatus = "not_started" | "developing" | "proficient";

/** One skill in a run: its status in the class and its newest answers here. */
export type QuestSkill = { id: string; title: string; status: SkillStatus; marks: boolean[] | null };

/** What the practice page knows about the Quest look. */
export type QuestInfo = {
  /** The class's "Quest look and stars" switch. */
  classOn: boolean;
  /** The student's own "Plain look" choice. */
  plain: boolean;
  /** The skills in this practice, in order, for the start screen. */
  skills: QuestSkill[];
};

const rightIn = (marks: boolean[], n: number) => marks.slice(0, n).filter(Boolean).length;

/**
 * The mission's four steps, as the rule has them: enough different
 * questions, 9 of the last 10, 4 of the last 5, then Proficient. The newest
 * answers stand in for "different questions", as on the meter.
 */
export function missionSteps(marks: boolean[]) {
  const steps = [
    { label: `${MASTERY_RULE.distinct} questions`, done: marks.length >= MASTERY_RULE.distinct },
    { label: `${MASTERY_RULE.windowRequired} of last ${MASTERY_RULE.window}`, done: rightIn(marks, MASTERY_RULE.window) >= MASTERY_RULE.windowRequired },
    { label: `${MASTERY_RULE.recentRequired} of last ${MASTERY_RULE.recent}`, done: rightIn(marks, MASTERY_RULE.recent) >= MASTERY_RULE.recentRequired },
  ];
  const proficient = meetsRule(marks, marks.length);
  return [...steps, { label: "Proficient", done: proficient }];
}

/** "Step 2 of 4 done": the steps, said in words (screen readers, and the dots' title). */
export function stepsText(steps: { label: string; done: boolean }[]) {
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return "Every step done: Proficient";
  return `${done} of ${steps.length} steps done. Next: ${steps.find((s) => !s.done)?.label}`;
}

/** The mission's title for the skill on screen. */
export function missionTitle(skill: string, proficient: boolean) {
  return proficient ? `Keep ${skill} sharp` : `Reach Proficient in ${skill}`;
}

/** A skill's status on the start screen: "Developing · 3 more right". */
export function statusWords(s: QuestSkill) {
  if (s.status === "proficient") return "Proficient";
  if (s.status === "not_started" && (s.marks?.length ?? 0) === 0) return "Not started";
  if (!s.marks) return "Developing";
  const needed = Math.max(1, moreRightNeeded(s.marks, s.marks.length));
  return `Developing · ${needed} more right`;
}

/** Salty's one line on the start screen. */
export function startLine(skills: QuestSkill[]) {
  const open = skills.filter((s) => s.status !== "proficient");
  if (skills.length > 0 && open.length === 0) return "You're Proficient in every skill here. A run keeps them sharp.";
  const close = open
    .filter((s) => s.marks && s.marks.length > 0)
    .map((s) => ({ s, needed: moreRightNeeded(s.marks!, s.marks!.length) }))
    .sort((a, b) => a.needed - b.needed)[0];
  if (close && close.needed <= 3) return `You're one good run from Proficient in ${close.s.title}. Let's go!`;
  if (open.every((s) => !s.marks || s.marks.length === 0)) return "New skills today. Take your time and read each question.";
  return "Every right answer moves you closer to Proficient. Let's go!";
}

/** Salty's reaction to an answer. */
export function reactionLine(r: { isCorrect: boolean; comeback: boolean; reached: boolean; skill: string; explanation: boolean }) {
  if (r.reached) return `You reached Proficient in ${r.skill}!`;
  if (r.isCorrect && r.comeback) return "Nice comeback! You missed that one before.";
  if (r.isCorrect) return "That's right. Nice work!";
  return r.explanation
    ? "Not quite. The explanation below shows the way."
    : "Not quite. Look at the right answer, then try the next one.";
}

/** Salty's line on the results screen. */
export function resultsLine(r: { answered: number; correct: number; reached: string[] }) {
  if (r.reached.length > 0) return `${r.reached.join(" and ")}: Proficient! That's a great run.`;
  if (r.answered === 0) return "No questions this time. Come back when you're ready.";
  if (r.correct === r.answered) return "Every answer right. Great run!";
  return "Good practice. Coming back on another day is how it sticks.";
}
