// The last step of assigning (docs/safer-assign-design.md): the button says
// exactly what it will do, a missing due date is pointed out, and work that
// opens right away asks first. Used by app/ui/assign-button.tsx for practice,
// assessments, labs, videos and hand-ins. Times are read in the browser's
// zone, like the date fields.

export type AssignRow = {
  /** The period: "Period 3". */
  label: string;
  /** When it opens; null: when it's assigned. */
  opensAt: string | null;
  dueAt: string | null;
};

/** "Periods 3 and 5", "Period 2", "Day A and Day B", "7 periods". */
export function periodNames(labels: string[]): string {
  if (labels.length === 0) return "no periods";
  if (labels.length === 1) return labels[0];
  if (labels.length > 4) return `${labels.length} periods`;
  const numbers = labels.map((l) => /^Period (\S+)$/.exec(l)?.[1]);
  const list = (parts: string[]) => (parts.length === 2 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
  return numbers.every(Boolean) ? `Periods ${list(numbers as string[])}` : list(labels);
}

const day = (iso: string, zone?: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric" });

export type AssignWords = {
  /** "Open to Periods 3 and 5 now", "Open to Period 2 on Thu, Dec 10", "Assign to Periods 2 and 3" (different days). */
  button: string;
  /** What to ask first, when any of them opens right away; null: nothing to ask. */
  ask: { message: string; action: string } | null;
  /** The periods with no due date, in a sentence; null when all have one. */
  missingDue: string | null;
};

/** The words for these periods. `unitHidden`: students can't see its unit yet. `students`: how many get it, when that isn't everyone. */
export function assignWords(rows: AssignRow[], now: number, { unitHidden = false, zone, students = null }: { unitHidden?: boolean; zone?: string; students?: number | null } = {}): AssignWords {
  const names =
    students === null ? periodNames(rows.map((r) => r.label)) : `${students} ${students === 1 ? "student" : "students"} in ${rows.length === 1 ? rows[0].label : `${rows.length} periods`}`;
  if (rows.length === 0) return { button: "Choose periods", ask: null, missingDue: null };
  const opening = rows.filter((r) => !r.opensAt || Date.parse(r.opensAt) <= now);
  const days = [...new Set(rows.map((r) => (r.opensAt ? day(r.opensAt, zone) : "")))];
  const button =
    opening.length === rows.length ? `Open to ${names} now` : opening.length === 0 && days.length === 1 ? `Open to ${names} on ${days[0]}` : `Assign to ${names}`;

  const undated = rows.filter((r) => !r.dueAt);
  const missingDue = undated.length === 0 ? null : undated.length === rows.length ? "No due date is set." : `No due date is set for ${periodNames(undated.map((r) => r.label))}.`;

  if (opening.length === 0) return { button, ask: null, missingDue };
  const starts = unitHidden
    ? "Its unit is hidden, so students see it once you show the unit."
    : opening.length === rows.length
      ? "Students can start right away."
      : `Students in ${periodNames(opening.map((r) => r.label))} can start right away.`;
  return {
    button,
    ask: { message: [`${button}?`, starts, missingDue].filter(Boolean).join(" "), action: opening.length === rows.length ? "Open now" : "Assign" },
    missingDue,
  };
}

/**
 * Showing or hiding an item goes period by period, and one can refuse: which
 * periods it did, and which it didn't and why. Null when none refused.
 */
export function periodByPeriod(done: "Hidden from" | "Shown to", labels: string[], refused: { label: string; why: string }[]): string | null {
  if (refused.length === 0) return null;
  const reasons = [...new Set(refused.map((r) => r.why))];
  const went = labels.filter((l) => !refused.some((r) => r.label === l));
  if (went.length === 0 && reasons.length === 1) return reasons[0];
  const not = done === "Hidden from" ? "Still shown to" : "Not shown to";
  return [
    ...(went.length ? [`${done} ${periodNames(went)}.`] : []),
    ...reasons.map((why) => `${not} ${periodNames(refused.filter((r) => r.why === why).map((r) => r.label))}: ${why}`),
  ].join(" ");
}
