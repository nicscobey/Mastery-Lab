import { io } from "next/cache";
import { targetOf } from "@/lib/home-items";
import { getLab } from "@/lib/labs/registry";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// Needs attention: missing and inactive (docs/redesign-phase-5-plan.md §3;
// labs: docs/redesign-phase-7-plan.md §3, decision 6; tests:
// docs/redesign-phase-8-plan.md).
// Both come from views built on the same rules as the Grades tab
// (student_missing_work reads gradebook_cells), with Dismiss applied.
// Call after requireTeacher(), inside <Suspense>.

export { targetOf };

export type AttentionFlag =
  | {
      kind: "missing";
      key: string;
      studentId: string;
      studentName: string;
      courseId: string;
      periodId: string;
      /** A missing graded practice or lab. */
      work:
        | { kind: "practice"; assignmentId: string; reviewId: string }
        | { kind: "lab"; labAssignmentId: string; activityId: string; labId: string }
        | { kind: "test"; periodTestId: string; testId: string }
        | { kind: "handin"; handInAssignmentId: string; handInId: string };
      /** The practice's title or the lab's name. */
      title: string;
      /** The student's own deadline. */
      dueAt: string;
      /** Handed in after the deadline (lab MVP decision 4): "Late: review grade", not "Missing". */
      late: boolean;
      /**
       * 8c: a test the teacher paused, still paused after the student's close
       * time: "Paused: resume or submit". It goes once they resume or submit
       * (Dismiss doesn't clear it); a day after the close the timer
       * submits it.
       */
      paused: boolean;
    }
  | {
      kind: "inactive";
      key: string;
      studentId: string;
      studentName: string;
      courseId: string;
      periodId: string;
      /** Whole days without work (an answer or a lab save) while work was open. */
      quietDays: number;
      /** When the 7 days were up. */
      since: string;
    };

/** What Dismiss clears: a watch flag, a missing practice or lab, or inactive in a period. */
export type AttentionTarget =
  | { kind: "watch"; assignmentId: string | null }
  | { kind: "missing"; assignmentId: string }
  | { kind: "missing_lab"; labAssignmentId: string }
  | { kind: "missing_test"; periodTestId: string }
  | { kind: "missing_handin"; handInAssignmentId: string }
  | { kind: "inactive"; periodId: string };

/**
 * "Missing: Moles practice" (the due date is shown next to it, in the viewer's time zone);
 * "Late: review grade for Moles practice"; "Inactive: no work in 9 days".
 */
export function flagText(flag: AttentionFlag): string {
  if (flag.kind === "missing" && flag.paused) return `Paused: resume or submit ${flag.title}`;
  if (flag.kind === "missing" && flag.work.kind === "handin") return flag.late ? `Handed in late: ${flag.title}` : `Missing: ${flag.title}`;
  if (flag.kind === "missing") return flag.late ? `Late: review grade for ${flag.title}` : `Missing: ${flag.title}`;
  return `Inactive: no work in ${flag.quietDays} ${flag.quietDays === 1 ? "day" : "days"}`;
}

/** How many students are missing this assessment, or paused past its close: what getAttentionFlags has about it, without the rest of the class's work. */
export async function countMissingTest(courseId: string, activityId: string): Promise<number> {
  await io();
  const supabase = await createClient();
  const { data, error } = await allRows(() =>
    supabase.from("student_missing_work").select("class_id, student_id").eq("course_id", courseId).eq("activity_id", activityId).eq("kind", "test").order("class_id").order("student_id"),
  );
  if (error) throw new Error("Could not load who needs attention.");
  return new Set((data ?? []).map((r) => r.student_id as string)).size;
}

