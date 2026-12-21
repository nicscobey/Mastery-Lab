import type { Mark } from "@/lib/grader";

// The student's feedback rows from my_hand_in_feedback
// (docs/review/grader-student-view.md), read into what the page shows.

/** What the student sees once their teacher shows scores (docs/review/grader-student-view.md). */
export type Feedback = {
  total: number;
  points: number;
  rubric: { title: string; points: number; earned: number | null }[];
  note: string;
  gradedAt: string | null;
  marks: Mark[];
};

type FeedbackRow = {
  version_id: string;
  released: boolean;
  total?: number | string | null;
  points?: number | string;
  rubric?: { title: string; points: number | string; earned: number | string | null }[];
  note?: string;
  graded_at?: string | null;
  marks?: Mark[];
};

/** The feedback rows from my_hand_in_feedback, by version (released ones only). */
export function feedbackByVersion(rows: unknown): Map<string, Feedback> {
  const out = new Map<string, Feedback>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as FeedbackRow[]) {
    if (!r || !r.released || r.total === null || r.total === undefined) continue;
    out.set(r.version_id, {
      total: Number(r.total),
      points: Number(r.points ?? 0),
      rubric: (r.rubric ?? []).map((x) => ({
        title: String(x.title ?? ""),
        points: Number(x.points ?? 0),
        earned: x.earned === null || x.earned === undefined ? null : Number(x.earned),
      })),
      note: r.note ?? "",
      gradedAt: r.graded_at ?? null,
      marks: (r.marks ?? []).map((m) => ({ ...m, number: m.number ?? null, body: m.body ?? "" })),
    });
  }
  return out;
}
