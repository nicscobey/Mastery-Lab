import type { Mark } from "@/lib/grader";
import { overridden, readRubric, rowPoints, type Rubric } from "@/lib/rubric";

// The student's feedback rows from my_hand_in_feedback
// (docs/review/grader-student-view.md), read into what the page shows.

export type RubricDetail = { rubric: Rubric; setsScore: boolean; showTotal: boolean; earned: unknown; comments: unknown; /** The score that counts. */ total: number | null; outOf: number };

/** {"rubric", "sets_score", "show_total", "earned", "comments"} from the database, with the score; null without a rubric. */
export function readDetail(value: unknown, total: number | null, outOf: number): RubricDetail | null {
  const v = value as { rubric?: unknown; sets_score?: unknown; show_total?: unknown; earned?: unknown; comments?: unknown } | null;
  const rubric = v ? readRubric(v.rubric) : null;
  return v && rubric ? { rubric, setsScore: v.sets_score === true, showTotal: v.show_total !== false, earned: v.earned, comments: v.comments, total, outOf } : null;
}

/** What the student sees once their teacher shows scores (docs/review/grader-student-view.md). */
export type Feedback = {
  /** Null: feedback alone, no score. */
  total: number | null;
  points: number;
  /** How each row went, with the rubric it was graded with. */
  detail: RubricDetail | null;
  note: string;
  gradedAt: string | null;
  marks: Mark[];
};

type FeedbackRow = {
  version_id: string;
  released: boolean;
  total?: number | string | null;
  points?: number | string;
  detail?: unknown;
  note?: string;
  graded_at?: string | null;
  marks?: Mark[];
};

/** What the rubric gave, when the teacher made the score something else; else null. */
export const gaveOf = (d: RubricDetail | null) => (d?.setsScore ? overridden(d.rubric, rowPoints(d.rubric, d.earned), d.total) : null);

/** The feedback rows from my_hand_in_feedback, by version (released ones only). */
export function feedbackByVersion(rows: unknown): Map<string, Feedback> {
  const out = new Map<string, Feedback>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as FeedbackRow[]) {
    if (!r || !r.released) continue;
    const total = r.total === null || r.total === undefined ? null : Number(r.total);
    const points = Number(r.points ?? 0);
    const detail = readDetail(r.detail, total, points);
    if (total === null && !detail) continue;
    out.set(r.version_id, {
      total,
      points,
      detail,
      note: r.note ?? "",
      gradedAt: r.graded_at ?? null,
      marks: (r.marks ?? []).map((m) => ({ ...m, number: m.number ?? null, body: m.body ?? "" })),
    });
  }
  return out;
}
