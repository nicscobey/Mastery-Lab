// Rules and words for the practice page (docs/one-page-builder-design.md
// §12, with §3, §5, §6 and §8.3): its tabs, what stops assigning, the
// practice quick fills, the dates check (Due is required only when graded),
// the progress bar after assigning, and what students see once their grade
// locks. Pure functions: safe to import from client components, and
// unit-tested in lib/test/practice-page.test.ts. The database checks the same
// rules (migration 20261227120000); these let the page say what's wrong first.

import { calculatorLabel, dayText, type Calculator, type DateRow, type TabStatus } from "@/lib/assessment-page";
import { MIN_ACTIVE_QUESTIONS } from "@/lib/pool-rules";

// Tabs (§3.2, §12) ------------------------------------------------------------------

export const PRACTICE_TABS = ["skills", "settings", "periods"] as const;
export type PracticeTab = (typeof PRACTICE_TABS)[number];
const LABELS: Record<PracticeTab, string> = { skills: "Skills", settings: "Settings", periods: "Periods & dates" };

/** ?tab=, or where the page opens: Skills for a draft, Periods & progress once it's assigned. */
export function parsePracticeTab(value: unknown, assigned = false): PracticeTab {
  if (typeof value === "string" && (PRACTICE_TABS as readonly string[]).includes(value)) return value as PracticeTab;
  return assigned ? "periods" : "skills";
}

/** Skills · Settings · Periods & dates for a draft; Periods & progress first once assigned (§6). */
export const practiceTabOrder = (assigned: boolean): PracticeTab[] => (assigned ? ["periods", "skills", "settings"] : [...PRACTICE_TABS]);

export const practiceTabLabel = (tab: PracticeTab, assigned: boolean) => (tab === "periods" && assigned ? "Periods & progress" : LABELS[tab]);

// Skills (§12.1) ----------------------------------------------------------------------

export type SkillReadiness = { id: string; title: string; activeQuestions: number; archived: boolean };

/** Active questions a skill still needs before the practice can be assigned (0: ready). */
export const questionsNeeded = (s: SkillReadiness) => (s.archived ? MIN_ACTIVE_QUESTIONS : Math.max(0, MIN_ACTIVE_QUESTIONS - s.activeQuestions));

/** "7 of 10 questions needed" for a skill that isn't ready (null: ready). */
export function readinessText(s: SkillReadiness): string | null {
  if (s.archived) return "Archived: unarchive it or remove it";
  return questionsNeeded(s) > 0 ? `${s.activeQuestions} of ${MIN_ACTIVE_QUESTIONS} questions needed` : null;
}

/** "+ Add 3 questions". */
export const addQuestionsLabel = (n: number) => (n === 1 ? "+ Add 1 question" : `+ Add ${n} questions`);

/**
 * What stops assigning, as the Periods & dates tab says it (empty: nothing).
 * The same rule as publishing today: at least one skill, each with 10 active
 * questions.
 */
export function skillBlockers(skills: SkillReadiness[]): string[] {
  if (skills.length === 0) return ["Add at least one skill before you can assign this practice."];
  return skills
    .filter((s) => questionsNeeded(s) > 0)
    .map((s) =>
      s.archived
        ? `${s.title} is archived. Unarchive it or remove it before you can assign this practice.`
        : `${s.title} needs ${questionsNeeded(s)} more ${questionsNeeded(s) === 1 ? "question" : "questions"} before you can assign this practice.`,
    );
}

/** The Skills tab's status line: "4 skills" or "4 skills · 1 needs questions". */
export function skillsStatus(skills: SkillReadiness[]): TabStatus {
  if (skills.length === 0) return { tone: "todo", text: "No skills yet" };
  const n = `${skills.length} ${skills.length === 1 ? "skill" : "skills"}`;
  const short = skills.filter((s) => questionsNeeded(s) > 0).length;
  return short === 0 ? { tone: "done", text: n } : { tone: "warn", text: `${n} · ${short} ${short === 1 ? "needs" : "need"} questions` };
}

// Settings (§12.2) ----------------------------------------------------------------------

/** Practice counts in Grades unless it's in Not graded (with categories set up); without categories it counts. */
export const practiceGraded = (categoryId: string | null, hasCategories: boolean) => !hasCategories || categoryId !== null;

/** "Practice (20%) · Calculator: Basic" for the Settings tab's status line. */
export function practiceSettingsSummary(category: string | null, hasCategories: boolean, calculator: Calculator): string {
  const grading = category ?? (hasCategories ? "Not graded" : "Counts in Grades");
  return calculator === "off" ? `${grading} · No calculator` : `${grading} · Calculator: ${calculatorLabel(calculator)}`;
}

/** Whether practice needs full screen (docs/practice-integrity-design.md, rule 8). */
export type FullScreenChoice = "not_required" | "required";
export const FULL_SCREEN_CHOICES: [FullScreenChoice, string][] = [
  ["not_required", "Not required"],
  ["required", "Required"],
];
/** What the choice means for students, said beside it. */
export const FULL_SCREEN_HINT: Record<FullScreenChoice, string> = {
  not_required: "Works on any device. Switching tabs swaps in a new question, and nothing is marked wrong.",
  required: "Students can't do this practice on an iPhone. Leaving full screen drops the question and tells you.",
};
/** For a student whose device can't go full screen, before they start. */
export const NEEDS_FULL_SCREEN = "Your teacher requires full screen for this practice, and iPhones can’t do that. Use a laptop, Chromebook or iPad.";

