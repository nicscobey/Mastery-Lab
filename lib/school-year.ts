// School years and class subjects (docs/navigation-redesign-tech.md §1.1, §1.5).
// The database stores a school year as "2026-27" and is the source of truth
// (private.normalize_school_year, private.school_year_for); these mirror it
// for forms and labels. Safe to import from client components.

/** "2026-27" from "2026-27", "26-27", "2026-2027", "2026/27", "2026–27"; null otherwise. */
export function normalizeSchoolYear(value: string | null | undefined): string | null {
  const m = /^(\d{2}|\d{4})\s*[-/–—]\s*(\d{2}|\d{4})$/.exec((value ?? "").trim());
  if (!m) return null;
  let start = Number(m[1]);
  if (m[1].length === 2) start += 2000;
  let end = Number(m[2]);
  if (m[2].length === 2) {
    end += Math.floor(start / 100) * 100;
    if (end < start) end += 100;
  }
  if (end !== start + 1 || start < 2000 || start > 2199) return null;
  return `${start}-${String(end % 100).padStart(2, "0")}`;
}

/** The school year containing a date (local time); a school year starts July 1. */
export function schoolYearFor(date: Date): string {
  const start = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** "2026-27" shown as "2026–27". */
export function formatSchoolYear(year: string | null | undefined): string {
  return (year ?? "").replace("-", "–");
}

export const SUBJECTS = [
  { id: "chemistry", label: "Chemistry" },
  { id: "biology", label: "Biology" },
  { id: "physics", label: "Physics" },
  { id: "earth-science", label: "Earth & environmental science" },
  { id: "math", label: "Math" },
  { id: "computer-science", label: "Computer science" },
  { id: "other", label: "Other" },
] as const;

export type SubjectId = (typeof SUBJECTS)[number]["id"];

export const isSubject = (value: string): value is SubjectId => SUBJECTS.some((s) => s.id === value);

export const subjectLabel = (id: string) => SUBJECTS.find((s) => s.id === id)?.label ?? "Other";
