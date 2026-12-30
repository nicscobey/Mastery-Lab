// Rules and words for the assessment page (docs/one-page-builder-design.md
// §3–§5): its tabs, the settings compared with the course defaults, a
// period's own settings, the access code, the dates table and quick fill.
// Pure functions: safe to import from client components, and unit-tested in
// lib/test/assessment-page.test.ts. The database checks the same rules
// (migration 20261222120000); these let the page say what's wrong first.

import { toDays, toShare, type PointsBackDays, type PointsBackShare } from "@/lib/after-score";
import { canDraw, poolSize, type DrawPool } from "@/lib/passage-draw";
import { PASSAGE_GROUPS_PROBLEM } from "@/lib/test-rules";
import { attemptsLabel, toAttemptCounts, toAttemptsAllowed, toAttemptWait, type AssessmentDefaults, type AttemptCounts, type AttemptWait, type ResultsRelease } from "@/lib/gradebook";

// Tabs (§3.2) --------------------------------------------------------------------

export const ASSESSMENT_TABS = ["questions", "settings", "periods"] as const;
export type AssessmentTab = (typeof ASSESSMENT_TABS)[number];
export const TAB_LABELS: Record<AssessmentTab, string> = {
  questions: "Questions",
  settings: "Settings",
  periods: "Periods & dates",
};

/** `?tab=` as typed in the URL, or the first tab. */
/** ?tab=, or where the page opens: Questions for a draft, Periods & dates once it's assigned (the periods' next steps are there). */
export function parseTab(value: unknown, assigned = false): AssessmentTab {
  if (typeof value === "string" && (ASSESSMENT_TABS as readonly string[]).includes(value)) return value as AssessmentTab;
  return assigned ? "periods" : "questions";
}

/** The tabs in order: Questions · Settings · Periods & dates for a draft; Periods & results first once assigned (§6). */
export const tabOrder = (assigned: boolean): AssessmentTab[] => (assigned ? ["periods", "questions", "settings"] : [...ASSESSMENT_TABS]);

/** "Periods & results" once assigned. */
export const tabLabel = (tab: AssessmentTab, assigned: boolean) => (tab === "periods" && assigned ? "Periods & results" : TAB_LABELS[tab]);

/** A tab's status line: done (green check), needs work (amber "!"), not done (orange). */
export type TabStatus = { tone: "done" | "warn" | "todo"; text: string };

// Settings (§4.2) ----------------------------------------------------------------

export type Calculator = "off" | "basic" | "scientific";
export const CALCULATOR_CHOICES: [Calculator, string][] = [
  ["off", "Off"],
  ["basic", "Basic"],
  ["scientific", "Scientific"],
];
export const isCalculator = (v: unknown): v is Calculator => v === "off" || v === "basic" || v === "scientific";
export const calculatorLabel = (c: Calculator) => CALCULATOR_CHOICES.find(([v]) => v === c)?.[1] ?? "Off";

/** The item settings that have a course default (and so a "not the default" tag). */
export type ItemSettings = {
  timeLimitMinutes: number;
  shuffleQuestions: boolean;
  shuffleChoices: boolean;
  oneAtATime: boolean;
  allowBack: boolean;
  /** "Lock students out if they leave", until a teacher lets them back in. */
  lockOnLeave: boolean;
  calculator: Calculator;
  sheets: string[];
  release: ResultsRelease;
  showAnswers: boolean;
  /** "Practice what you missed", and what finishing a skill earns back (docs/after-score-design.md). */
  practiceMissed: boolean;
  pointsBack: PointsBackShare;
  pointsBackDays: PointsBackDays;
  /** "Lock after N wrong codes": null = off (instead, 2 seconds between a wrong code and the next try). */
  codeLockAfter: number | null;
  attemptCounts: AttemptCounts;
  /** Attempts each student gets (null = unlimited) and the wait between them (§7). */
  attemptsAllowed: number | null;
  attemptWait: AttemptWait;
  categoryId: string | null;
};
export type SettingKey = keyof ItemSettings;

/** The database's key for each setting (save_assessment_settings, course defaults). */
export const SETTING_DB_KEYS: Record<SettingKey, string> = {
  timeLimitMinutes: "time_limit_minutes",
  shuffleQuestions: "shuffle_questions",
  shuffleChoices: "shuffle_choices",
  oneAtATime: "one_at_a_time",
  allowBack: "allow_back",
  lockOnLeave: "lock_on_leave",
  calculator: "calculator",
  sheets: "reference_sheet_ids",
  release: "results_release",
  showAnswers: "show_answers",
  practiceMissed: "practice_missed",
  pointsBack: "points_back",
  pointsBackDays: "points_back_days",
  codeLockAfter: "code_lock_after",
  attemptCounts: "attempt_counts",
  attemptsAllowed: "attempts_allowed",
  attemptWait: "attempt_wait",
  categoryId: "category_id",
};

