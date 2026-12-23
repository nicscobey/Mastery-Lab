import type { ClassGrades } from "@/lib/grades-data";
import type { GradeCell } from "@/lib/grades";

// The Grades page's filters (docs/class-grade-design.md, "Filters"). They
// live in the address, so the page, a reload and Export CSV agree. Students
// and items are ids there, never names. Filters only hide rows and columns:
// every grade and average is worked out before them. Pure functions.

export type StatusFilter = "missing" | "late" | "to_grade" | "not_shared" | "graded" | "in_progress" | "not_started" | "excused";
export type KindFilter = "practice" | "lab" | "quiz" | "test" | "video" | "handin";

export const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "missing", label: "Missing" },
  { id: "late", label: "Late" },
  { id: "to_grade", label: "Needs grading" },
  { id: "not_shared", label: "Score not shared yet" },
  { id: "graded", label: "Graded" },
  { id: "in_progress", label: "In progress" },
  { id: "not_started", label: "Not started" },
  { id: "excused", label: "Excused" },
];
export const KIND_FILTERS: { id: KindFilter; label: string }[] = [
  { id: "practice", label: "Practice" },
  { id: "lab", label: "Labs" },
  { id: "quiz", label: "Quizzes" },
  { id: "test", label: "Tests" },
  { id: "video", label: "Videos" },
  { id: "handin", label: "Hand-ins" },
];

export type GradeFilters = {
  students: string[];
  items: string[];
  status: StatusFilter[];
  kind: KindFilter[];
  category: string[];
  /** Instants: the first day's start and the last day's end, where the teacher is. */
  dueFrom: string | null;
  dueTo: string | null;
};
export const NO_FILTERS: GradeFilters = { students: [], items: [], status: [], kind: [], category: [], dueFrom: null, dueTo: null };

type Query = Record<string, string | string[] | undefined>;
const LIST_KEYS = ["students", "items", "status", "kind", "category"] as const;

export function readGradeFilters(query: Query): GradeFilters {
  const text = (key: string) => (typeof query[key] === "string" ? (query[key] as string) : "");
  const list = (key: string) => [...new Set(text(key).split(",").filter(Boolean))].slice(0, 100);
  const date = (key: string) => {
    const at = Date.parse(text(key));
    return Number.isNaN(at) ? null : new Date(at).toISOString();
  };
  return {
    students: list("students"),
    items: list("items"),
    status: STATUS_FILTERS.map((s) => s.id).filter((id) => list("status").includes(id)),
    kind: KIND_FILTERS.map((k) => k.id).filter((id) => list("kind").includes(id)),
    category: list("category"),
    dueFrom: date("dueFrom"),
    dueTo: date("dueTo"),
  };
}

/** For the address: only what's on. */
export function filtersQuery(f: GradeFilters): Record<string, string | null> {
  return {
    ...Object.fromEntries(LIST_KEYS.map((k) => [k, f[k].length > 0 ? f[k].join(",") : null])),
    dueFrom: f.dueFrom,
    dueTo: f.dueTo,
  };
}

/** How many choices are on (the due dates are one). */
export const filterCount = (f: GradeFilters) => LIST_KEYS.reduce((n, k) => n + f[k].length, 0) + (f.dueFrom || f.dueTo ? 1 : 0);

/** Whether a cell is in a status. One can be in several: late and waiting to be graded. */
export function hasStatus(cell: GradeCell | null, status: StatusFilter): boolean {
  if (!cell) return false;
  const s = cell.status;
  // Excused work is only that: its kept score is neither late nor waiting to be shared.
  if (s === "excused") return status === "excused";
  switch (status) {
    case "late":
      return s === "late" || s === "late_score_pending" || cell.latePct !== null || (cell.lateDeduction ?? 0) > 0;
    case "to_grade":
      return s === "score_pending" || s === "late_score_pending" || cell.toGrade === true;
    case "not_shared":
      return cell.unshared === true;
    case "graded":
      return s === "graded" || s === "late" || s === "submitted" || s === "handed_in" || s === "complete" || s === "proficient";
    default:
      return s === status;
  }
}

/**
 * "Group by period" off: every student in one list by name, with the
 * all-periods average (or the one period's, when only one has students). Each
 * row keeps its period, and its numbers.
 */
