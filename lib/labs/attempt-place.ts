import type { CurrentUser } from "@/lib/auth";
import { labPageHref, type LabInfo } from "@/lib/labs/registry";
import { labActivityPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

export type AttemptPlace = {
  /** Whose attempt it is, for a teacher. */
  studentName: string | null;
  /** The class and the lab's place in it; null for free work. */
  at: { courseId: string; activityId: string; periodId: string } | null;
  /** Back to where it was assigned: the lab's page in the class (teacher) or the assigned lab (student). Free work goes back to the lab, or My Classes. */
  back: { href: string; text: string };
};

/** Where a lab attempt's report belongs: whose it is, and what's behind its back link. */
export async function attemptPlace(user: Pick<CurrentUser, "id" | "isTeacher">, lab: Pick<LabInfo, "id" | "name">, attemptId: string, studentId: string): Promise<AttemptPlace> {
  const supabase = await createClient({ showTestStudent: true });
  const [profile, { data: link }] = await Promise.all([
    studentId && studentId !== user.id ? supabase.from("profiles").select("display_name").eq("id", studentId).maybeSingle() : null,
    supabase.from("lab_attempts").select("assignment_id, lab_assignments(activity_id, class_id, classes(course_id))").eq("id", attemptId).maybeSingle(),
  ]);
  const placed = link as unknown as {
    assignment_id: string | null;
    lab_assignments: { activity_id: string; class_id: string; classes: { course_id: string } | null } | null;
  } | null;
  const where = placed?.lab_assignments;
  const at = where?.classes ? { courseId: where.classes.course_id, activityId: where.activity_id, periodId: where.class_id } : null;
  return {
    studentName: (profile?.data?.display_name as string | undefined) ?? null,
    at,
    back: user.isTeacher
      ? at
        ? { href: labActivityPath(at.courseId, at.activityId, at.periodId), text: lab.name }
        : { href: "/classes", text: "My Classes" }
      : { href: labPageHref(lab.id, placed?.assignment_id ?? null), text: lab.name },
  };
}