/** Full screen not required: what switching away does. */
export const SWAP_RULE = "If you switch tabs while a question is showing, you’ll get a new question. It won’t count against you.";
export const swappedText = (n: number) =>
  `${n} ${n === 1 ? "question was" : "questions were"} swapped because you switched away. ${n === 1 ? "It doesn’t" : "They don’t"} count for or against you.`;

export const GRADING_RULE =
  "The grade is the best score each student reaches by Due: the average of the skills, where each right answer in a skill's last 10 earns 10%, up to 90%, and Proficient is 100%. Late and missing work follows your class's late policy.";

// Dates (§5.1, §12.3) ---------------------------------------------------------------------

export type PracticeFill = "next_class" | "in_2_classes" | "on_day";
export const PRACTICE_FILL_LABELS: Record<PracticeFill, string> = {
  next_class: "Due next class",
  in_2_classes: "Due in 2 classes",
  on_day: "Due on…",
};

/**
 * What's wrong with a row before assigning it (null = fine). Due is required
 * only when the practice is graded; without one it's open until archived.
 * `now` in ms.
 */
export function practiceDatesProblem(row: DateRow, now: number, graded: boolean): string | null {
  if (!row.dueAt) {
    if (graded) return "Graded practice needs a due time.";
    return row.locksAt ? "Set a due time before the grade can lock." : null;
  }
  const due = Date.parse(row.dueAt);
  const opens = row.opensAt ? Date.parse(row.opensAt) : now;
  if (due <= now) return "The due time has passed.";
  if (due <= opens) return "It must be due after it opens.";
  if (row.locksAt && Date.parse(row.locksAt) < due) return "The grade can't lock before it's due.";
  return null;
}

/** The footer's line: "Due at the start of class on Thu, Dec 10 for all 4 periods." */
export function practiceAssignSummary(rows: { dueAt: string | null; label: string }[], fill: PracticeFill | null, timeZone?: string): string {
  if (rows.length === 0) return "Choose at least one period.";
  const who = rows.length === 1 ? rows[0].label : `all ${rows.length} periods`;
  const dated = rows.filter((r) => r.dueAt);
  if (dated.length === 0) return `No due time: open for ${who} until you archive it.`;
  const days = [...new Set(dated.map((r) => dayText(r.dueAt!, timeZone)))];
  const when = days.length === 1 ? `on ${days[0]}` : `on ${days.length} different days (each period's own class)`;
  const lead = fill ? "Due at the start of class" : "Due";
  if (dated.length < rows.length) return `${lead} ${when} for ${dated.length} of ${rows.length} periods; the others have no due time.`;
  return `${lead} ${when} for ${who}.`;
}

// After assigning (§6) ---------------------------------------------------------------------

export type ProgressCounts = { proficient: number; developing: number; notStarted: number };

/** The bar's widths (percent) and its line: "12 proficient · 9 developing · 4 not started". */
export function progressBar(c: ProgressCounts): { proficient: number; developing: number; text: string } {
  const total = c.proficient + c.developing + c.notStarted;
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);
  const parts = [
    c.proficient > 0 && `${c.proficient} proficient`,
    c.developing > 0 && `${c.developing} developing`,
    c.notStarted > 0 && `${c.notStarted} not started`,
  ].filter(Boolean);
  return { proficient: pct(c.proficient), developing: pct(c.developing), text: parts.length ? parts.join(" · ") : "No students yet" };
}

/** A period's due line: "Due Thu, Dec 10", "Was due Thu, Dec 10", "No due time"; with the grade lock when set. */
export function dueStatus(dueAt: string | null, locksAt: string | null, now: number, timeZone?: string): string {
  if (!dueAt) return "No due time";
  const due = `${Date.parse(dueAt) <= now ? "Was due" : "Due"} ${dayText(dueAt, timeZone)}`;
  if (!locksAt) return due;
  return `${due} · ${Date.parse(locksAt) <= now ? "Grade locked" : "Grade locks"} ${dayText(locksAt, timeZone)}`;
}

/** The header's status tag: "Draft", or "Assigned · 4 periods". */
export const practiceStatusTag = (assigned: number) => (assigned === 0 ? "Draft" : `Assigned · ${assigned} ${assigned === 1 ? "period" : "periods"}`);

// Students (§8.3) --------------------------------------------------------------------------

/**
 * What a student sees once their grade has locked: "Your grade is locked at
 * 85% (Dec 18). You can keep practicing; it won't change your grade." With
 * "It closes": "This practice closed on Dec 18. Your grade is 85%."
 */
export function lockedNote(pct: number | null, lockedAt: string, afterLock: "practice" | "closed", timeZone?: string): string {
  const day = new Date(lockedAt).toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric" });
  const grade = pct === null ? null : `${Math.round(pct)}%`;
  if (afterLock === "closed") return grade ? `This practice closed on ${day}. Your grade is ${grade}.` : `This practice closed on ${day}.`;
  return grade
    ? `Your grade is locked at ${grade} (${day}). You can keep practicing; it won't change your grade.`
    : `Your grade is locked (${day}). You can keep practicing; it won't change your grade.`;
}
