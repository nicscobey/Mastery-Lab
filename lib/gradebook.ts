// Gradebook categories and course defaults (docs/one-page-builder-design.md
// §9): the shapes the Class settings page works with, and the small rules it
// shows. The database checks everything again (migration 20261221120000).

export type DefaultsKind = "assessment" | "practice" | "lab";
export const DEFAULTS_KINDS: DefaultsKind[] = ["assessment", "practice", "lab"];

/** Tab labels: what teachers call each kind (docs/navigation-redesign.md). */
export const KIND_LABELS: Record<DefaultsKind, string> = { assessment: "Assessments", practice: "Practice", lab: "Labs" };
export const KIND_SINGULAR: Record<DefaultsKind, [string, string]> = {
  assessment: ["draft assessment", "draft assessments"],
  practice: ["draft practice", "draft practices"],
  lab: ["draft lab", "draft labs"],
};

export type GradebookCategory = { id: string; name: string; weight: number; items: number };

export type ResultsRelease = "on_submit" | "after_close" | "manual";
export type AssessmentDefaults = {
  category_id: string | null;
  time_limit_minutes: number;
  shuffle_questions: boolean;
  shuffle_choices: boolean;
  reference_sheet_ids: string[];
  results_release: ResultsRelease;
  show_answers: boolean;
  /** "Lock after N wrong codes": null = off. */
  code_lock_after: number | null;
  attempt_counts: "highest" | "latest";
};
export type PracticeDefaults = { category_id: string | null; reference_sheet_ids: string[] };
export type LabDefaults = { category_id: string | null; lab_grading: "score" | "completion" };
export type CourseDefaults = { assessment: AssessmentDefaults; practice: PracticeDefaults; lab: LabDefaults };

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
