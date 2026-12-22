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
  /** The student's stars (GS1); null if they couldn't be read, and the page shows none. */
  stars: StarsInfo | null;
  /** Show "How stars work" open, the first time. */
  starsIntro: boolean;
  /** The period race (GS2); null when it's off or doesn't qualify. */
  race: RaceInfo | null;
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

/**
 * Salty's face in practice (docs/ui-polish-dec21.md, "Salty in practice").
 * Each mood is a strip of stills from his lab model, without goggles:
 * public/practice/salty-<mood>.webp (scripts/salty-portraits.mjs).
 */
export type SaltyMood = "happy" | "confident" | "excited" | "focused" | "worried" | "thinking";
export const SALTY_MOODS: SaltyMood[] = ["happy", "confident", "excited", "focused", "worried", "thinking"];

/** His face on the start screen: ready to go, or delighted when everything is already Proficient. */
export function startMood(skills: QuestSkill[]): SaltyMood {
  return skills.length > 0 && skills.every((s) => s.status === "proficient") ? "happy" : "confident";
}

/** His face for an answer: thrilled at Proficient or a comeback, pleased when right, thoughtful when not. */
export function reactionMood(r: { isCorrect: boolean; comeback: boolean; reached: boolean; goal?: boolean }): SaltyMood {
  if (r.reached || r.goal || (r.isCorrect && r.comeback)) return "excited";
  if (r.isCorrect) return "happy";
  // Never "worried" at the student: a miss is something to think through.
  return "thinking";
}

/** His face on the results screen. */
export function resultsMood(r: { answered: number; correct: number; reached: string[] }): SaltyMood {
  if (r.reached.length > 0 || (r.answered > 0 && r.correct === r.answered)) return "excited";
  if (r.answered === 0) return "confident";
  return "happy";
}

/** Salty's line on the results screen. */
export function resultsLine(r: { answered: number; correct: number; reached: string[] }) {
  if (r.reached.length > 0) return `${r.reached.join(" and ")}: Proficient! That's a great run.`;
  if (r.answered === 0) return "No questions this time. Come back when you're ready.";
  if (r.correct === r.answered) return "Every answer right. Great run!";
  return "Good practice. Coming back on another day is how it sticks.";
}

// ---------------------------------------------------------------------------
// Stars (docs/game-mode-design.md, step 3, GS1). The server decides every
// star inside the answer; these only say what it decided.
// ---------------------------------------------------------------------------

export type StarKind = "right" | "comeback" | "proficient" | "fluent";

/** What one answer earned (submit_response's "stars"). */
export type StarAward = {
  earned: number;
  reasons: { kind: StarKind; stars: number }[];
  today: number;
  goal: number;
  /** This answer filled the day's goal. */
  goalReachedNow: boolean;
  /** A right answer that earned fewer stars because the goal was already met. */
  overGoal: boolean;
};

/** The student's own stars for the practice page (my_stars). */
export type StarsInfo = {
  today: number;
  goal: number;
  /** Stars this sitting. */
  run: number;
  thisWeek: number;
  lastWeek: number;
  /** The school day, YYYY-MM-DD. */
  schoolDay: string;
  /** Last week's and this week's days, Monday first (14). */
  days: { day: string; stars: number }[];
};

export const STAR_REASON: Record<StarKind, string> = {
  right: "right answer",
  comeback: "comeback",
  proficient: "reached Proficient",
  fluent: "reached Fluent",
};

export const stars = (n: number) => `${n} ${n === 1 ? "star" : "stars"}`;

/** "+2 stars: right answer, comeback"; null when there's nothing to say. */
export function awardText(a: StarAward): string | null {
  if (a.earned > 0) return `+${stars(a.earned)}: ${a.reasons.map((r) => STAR_REASON[r.kind]).join(", ")}`;
  if (a.overGoal) return "Daily goal reached: no stars for this one, but it still counts toward Proficient.";
  return null;
}