/** The course defaults as item settings. */
export function settingsFromDefaults(
  d: Omit<AssessmentDefaults, "code_lock_after"> & Partial<{ one_at_a_time: boolean; allow_back: boolean; lock_on_leave: boolean; calculator: string; code_lock_after: number | null }>,
): ItemSettings {
  return {
    timeLimitMinutes: d.time_limit_minutes,
    shuffleQuestions: d.shuffle_questions,
    shuffleChoices: d.shuffle_choices,
    oneAtATime: d.one_at_a_time ?? false,
    allowBack: d.allow_back ?? true,
    lockOnLeave: d.lock_on_leave ?? true,
    calculator: isCalculator(d.calculator) ? d.calculator : "off",
    sheets: d.reference_sheet_ids,
    release: d.results_release,
    showAnswers: d.show_answers,
    practiceMissed: d.practice_missed ?? false,
    pointsBack: toShare(d.points_back),
    pointsBackDays: toDays(d.points_back_days),
    codeLockAfter: d.code_lock_after ?? null,
    attemptCounts: toAttemptCounts(d.attempt_counts),
    attemptsAllowed: d.attempts_allowed === undefined ? 1 : toAttemptsAllowed(d.attempts_allowed),
    attemptWait: toAttemptWait(d.attempt_wait),
    categoryId: d.category_id,
  };
}

const sameSheets = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Settings here that differ from the course defaults ("2 settings here are different"). */
export function differentFromDefaults(item: ItemSettings, defaults: ItemSettings): SettingKey[] {
  return (Object.keys(SETTING_DB_KEYS) as SettingKey[]).filter((k) =>
    k === "sheets" ? !sameSheets(item.sheets, defaults.sheets) : item[k] !== defaults[k],
  );
}

/** "Started from your course defaults. 2 settings here are different from your defaults." */
export function defaultsBarText(different: number): string {
  if (different === 0) return "Started from your course defaults. Everything here matches them.";
  return `Started from your course defaults. ${different === 1 ? "1 setting here is" : `${different} settings here are`} different from your defaults.`;
}

/** "25 min · Quizzes · 1 attempt" for the Settings tab's status line. */
export function settingsSummary(minutes: number, category: string | null, hasCategories: boolean, attempts: number | null = 1): string {
  const grading = category ?? (hasCategories ? "Not graded" : "Counts in Grades");
  return `${minutes} min · ${grading} · ${attemptsLabel(attempts)}`;
}

// A period's own settings (§4.3, §5.4) -------------------------------------------

export type PeriodSettings = { sheets: string[]; calculator: Calculator; release: ResultsRelease; showAnswers: boolean };

/** What a period does differently from the item (empty: it follows the item). */
export function periodDifferences(item: PeriodSettings, period: PeriodSettings, sheetTitle: (id: string) => string): string[] {
  const out: string[] = [];
  if (!sameSheets(item.sheets, period.sheets)) {
    out.push(period.sheets.length ? `Sheets: ${period.sheets.map(sheetTitle).join(", ")}` : "No reference sheets");
  }
  if (item.calculator !== period.calculator) out.push(`Calculator: ${calculatorLabel(period.calculator)}`);
  if (item.release !== period.release) out.push(`Scores: ${RELEASE_SHORT[period.release]}`);
  if (item.showAnswers !== period.showAnswers) out.push(period.showAnswers ? "Answers shown" : "Answers not shown");
  return out;
}

const RELEASE_SHORT: Record<ResultsRelease, string> = {
  on_submit: "right after they submit",
  after_close: "after it closes",
  manual: "when you release them",
};

/** "Also change Periods 3 and 5? They haven't opened." */
export function alsoChangeText(labels: string[]): string {
  if (labels.length === 1) return `Also change ${labels[0]}? It hasn't opened.`;
  return `Also change ${joinAnd(labels)}? They haven't opened.`;
}

export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// The access code (§4.2) -----------------------------------------------------------

// No 0/O, 1/I/L: easy to read off the board.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A new 6-character code. */
export function newAccessCode(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < 6; i += 1) out += CODE_CHARS[Math.floor(random() * CODE_CHARS.length) % CODE_CHARS.length];
  return out;
}

/** As stored: exactly as typed (the case matters), without spaces. */
export const cleanAccessCode = (text: string) => text.replace(/\s+/g, "");

