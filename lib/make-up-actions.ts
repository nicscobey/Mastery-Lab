"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import { assignTo } from "@/lib/who-assign";
import { isTime, type Started } from "@/lib/who";

// A make-up for the students who missed a test (docs/some-students-design.md
// §6): the same test again on dates of their own, or a different version in
// its place.

export type MakeUpInput = {
  courseId: string;
  /** The test they missed, in their period. */
  assignmentId: string;
  students: string[];
  /** Another assessment of the class; null: the same test. */
  versionId: string | null;
  opensAt: string | null;
  dueAt: string;
};
export type MakeUpResult = { error?: string; saved?: boolean; started?: Started[] };

export async function giveMakeUp(input: MakeUpInput, take = false): Promise<MakeUpResult> {
  await requireTeacher();
  const { courseId, assignmentId, students, versionId, opensAt, dueAt } = input ?? {};
  if (!isUuid(courseId) || !isUuid(assignmentId) || !Array.isArray(students) || students.length === 0 || students.length > 200 || !students.every(isUuid)) return { error: RELOAD };
  if ((versionId !== null && !isUuid(versionId)) || (opensAt !== null && !isTime(opensAt)) || !isTime(dueAt)) return { error: RELOAD };
  const supabase = await createClient();
  const dates = (id: string) =>
    supabase.rpc("set_dates_for_students", { p_kind: "test", p_assignment_id: id, p_students: students, p_opens_at: opensAt ?? new Date().toISOString(), p_due_at: dueAt, p_locks_at: null });
  const done = (): MakeUpResult => {
    revalidatePath(`/classes/${courseId}`, "layout");
    revalidatePath("/");
    return { saved: true };
  };

  if (versionId === null) {
    const { error } = await dates(assignmentId);
    return error ? { error: explain(error) } : done();
  }

  const { data: missed } = await supabase.from("assessment_assignments").select("class_id, assessment_id").eq("id", assignmentId).maybeSingle();
  if (!missed || missed.assessment_id === versionId) return { error: RELOAD };
  const classId = missed.class_id as string;
  // Off the one they missed first: if one of them has started it, the teacher decides.
  const change = (id: string, give: boolean, sure: boolean) => supabase.rpc("change_who_gets_it", { p_kind: "test", p_assignment_id: id, p_students: students, p_give: give, p_take: sure });
  const off = await change(assignmentId, false, take === true);
  if (off.error) return { error: explain(off.error) };
  const answer = off.data as { saved: boolean; started?: Started[] };
  if (!answer.saved) return { saved: false, started: answer.started ?? [] };

  const giveVersion = async (): Promise<string | null> => {
    const { data: there } = await supabase.from("assessment_assignments").select("id, archived_at").eq("assessment_id", versionId).eq("class_id", classId).maybeSingle();
    if (there?.archived_at) return "That version is archived in this period. Restore it there first.";
    if (there) {
      const given = await change(there.id as string, true, true);
      if (given.error) return explain(given.error);
      const dated = await dates(there.id as string);
      return dated.error ? explain(dated.error) : null;
    }
    const { error } = await assignTo(supabase, "test", versionId, classId, { who: { mode: "only", ids: students, groupId: null }, others: [] }, () =>
      supabase.rpc("assign_assessment", {
        p_assessment_id: versionId,
        p_class_id: classId,
        p_opens_at: opensAt,
        p_due_at: dueAt,
        p_grade_locks_at: null,
        p_after_lock: "closed",
        p_due_day: null,
        p_due_rule: null,
        p_settings: null,
      }),
    );
    return error ? explain(error) : null;
  };
  const problem = await giveVersion();
  if (problem) {
    // Back as they were: never left with neither.
    await change(assignmentId, true, true);
    return { error: problem };
  }
  return done();
}
