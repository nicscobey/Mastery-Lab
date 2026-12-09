// Labels and ordering for the Students tab and one student's page
// (docs/redesign-phase-4-plan.md). Pure functions, safe in client components.

/** "Today", "Yesterday", "6 days ago", or a short date after two weeks; "Not yet" without activity. Local dates. */
export function relativeDay(iso: string | null, now: Date): string {
  if (!iso) return "Not yet";
  const then = new Date(iso);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(now) - day(then)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(then);
}

/** The choices the screen offers (the database allows 1.25x to 3x in steps of 0.25). */
export const EXTRA_TIME_CHOICES = [
  { value: "", label: "None" },
  { value: "1.5", label: "1.5×" },
  { value: "2", label: "2×" },
] as const;

/** "1.5×", "2×", "1.25×"; null for none. */
export function extraTimeLabel(multiplier: number | null): string | null {
  if (multiplier === null || multiplier <= 1) return null;
  return `${Number(multiplier.toFixed(2))}×`;
}

/** "3 of 5 proficient"; "No skills yet" for an empty unit. */
export function skillsProficientLabel(proficient: number, total: number): string {
  return total === 0 ? "No skills yet" : `${proficient} of ${total} proficient`;
}

/** "7 of 10" for the last answers on a skill; "—" with none. */
export function lastAnswersLabel(correct: number, answers: number): string {
  return answers === 0 ? "—" : `${correct} of ${answers}`;
}

export type SkillStatus = "not_started" | "developing" | "proficient";

export const SKILL_STATUS_LABEL: Record<SkillStatus, string> = {
  not_started: "Not started",
  developing: "Developing",
  proficient: "Proficient",
};

/**
 * One reason in words, naming the practice it's about:
 * "Struggling in Moles practice: 7 of the last 20 right",
 * "Left 2 questions mid-question in Moles practice".
 */
export function attentionReason(reason: string, practiceTitle: string | null): string {
  if (!practiceTitle) return reason;
  if (reason.startsWith("Struggling: ")) return `Struggling in ${practiceTitle}: ${reason.slice("Struggling: ".length)}`;
  return `${reason} in ${practiceTitle}`;
}

/** Roster order: students who need attention first, then by name. */
export function rosterOrder<T extends { name: string; attention: unknown[] }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => Number(b.attention.length > 0) - Number(a.attention.length > 0) || a.name.localeCompare(b.name),
  );
}

/** The students before and after this one in a list (null at the ends). */
export function neighbors<T>(list: T[], isThis: (item: T) => boolean): { previous: T | null; next: T | null } {
  const index = list.findIndex(isThis);
  if (index < 0) return { previous: null, next: null };
  return { previous: list[index - 1] ?? null, next: list[index + 1] ?? null };
}