export function oneList<T extends Pick<ClassGrades, "groups" | "averages">>(grades: T): T {
  if (grades.groups.length === 0) return grades;
  const rows = grades.groups.flatMap((g) => g.rows).sort((a, b) => Number(a.isTest ?? false) - Number(b.isTest ?? false) || a.name.localeCompare(b.name) || a.periodLabel.localeCompare(b.periodLabel));
  return { ...grades, groups: [{ period: null, rows }], averages: grades.averages.slice(-1) };
}

type Shown = Pick<ClassGrades, "columns" | "extraCredit" | "groups" | "averages">;

/**
 * Hides what doesn't match. Within one filter any choice matches ("Missing or
 * Late"); different filters must all match. Status keeps the students, and
 * then the items, with at least one matching cell among what's left. An id
 * that isn't in this view (a student in another period) is ignored.
 */
export function applyFilters<T extends Shown>(grades: T, asked: GradeFilters): { grades: T; filters: GradeFilters } {
  const studentIds = new Set(grades.groups.flatMap((g) => g.rows.map((r) => r.studentId)));
  const itemIds = new Set(grades.columns.map((c) => c.activityId));
  const categoryIds = new Set([...grades.columns.map((c) => c.categoryId), ...grades.extraCredit.map((x) => x.categoryId)]);
  const filters: GradeFilters = {
    ...asked,
    students: asked.students.filter((id) => studentIds.has(id)),
    items: asked.items.filter((id) => itemIds.has(id)),
    category: asked.category.filter((id) => categoryIds.has(id)),
  };
  if (filterCount(filters) === 0) return { grades, filters };

  const from = filters.dueFrom ? Date.parse(filters.dueFrom) : -Infinity;
  const to = filters.dueTo ? Date.parse(filters.dueTo) : Infinity;
  const byDue = filters.dueFrom !== null || filters.dueTo !== null;
  let shown = grades.columns.flatMap((c, i) => {
    const kind: KindFilter = c.kind === "test" ? (c.testKind ?? "test") : c.kind;
    const ok =
      (filters.items.length === 0 || filters.items.includes(c.activityId)) &&
      (filters.kind.length === 0 || filters.kind.includes(kind)) &&
      (filters.category.length === 0 || (c.categoryId !== null && filters.category.includes(c.categoryId))) &&
      (!byDue || c.dueDates.some((d) => Date.parse(d) >= from && Date.parse(d) <= to));
    return ok ? [i] : [];
  });
  const matches = (cell: GradeCell | null) => filters.status.some((s) => hasStatus(cell, s));
  const keepRow = (r: ClassGrades["groups"][number]["rows"][number]) =>
    (filters.students.length === 0 || filters.students.includes(r.studentId)) &&
    (filters.status.length === 0 || shown.some((i) => matches(r.cells[i])));
  const kept = grades.groups.map((g) => ({ ...g, rows: g.rows.filter(keepRow) }));
  if (filters.status.length > 0) shown = shown.filter((i) => kept.some((g) => g.rows.some((r) => matches(r.cells[i]))));

  // Extra credit for stars isn't a kind, has no status or due date here, and isn't in the item list.
  const extraShown = grades.extraCredit.flatMap((x, i) =>
    filters.items.length === 0 && filters.kind.length === 0 && filters.status.length === 0 && !byDue &&
    (filters.category.length === 0 || filters.category.includes(x.categoryId))
      ? [i]
      : [],
  );
  const groups = kept.flatMap((g, gi) =>
    g.rows.length === 0
      ? []
      : [{ gi, group: { ...g, rows: g.rows.map((r) => ({ ...r, cells: shown.map((i) => r.cells[i]), extra: extraShown.map((i) => r.extra[i]) })) } }],
  );
  const averages = [
    ...groups.map(({ gi }) => grades.averages[gi]),
    ...grades.averages.slice(grades.groups.length), // All periods
  ].map((a) => ({ ...a, columns: shown.map((i) => a.columns[i]) }));
  return {
    grades: {
      ...grades,
      columns: shown.map((i) => grades.columns[i]),
      extraCredit: extraShown.map((i) => grades.extraCredit[i]),
      groups: groups.map((g) => g.group),
      averages,
    },
    filters,
  };
}