/** "Lock after N wrong codes": 3 to 20, 5 when first turned on. */
export const CODE_LOCK_DEFAULT = 5;
export function codeLockProblem(text: string): string | null {
  const n = Number(text.trim());
  return /^\d{1,2}$/.test(text.trim()) && n >= 3 && n <= 20 ? null : "Use 3 to 20.";
}

export function accessCodeProblem(text: string): string | null {
  const code = cleanAccessCode(text);
  if (!/^[A-Za-z0-9]*$/.test(code)) return "Use letters and digits only.";
  if (code.length < 4 || code.length > 12) return "Use 4 to 12 letters and digits.";
  return null;
}

// Dates (§5.1, §5.2) ---------------------------------------------------------------

export type AfterLock = "closed" | "practice";
export type DueRule = "end_of_class" | "start_of_class" | "exact";

/** One row of the dates table. Times are ISO; Opens null = as soon as you assign. */
export type DateRow = { opensAt: string | null; dueAt: string | null; locksAt: string | null };

/**
 * What's wrong with a row before assigning or saving it (null = fine). `now`
 * in ms. Due is optional: without one (and without a grade lock) it stays
 * open until the teacher closes it.
 */
export function datesProblem(row: DateRow, now: number, { assigned = false }: { assigned?: boolean } = {}): string | null {
  if (!row.dueAt) return row.locksAt ? "Set a due time before the grade can lock." : null;
  const due = Date.parse(row.dueAt);
  const opens = row.opensAt ? Date.parse(row.opensAt) : now;
  if (!assigned && due <= now) return "The due time has passed.";
  if (due <= opens) return "It must be due after it opens.";
  if (row.locksAt && Date.parse(row.locksAt) < due) return "The grade can't lock before it's due.";
  return null;
}

/** Minutes from the start to the end of a class. */
export const classMinutes = (startsAt: string, endsAt: string) => Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000);

/** "Minimum Day: 35 minutes, shorter than the 45-minute time limit" when the class is shorter. */
export function shortClassWarning(dayTitle: string | null, minutes: number, limit: number): string | null {
  if (minutes >= limit) return null;
  return `${dayTitle ? `${dayTitle}: ` : ""}${minutes} minutes, shorter than the ${limit}-minute time limit`;
}

/** "8:05–9:00 AM" (or "11:30 AM–12:20 PM") in the school's zone. */
export function meetingTimeText(startsAt: string, endsAt: string, timeZone: string): string {
  const part = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).replace(/ /g, " ");
  const a = part(startsAt);
  const b = part(endsAt);
  const [aTime, aHalf] = a.split(" ");
  const [, bHalf] = b.split(" ");
  return aHalf === bHalf ? `${aTime}–${b}` : `${a}–${b}`;
}

/** "Thu, Dec 10" for an ISO time in the school's zone (or the browser's). */
export function dayText(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
}

export type QuickFill = "next_class" | "on_day" | "take_home";
export const QUICK_FILL_LABELS: Record<QuickFill, string> = {
  next_class: "In class next meeting",
  on_day: "In class on…",
  take_home: "Take-home, due next class",
};

/** The footer's one line: "In class on Thu, Dec 10 for all 4 periods." */
export function assignSummary(rows: { dueAt: string | null; label: string }[], fill: QuickFill | null, timeZone?: string): string {
  const dated = rows.filter((r) => r.dueAt);
  if (rows.length === 0) return "Choose at least one period.";
  const who = rows.length === 1 ? rows[0].label : `all ${rows.length} periods`;
  if (dated.length === 0) return `No due time: open until you close it, for ${who}.`;
  const days = [...new Set(dated.map((r) => dayText(r.dueAt!, timeZone)))];
  if (dated.length < rows.length) {
    const open = rows.length - dated.length;
    const when = days.length === 1 ? `on ${days[0]}` : `on ${days.length} different days`;
    return `Due ${when} for ${dated.length} of ${rows.length} periods; ${open === 1 ? "the other stays" : `the other ${open} stay`} open until you close ${open === 1 ? "it" : "them"}.`;
  }
  if (fill === "take_home") return `Take-home, due at the start of next class for ${who}.`;
  const lead = fill ? "In class" : "Due";
  return days.length === 1 ? `${lead} on ${days[0]} for ${who}.` : `${lead} on ${days.length} different days (each period's own class).`;
}

/** The header's status tag: "Draft", or "Assigned · 4 periods". */
export const statusTag = (assigned: number) => (assigned === 0 ? "Draft" : `Assigned · ${assigned} ${assigned === 1 ? "period" : "periods"}`);

// Blockers (§5.1) --------------------------------------------------------------------

type BlockItem = { kind: "question"; questionId: string } | { kind: "random"; objectiveId: string; count: number };