/** Missing and inactive flags for one teacher's classes (one class with `courseId`), or (null) every class they teach or help with; only one student's with `studentId`. */
export async function getAttentionFlags(teacherId: string | null, courseId?: string, studentId?: string): Promise<AttentionFlag[]> {
  await io();
  const supabase = await createClient();
  const theirs = studentId ? { student_id: studentId } : {};
  const missingQuery = () => {
    const rows = supabase
      .from("student_missing_work")
      .select("kind, assignment_id, lab_assignment_id, assessment_assignment_id, hand_in_assignment_id, activity_id, class_id, course_id, student_id, review_id, effective_due_at, late, paused")
      .match(theirs);
    const mine = teacherId ? rows.eq("teacher_id", teacherId) : rows;
    return (courseId ? mine.eq("course_id", courseId) : mine).order("activity_id").order("class_id").order("student_id");
  };
  const inactiveQuery = () => {
    const rows = supabase
      .from("student_inactive")
      .select("class_id, course_id, student_id, quiet_since")
      .match(theirs);
    const mine = teacherId ? rows.eq("teacher_id", teacherId) : rows;
    return (courseId ? mine.eq("course_id", courseId) : mine).order("class_id").order("student_id");
  };
  const [missing, inactive] = await Promise.all([allRows(missingQuery), allRows(inactiveQuery)]);
  if (missing.error || inactive.error) throw new Error("Could not load who needs attention.");

  const studentIds = [...new Set([...(missing.data ?? []), ...(inactive.data ?? [])].map((r) => r.student_id as string))];
  const reviewIds = [...new Set((missing.data ?? []).filter((r) => r.review_id).map((r) => r.review_id as string))];
  const labActivityIds = [...new Set((missing.data ?? []).filter((r) => r.kind === "lab").map((r) => r.activity_id as string))];
  const testActivityIds = [...new Set((missing.data ?? []).filter((r) => r.kind === "test").map((r) => r.activity_id as string))];
  const handInActivityIds = [...new Set((missing.data ?? []).filter((r) => r.kind === "handin").map((r) => r.activity_id as string))];
  const [profiles, reviews, labActivities, testActivities, handInActivities] = await Promise.all([
    rowsFor(studentIds, (ids) => supabase.from("profiles").select("id, display_name").in("id", ids).order("id")),
    rowsFor(reviewIds, (ids) => supabase.from("reviews").select("id, title").in("id", ids).order("id")),
    labActivityIds.length ? supabase.from("activities").select("id, lab_id").in("id", labActivityIds) : none(),
    testActivityIds.length
      ? supabase.from("activities").select("id, assessment_id, assessments(title)").in("id", testActivityIds)
      : none(),
    handInActivityIds.length
      ? supabase.from("activities").select("id, hand_in_id, hand_ins(title)").in("id", handInActivityIds)
      : none(),
  ]);
  if (profiles.error || reviews.error || labActivities.error || testActivities.error || handInActivities.error) {
    throw new Error("Could not load who needs attention.");
  }
  const handInOf = new Map(
    ((handInActivities.data ?? []) as { id: string; hand_in_id: string; hand_ins: { title: string } | { title: string }[] | null }[]).map((a) => [
      a.id,
      { handInId: a.hand_in_id, title: (Array.isArray(a.hand_ins) ? a.hand_ins[0]?.title : a.hand_ins?.title) ?? "Hand-in" },
    ]),
  );
  const testOf = new Map(
    ((testActivities.data ?? []) as { id: string; assessment_id: string; assessments: { title: string } | { title: string }[] | null }[]).map((a) => [
      a.id,
      { testId: a.assessment_id, title: (Array.isArray(a.assessments) ? a.assessments[0]?.title : a.assessments?.title) ?? "Test" },
    ]),
  );
  const labOf = new Map((labActivities.data ?? []).map((a: { id: string; lab_id: string }) => [a.id, a.lab_id]));
  const nameFor = new Map((profiles.data ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]));
  const titleFor = new Map((reviews.data ?? []).map((r: { id: string; title: string }) => [r.id, r.title]));

  const now = Date.now();
  const flags: AttentionFlag[] = [
    ...(missing.data ?? [])
      .map((r): AttentionFlag => {
        const base = {
          kind: "missing" as const,
          studentId: r.student_id,
          studentName: nameFor.get(r.student_id) ?? "Unknown student",
          courseId: r.course_id,
          periodId: r.class_id,
          dueAt: r.effective_due_at,
          late: r.late === true,
          paused: r.paused === true,
        };
        if (r.kind === "test") {
          const t = testOf.get(r.activity_id);
          return {
            ...base,
            key: `${r.paused ? "paused-test" : "missing-test"}:${r.assessment_assignment_id}:${r.student_id}`,
            work: { kind: "test", periodTestId: r.assessment_assignment_id, testId: t?.testId ?? "" },
            title: t?.title ?? "Test",
          };
        }
        if (r.kind === "handin") {
          const h = handInOf.get(r.activity_id);
          return {
            ...base,
            key: `missing-handin:${r.hand_in_assignment_id}:${r.student_id}`,
            work: { kind: "handin", handInAssignmentId: r.hand_in_assignment_id, handInId: h?.handInId ?? "" },
            title: h?.title ?? "Hand-in",
          };
        }
        if (r.kind === "lab") {
          const labId = labOf.get(r.activity_id) ?? "";
          return {
            ...base,
            key: `missing-lab:${r.lab_assignment_id}:${r.student_id}`,
            work: { kind: "lab", labAssignmentId: r.lab_assignment_id, activityId: r.activity_id, labId },
            title: getLab(labId)?.name ?? "Lab",
          };
        }
        return {
          ...base,
          key: `missing:${r.assignment_id}:${r.student_id}`,
          work: { kind: "practice", assignmentId: r.assignment_id, reviewId: r.review_id },
          title: titleFor.get(r.review_id) ?? "Practice",
        };
      })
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
        since: new Date(Date.parse(r.quiet_since) + 7 * 86_400_000).toISOString(),
      }),
    ),
  ];
  return flags;
}

type Summary = { courseId: string; missing: number; late: number; inactive: number; paused: number };

/** Home's one line per class (decision 12): how many students are missing work, have late work to review, and are inactive. */
export function attentionSummary(flags: AttentionFlag[]): Summary[] {
  const by = new Map<string, { missing: Set<string>; late: Set<string>; inactive: Set<string>; paused: Set<string> }>();
  for (const f of flags) {
    const entry = by.get(f.courseId) ?? { missing: new Set(), late: new Set(), inactive: new Set(), paused: new Set() };
    entry[f.kind === "missing" && f.paused ? "paused" : f.kind === "missing" && f.late ? "late" : f.kind].add(f.studentId);
    by.set(f.courseId, entry);
  }
  return [...by].map(([courseId, e]) => ({
    courseId,
    missing: e.missing.size,
    late: e.late.size,
    inactive: e.inactive.size,
    paused: e.paused.size,
  }));
}

/** "1 paused, 3 missing, 1 late, 2 inactive" (counts of students). */
export function summaryText({ missing, late, inactive, paused = 0 }: Omit<Summary, "courseId" | "paused"> & { paused?: number }): string {
  return [
    paused > 0 && `${paused} paused`,
    missing > 0 && `${missing} missing`,
    late > 0 && `${late} late`,
    inactive > 0 && `${inactive} inactive`,
  ]
    .filter(Boolean)
    .join(", ");
}

const dueOf = (f: AttentionFlag) => (f.kind === "missing" ? f.dueAt : "");

function none() {
  return Promise.resolve({ data: [] as never[], error: null });
}
