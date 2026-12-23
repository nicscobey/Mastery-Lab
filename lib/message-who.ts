// "Message students who…" on an item's menu in Grades
// (docs/class-grade-design.md, "An item's menu"). Pure functions.

export type Who = "missing" | "not_started" | "below" | "above";

export type ItemStudent = {
  name: string;
  email: string | null;
  missing: boolean;
  notStarted: boolean;
  /** Percent; null without a score. Missing work isn't a score here, even where it counts as 0. */
  score: number | null;
};

/** The students it fits. `percent`: for "below" and "above"; nobody until it's a number. */
export function studentsWho(students: ItemStudent[], who: Who, percent: number | null): ItemStudent[] {
  if (who === "missing") return students.filter((s) => s.missing);
  if (who === "not_started") return students.filter((s) => s.notStarted);
  if (percent === null) return [];
  return students.filter((s) => s.score !== null && (who === "below" ? s.score < percent : s.score > percent));
}

/** A typed percent, or null when it isn't one. */
export function readPercent(text: string): number | null {
  const n = Number(text);
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 200 ? n : null;
}
