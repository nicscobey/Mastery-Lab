// What the class form's name, subject and school year fields show
// (app/ui/course-forms.tsx). React resets a form after its action runs, and a
// <select> only reads defaultValue when it mounts, so the fields are keyed by
// the values they should show: after a save, the saved values; after an
// error, what was typed; otherwise the class as loaded. A new key remounts
// them with those values. Safe to import from client components.

/** All year, or one semester only. */
export type Runs = "year" | "s1" | "s2";
export const RUNS: [Runs, string][] = [
  ["year", "All year"],
  ["s1", "Semester 1 only"],
  ["s2", "Semester 2 only"],
];
export const toRuns = (v: unknown): Runs => (v === "s1" || v === "s2" ? v : "year");

export type CourseValues = { name: string; subject: string; schoolYear: string; runs?: Runs };

export function courseFormDefaults(
  returned: CourseValues | undefined,
  fallback: CourseValues,
): { key: string; values: CourseValues } {
  const values = returned ?? fallback;
  return { key: JSON.stringify([values.name, values.subject, values.schoolYear, values.runs ?? "year"]), values };
}
