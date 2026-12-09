import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Needs attention: missing and inactive (docs/redesign-phase-5-plan.md §3).
// Both come from views built on the same rules as the Grades tab
// (student_missing_work reads gradebook_cells), with Mark as helped applied.
// Call after requireTeacher(), inside <Suspense>.

export type AttentionFlag =
  | {
      kind: "missing";
      key: string;
      studentId: string;
      studentName: string;
      courseId: string;
      periodId: string;
      assignmentId: string;
      reviewId: string;
      practiceTitle: string;
      /** The student's own deadline. */
      dueAt: string;
    }
  | {
      kind: "inactive";
      key: string;
      studentId: string;
      studentName: string;
      courseId: string;
      periodId: string;
      /** Whole days without an answer while practice was open. */
      quietDays: number;
    };

/** What Mark as helped and Dismiss clear: a watch flag, a missing practice, or inactive in a period. */
export type AttentionTarget =
  | { kind: "watch"; assignmentId: string | null }
  | { kind: "missing"; assignmentId: string }
  | { kind: "inactive"; periodId: string };

export const targetOf = (flag: AttentionFlag): AttentionTarget =>
  flag.kind === "missing" ? { kind: "missing", assignmentId: flag.assignmentId } : { kind: "inactive", periodId: flag.periodId };

/** "Missing: Moles practice" (the due date is shown next to it, in the viewer's time zone); "Inactive: no practice in 9 days". */
export function flagText(flag: AttentionFlag): string {
  if (flag.kind === "missing") return `Missing: ${flag.practiceTitle}`;
  return `Inactive: no practice in ${flag.quietDays} ${flag.quietDays === 1 ? "day" : "days"}`;
}

/** Missing and inactive flags for the teacher's classes (one class with `courseId`). */
export async function getAttentionFlags(teacherId: string, courseId?: string): Promise<AttentionFlag[]> {
  await io();
  const supabase = await createClient();
  let missingQuery = supabase
    .from("student_missing_work")
    .select("assignment_id, class_id, course_id, student_id, review_id, effective_due_at")
    .eq("teacher_id", teacherId);
  let inactiveQuery = supabase
    .from("student_inactive")
    .select("class_id, course_id, student_id, quiet_since")
    .eq("teacher_id", teacherId);
  if (courseId) {
    missingQuery = missingQuery.eq("course_id", courseId);
    inactiveQuery = inactiveQuery.eq("course_id", courseId);
  }
  const [missing, inactive] = await Promise.all([missingQuery, inactiveQuery]);
  if (missing.error || inactive.error) throw new Error("Could not load who needs attention.");

  const studentIds = [...new Set([...(missing.data ?? []), ...(inactive.data ?? [])].map((r) => r.student_id as string))];
  const reviewIds = [...new Set((missing.data ?? []).map((r) => r.review_id as string))];
  const [profiles, reviews] = await Promise.all([
    studentIds.length ? supabase.from("profiles").select("id, display_name").in("id", studentIds) : none(),
    reviewIds.length ? supabase.from("reviews").select("id, title").in("id", reviewIds) : none(),
  ]);
  if (profiles.error || reviews.error) throw new Error("Could not load who needs attention.");
  const nameFor = new Map((profiles.data ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]));
  const titleFor = new Map((reviews.data ?? []).map((r: { id: string; title: string }) => [r.id, r.title]));

  const now = Date.now();
  const flags: AttentionFlag[] = [
    ...(missing.data ?? [])
      .map(
        (r): AttentionFlag => ({
          kind: "missing",
          key: `missing:${r.assignment_id}:${r.student_id}`,
          studentId: r.student_id,
          studentName: nameFor.get(r.student_id) ?? "Unknown student",
          courseId: r.course_id,
          periodId: r.class_id,
          assignmentId: r.assignment_id,
          reviewId: r.review_id,
          practiceTitle: titleFor.get(r.review_id) ?? "Practice",
          dueAt: r.effective_due_at,
        }),
      )
      // Most recently due first.
      .sort((a, b) => dueOf(b).localeCompare(dueOf(a))),
    ...(inactive.data ?? []).map(
      (r): AttentionFlag => ({
        kind: "inactive",
        key: `inactive:${r.class_id}:${r.student_id}`,
        studentId: r.student_id,
        studentName: nameFor.get(r.student_id) ?? "Unknown student",
        courseId: r.course_id,
        periodId: r.class_id,
        quietDays: Math.max(7, Math.floor((now - Date.parse(r.quiet_since)) / 86_400_000)),
      }),
    ),
  ];
  return flags;
}

/** Home's one line per class (decision 12): how many students are missing work, and how many are inactive. */
export function attentionSummary(flags: AttentionFlag[]): { courseId: string; missing: number; inactive: number }[] {
  const by = new Map<string, { missing: Set<string>; inactive: Set<string> }>();
  for (const f of flags) {
    const entry = by.get(f.courseId) ?? { missing: new Set(), inactive: new Set() };
    entry[f.kind].add(f.studentId);
    by.set(f.courseId, entry);
  }
  return [...by].map(([courseId, e]) => ({ courseId, missing: e.missing.size, inactive: e.inactive.size }));
}

/** "3 missing, 2 inactive" (counts of students). */
export function summaryText({ missing, inactive }: { missing: number; inactive: number }): string {
  return [missing > 0 && `${missing} missing`, inactive > 0 && `${inactive} inactive`].filter(Boolean).join(", ");
}

const dueOf = (f: AttentionFlag) => (f.kind === "missing" ? f.dueAt : "");

function none() {
  return Promise.resolve({ data: [] as never[], error: null });
}
