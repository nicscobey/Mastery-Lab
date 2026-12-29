// Gradebook categories and course defaults (docs/one-page-builder-design.md
// §9): the shapes the Class settings page works with, and the small rules it
// shows. The database checks everything again (migration 20261221120000).

export type DefaultsKind = "assessment" | "practice" | "lab" | "video";
export const DEFAULTS_KINDS: DefaultsKind[] = ["assessment", "practice", "lab", "video"];

/** Tab labels: what teachers call each kind (docs/navigation-redesign.md). */
export const KIND_LABELS: Record<DefaultsKind, string> = { assessment: "Assessments", practice: "Practice", lab: "Labs", video: "Videos" };
export const KIND_SINGULAR: Record<DefaultsKind, [string, string]> = {
  assessment: ["draft assessment", "draft assessments"],
  practice: ["draft practice", "draft practices"],
  lab: ["draft lab", "draft labs"],
  video: ["video", "videos"],
};

export type GradebookCategory = {
  id: string;
  name: string;
  /** The weight grades use, and a new one waiting to be used. */
  weight: number;
  weightDraft: number | null;
  items: number;
  /** Scores it drops, and a change to that waiting to be applied. */
  drop: number;
  dropDraft: number | null;
};

export type ResultsRelease = "on_submit" | "after_close" | "manual";

// Attempts (docs/one-page-builder-design.md §7) ------------------------------------

/** With more than one attempt, the score that counts. */
export type AttemptCounts = "highest" | "latest" | "average";
/** The wait between attempts: none, an hour, or until the next school day. */
export type AttemptWait = "none" | "hour" | "next_day";
export const toAttemptCounts = (v: unknown): AttemptCounts => (v === "latest" || v === "average" ? v : "highest");
export const toAttemptWait = (v: unknown): AttemptWait => (v === "hour" || v === "next_day" ? v : "none");
/** Attempts allowed as stored: 1 to 10, null = unlimited (anything else: 1). */
export const toAttemptsAllowed = (v: unknown): number | null =>
  v === null ? null : Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 10 ? Number(v) : 1;

export const ATTEMPT_COUNTS_LABELS: [AttemptCounts, string][] = [
  ["highest", "Highest"],
  ["latest", "Latest"],
  ["average", "Average"],
];
export const ATTEMPT_WAIT_LABELS: [AttemptWait, string][] = [
  ["none", "None"],
  ["hour", "1 hour"],
  ["next_day", "Until the next school day"],
];
/** The radio value for attempts allowed ("unlimited" for null). */
export const attemptsKey = (n: number | null) => (n === null ? "unlimited" : String(n));
export const fromAttemptsKey = (k: string): number | null => (k === "unlimited" ? null : toAttemptsAllowed(Number(k)));
/** 1, 2, 3 and Unlimited; a number set some other way (4 to 10) is kept as a choice. */
export function attemptsChoices(current: number | null): [string, string][] {
  const out: [string, string][] = [["1", "1"], ["2", "2"], ["3", "3"]];
  if (current !== null && current > 3) out.push([String(current), String(current)]);
  out.push(["unlimited", "Unlimited"]);
  return out;
}
/** "1 attempt", "3 attempts", "Unlimited attempts". */
export const attemptsLabel = (n: number | null) => (n === null ? "Unlimited attempts" : n === 1 ? "1 attempt" : `${n} attempts`);
export type AssessmentDefaults = {
  category_id: string | null;
  time_limit_minutes: number;
  shuffle_questions: boolean;
  shuffle_choices: boolean;
  reference_sheet_ids: string[];
  results_release: ResultsRelease;
  show_answers: boolean;
  /** "Practice what you missed": on or off, the share of points it earns back (0: none) and the days to earn them. */
  practice_missed?: boolean;
  points_back?: number;
  points_back_days?: number | null;
  /** "Lock students out if they leave": on unless the teacher turned it off. */
  lock_on_leave?: boolean;
  /** "Lock after N wrong codes": null = off. */
  code_lock_after: number | null;
  attempt_counts: AttemptCounts;
  /** Attempts each student gets: 1 to 10, null = unlimited (step 7). */
  attempts_allowed?: number | null;
  attempt_wait?: AttemptWait;
  /** Student calculator (builder step 8). */
  calculator?: "off" | "basic" | "scientific";
};
export type PracticeDefaults = {
  category_id: string | null;
  reference_sheet_ids: string[];
  /** Student calculator, and what happens after the grade locks (builder step 9). */
  calculator?: "off" | "basic" | "scientific";
  after_lock?: "practice" | "closed";
  /** New practice needs full screen (off: it works on a phone). */
  full_screen?: boolean;
};
export type LabDefaults = { category_id: string | null; lab_grading: "score" | "completion" };
/** Videos (docs/unit-videos-design.md): new videos start with these; tries 1–3 or null (unlimited). */
export type VideoDefaults = {
  category_id: string | null;
  tries_per_question: number | null;
  later_try_credit: "full" | "half" | "none";
  show_answer_after: boolean;
  rewatch_with_answers: boolean;
  skip_mode: "watched" | "free";
  max_speed: number;
  captions_on: boolean;
};
export type CourseDefaults = { assessment: AssessmentDefaults; practice: PracticeDefaults; lab: LabDefaults; video: VideoDefaults };

/** The same words as the test's own form (lib/test-rules.ts RELEASE_CHOICES), the default first. */
export const RESULTS_RELEASE_LABELS: [ResultsRelease, string][] = [
  ["on_submit", "Right after they submit"],
  ["after_close", "After the window closes"],
  ["manual", "When you release them"],
];

/** A starting set the teacher can pick instead of typing (a new class starts with none). */
export const STARTING_CATEGORIES: { name: string; weight: number }[] = [
  { name: "Tests", weight: 40 },
  { name: "Quizzes", weight: 25 },
  { name: "Labs", weight: 20 },
  { name: "Practice", weight: 15 },
];

export const MAX_CATEGORIES = 20;

/** Weights as typed ("12.5") to a number, or null when it isn't one we take (0–100, two decimals). */
export function parseWeight(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= 100 ? n : null;
}

/** "Total 100% ✓", "Total 95%: 5% to go", "Total 110%: 10% too much". */
export function weightTotal(weights: number[]): { total: number; ok: boolean; text: string } {
  const total = Math.round(weights.reduce((sum, w) => sum + w, 0) * 100) / 100;
  if (total === 100) return { total, ok: true, text: "Total 100% ✓" };
  const gap = Math.round(Math.abs(100 - total) * 100) / 100;
  return { total, ok: false, text: total < 100 ? `Total ${total}%: ${gap}% to go` : `Total ${total}%: ${gap}% too much` };
}

/** What's wrong with the list as typed, if anything (shown before saving). */
export function categoryProblem(rows: { name: string; weight: string }[]): string | null {
  const seen = new Set<string>();
  for (const r of rows) {
    const name = r.name.trim().replace(/\s+/g, " ");
    if (!name) return "Every category needs a name.";
    if (name.length > 60) return "Keep category names to 60 characters.";
    if (name.toLowerCase() === "not graded") return "“Not graded” is already a choice. Pick another name.";
    if (seen.has(name.toLowerCase())) return `Two categories are called “${name}”.`;
    seen.add(name.toLowerCase());
    if (parseWeight(r.weight) === null) return "A weight is a number from 0 to 100.";
  }
  return null;
}