/**
 * What stops assigning, as the Periods & dates tab says it (null = nothing).
 * `pools`: each random block's skill → questions it can draw (active, not
 * held, not picked here), as a count or each passage group's size;
 * `drafts`: picked questions that are drafts. The database checks the same
 * (private.test_items_problem).
 */
export function assignBlocker(items: BlockItem[], pools: Map<string, DrawPool>, drafts: Set<string>): string | null {
  if (items.length === 0) return "Add at least one question before you can assign it.";
  if (items.some((i) => i.kind === "question" && drafts.has(i.questionId))) {
    return "A draft question is on it. Activate it on its skill page, or take it off.";
  }
  if (items.some((i) => i.kind === "random" && i.count > poolSize(pools.get(i.objectiveId) ?? 0))) {
    return "A random block asks for more questions than its skill has.";
  }
  if (items.some((i) => i.kind === "random" && !canDraw(pools.get(i.objectiveId) ?? 0, i.count))) {
    return PASSAGE_GROUPS_PROBLEM;
  }
  return null;
}

// After assigning (§6) ---------------------------------------------------------------

/**
 * Where a period is: archived; not open yet; live (someone is working);
 * open (nobody working right now); closed; scores released (by hand, or
 * "after it closes" once nobody can still take it).
 */
export type PeriodStage = "archived" | "not_open" | "live" | "open" | "closed" | "released";
/** The period's main button: Edit settings → Open live view → Release scores → Results. */
export type NextStep = "settings" | "live" | "release" | "results";

export type StageInput = {
  opensAt: string;
  closesAt: string | null;
  archived: boolean;
  release: ResultsRelease;
  released: boolean;
  stillTaking: number;
  counts: { notStarted: number; inProgress: number; submitted: number; missing: number };
};

export function periodStage(p: StageInput, now: number): { stage: PeriodStage; next: NextStep | null; primary: boolean } {
  const work = p.counts.inProgress + p.counts.submitted + p.counts.missing > 0;
  if (p.archived) return { stage: "archived", next: work ? "results" : null, primary: false };
  if (Date.parse(p.opensAt) > now) return { stage: "not_open", next: "settings", primary: false };
  const closed = p.closesAt !== null && Date.parse(p.closesAt) <= now;
  if (p.counts.inProgress > 0) return { stage: "live", next: "live", primary: true };
  if (!closed) return { stage: "open", next: "live", primary: false };
  if (p.release === "manual" && !p.released) return { stage: "closed", next: "release", primary: true };
  const released = p.released || (p.release === "after_close" && p.stillTaking === 0);
  return { stage: released ? "released" : "closed", next: "results", primary: false };
}

export const STAGE_LABELS: Record<Exclude<PeriodStage, "not_open">, string> = {
  archived: "Archived",
  live: "Live now",
  open: "Open",
  closed: "Closed",
  released: "Scores released",
};

export const NEXT_STEP_LABELS: Record<NextStep, string> = {
  settings: "Edit settings",
  live: "Open live view",
  release: "Release scores",
  results: "Results",
};

/** The students bar's widths (percent of the period) and its line: "11 submitted · 17 in progress · 3 not started · 2 missing". */
export function studentsBar(c: StageInput["counts"]): { submitted: number; inProgress: number; text: string } {
  const total = c.notStarted + c.inProgress + c.submitted + c.missing;
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);
  const parts = [
    c.submitted > 0 && `${c.submitted} submitted`,
    c.inProgress > 0 && `${c.inProgress} in progress`,
    c.notStarted > 0 && `${c.notStarted} not started`,
    c.missing > 0 && `${c.missing} missing`,
  ].filter(Boolean);
  return { submitted: pct(c.submitted), inProgress: pct(c.inProgress), text: parts.length ? parts.join(" · ") : "No students yet" };
}

/**
 * The header's primary slot once assigned (§3.1, §6): the most urgent thing.
 * Live in one period → "Live now in Period 3"; in several → "Live now in 2
 * periods"; else "Needs attention · N"; else Assign… while a period is left.
 */
export type HeaderPrimary =
  | { kind: "live"; label: string; periodId: string | null }
  | { kind: "attention"; label: string }
  | { kind: "assign" }
  | null;

export function headerPrimary(live: { periodId: string; label: string }[], attention: number, canAssign: boolean): HeaderPrimary {
  if (live.length === 1) return { kind: "live", label: `Live now in ${live[0].label}`, periodId: live[0].periodId };
  if (live.length > 1) return { kind: "live", label: `Live now in ${live.length} periods`, periodId: null };
  if (attention > 0) return { kind: "attention", label: `Needs attention · ${attention}` };
  return canAssign ? { kind: "assign" } : null;
}
