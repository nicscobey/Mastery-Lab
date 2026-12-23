// Mastery method v1 (design §4.2). The database is the source of truth: these
// values are fixed by checks on public.assignments and only used here to
// explain progress to students. Safe to import from client components.
export const MASTERY_RULE = {
  distinct: 10,
  window: 10,
  windowRequired: 9,
  recent: 5,
  recentRequired: 4,
  sentence:
    "To be proficient in a skill, answer at least 10 different questions, getting 9 of your last 10 and 4 of your last 5 right.",
} as const;

/** The most a skill earns before it's proficient (percent). */
export const PART_CREDIT_MAX = 90;

/**
 * What a skill is worth in a practice's score (docs/part-credit-design.md):
 * 100 when proficient, else 10 for each right answer in its last 10, up to
 * 90. private.skill_credit is the same rule in the database.
 */
export const skillCredit = (proficient: boolean, rightInLast10: number) =>
  proficient ? 100 : Math.min(PART_CREDIT_MAX, (100 * rightInLast10) / MASTERY_RULE.window);

/** A practice's score: the average of its skills. */
export const practiceScore = (credits: number[]) => (credits.length ? credits.reduce((a, b) => a + b, 0) / credits.length : 0);

export const SCORE_SENTENCE =
  "Your score is the average of your skills. Each right answer in a skill’s last 10 earns 10%, up to 90%. Reaching Proficient makes it 100%.";
