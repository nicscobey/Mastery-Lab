// "Needs grading" on Home, a class's Overview, its Grades tab, the menu and the
// Units rows (docs/review/needs-grading.md). Pure functions; the rows come from
// lib/needs-grading-data.ts.

/** One hand-in, assessment or lab in one period, with work waiting for a score. */
export type ToGradeRow = {
  courseId: string;
  courseName: string;
  periodId: string;
  period: string;
  /** One of the three: a hand-in, an assessment with answers to grade, or a lab (its id in lib/labs/registry.ts) with proofs to read. */
  handInId: string | null;
  assessmentId: string | null;
  labId: string | null;
  activityId: string;
  title: string;
  waiting: number;
  /** Papers the teacher has: their scores are typed in Grades. An item with files too has a row for each. */
  papers?: boolean;
  late: number;
  /** Graded before, then handed in again. */
  again: number;
  oldestAt: string;
  /** When each one waiting was handed in, newest first. */
  handedInAt: string[];
};

export type ToGradeItem = {
  key: string;
  courseId: string;
  courseName: string;
  handInId: string | null;
  assessmentId: string | null;
  labId: string | null;
  title: string;
  late: number;
  again: number;
  oldestAt: string;
  handedInAt: string[];
  waiting: number;
  /** How many of them are papers. */
  papers: number;
  periods: { id: string; label: string; waiting: number; papers: number }[];
};

/** One entry per item, the one waiting longest first; its periods in order. */
export function toGradeItems(rows: ToGradeRow[]): ToGradeItem[] {
  const items = new Map<string, ToGradeItem>();
  for (const r of rows) {
    const item = items.get(r.activityId) ?? {
      key: r.activityId,
      courseId: r.courseId,
      courseName: r.courseName,
      handInId: r.handInId,
      assessmentId: r.assessmentId,
      labId: r.labId,
      title: r.title,
      late: 0,
      again: 0,
      oldestAt: r.oldestAt,
      handedInAt: [],
      waiting: 0,
      papers: 0,
      periods: [],
    };
    item.late += r.late;
    item.again += r.again;
    item.waiting += r.waiting;
    item.handedInAt.push(...r.handedInAt);
    if (Date.parse(r.oldestAt) < Date.parse(item.oldestAt)) item.oldestAt = r.oldestAt;
    const papers = r.papers ? r.waiting : 0;
    item.papers += papers;
    const period = item.periods.find((p) => p.id === r.periodId);
    if (period) {
      period.waiting += r.waiting;
      period.papers += papers;
    } else item.periods.push({ id: r.periodId, label: r.period, waiting: r.waiting, papers });
    items.set(r.activityId, item);
  }
  return [...items.values()]
    .map((i) => ({ ...i, periods: i.periods.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })), handedInAt: i.handedInAt.sort((a, b) => Date.parse(b) - Date.parse(a)) }))
    .sort((a, b) => Date.parse(a.oldestAt) - Date.parse(b.oldestAt) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
}

export const waitingIn = (rows: ToGradeRow[]) => rows.reduce((n, r) => n + r.waiting, 0);

/** How many wait in each class, or for each item of a class. Only those with some. */
export function waitingBy(rows: ToGradeRow[], key: "courseId" | "activityId"): Record<string, number> {
  const by: Record<string, number> = {};
  for (const r of rows) by[r[key]] = (by[r[key]] ?? 0) + r.waiting;
  return by;
}