/** Salty, on the answer that fills the daily goal. */
export function goalLine(goal: number) {
  return `That's ${stars(goal)} today: goal reached! Keep going if you like. Every answer still counts toward Proficient.`;
}

/** "This week: 34 stars (last week: 20)". */
export function weekText(thisWeek: number, lastWeek: number) {
  return `This week: ${stars(thisWeek)} (last week: ${lastWeek})`;
}

/** The "How stars work" panel, in order. The first line is Nic's, word for word. */
export function howStarsWork(goal: number) {
  return {
    lead: "Stars show how much good practice you've done. Your grade comes from reaching Proficient.",
    rules: [
      "1 star for each right answer.",
      "+1 more when you get a question right that you missed last time (a comeback).",
      "+5 when a skill reaches Proficient, and +10 when it reaches Fluent (the first time in this practice).",
      "A wrong answer is 0. Stars never go down.",
      `Daily goal: ${stars(goal)} from answers. After that, keep going if you like: your answers still count toward Proficient, and Proficient and Fluent stars still count.`,
    ],
  };
}

/** The star part of the practice page, after an answer: today's count moves on. */
export function afterAward(info: StarsInfo, a: StarAward): StarsInfo {
  const days = info.days.map((d) => (d.day === info.schoolDay ? { ...d, stars: d.stars + a.earned } : d));
  return { ...info, today: a.today, goal: a.goal, run: info.run + a.earned, thisWeek: info.thisWeek + a.earned, days };
}

const KINDS: StarKind[] = ["right", "comeback", "proficient", "fluent"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** submit_response's "stars", or null (stars off, or anything unexpected). */
export function parseStarAward(v: unknown): StarAward | null {
  if (!isObj(v) || !Array.isArray(v.reasons)) return null;
  return {
    earned: Number(v.earned) || 0,
    reasons: v.reasons
      .filter((r): r is { kind: StarKind; stars: number } => isObj(r) && KINDS.includes(r.kind as StarKind))
      .map((r) => ({ kind: r.kind, stars: Number(r.stars) || 0 })),
    today: Number(v.today) || 0,
    goal: Number(v.goal) || 0,
    goalReachedNow: v.goal_reached_now === true,
    overGoal: v.over_goal === true,
  };
}

/** my_stars's result, or null (stars off, or anything unexpected). */
export function parseStarsInfo(v: unknown): StarsInfo | null {
  if (!isObj(v) || !Array.isArray(v.days) || typeof v.school_day !== "string") return null;
  return {
    today: Number(v.today) || 0,
    goal: Number(v.goal) || 0,
    run: Number(v.run) || 0,
    thisWeek: Number(v.this_week) || 0,
    lastWeek: Number(v.last_week) || 0,
    schoolDay: v.school_day,
    days: v.days.filter(isObj).map((d) => ({ day: String(d.day), stars: Number(d.stars) || 0 })),
  };
}

// ---------------------------------------------------------------------------
// The period race (GS2): each period's average share of the unit's skills at
// Proficient. Never stars, never names, never a ranking of students.
// ---------------------------------------------------------------------------

export type RaceInfo = {
  /** The unit it's for; null for a practice in no unit (its own skills). */
  unitTitle: string | null;
  /** Periods in label order; `mine` only on a student's page. */
  periods: { label: string; pct: number; mine: boolean }[];
};

/** period_race / course_period_race, or null (off, too few periods, or anything unexpected). */
export function parseRace(v: unknown): RaceInfo | null {
  if (!isObj(v) || !Array.isArray(v.periods) || v.periods.length < 2) return null;
  return {
    unitTitle: typeof v.unit_title === "string" ? v.unit_title : null,
    periods: v.periods.filter(isObj).map((p) => ({
      label: String(p.label ?? "Period"),
      pct: Math.max(0, Math.min(100, Number(p.pct) || 0)),
      mine: p.mine === true,
    })),
  };
}
