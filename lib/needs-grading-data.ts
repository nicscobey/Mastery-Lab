import { cache } from "react";
import { io } from "next/cache";
import { getLab } from "@/lib/labs/registry";
import type { ToGradeRow } from "@/lib/needs-grading";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in teacher's work to grade, in every class. One request per page,
 * shared by the menu, the tabs and the list. Null when it can't be read: the
 * counts are then left out, and the list says so, instead of the page failing.
 */
export const getWorkToGrade = cache(async (): Promise<ToGradeRow[] | null> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("work_to_grade");
  if (error) {
    console.error("work_to_grade failed", error.code);
    return null;
  }
  return ((data ?? []) as Record<string, unknown>[]).map((r) => {
    // Neither a hand-in nor an assessment: a lab, whose title comes as its id.
    const labId = r.hand_in_id || r.assessment_id ? null : (r.title as string);
    return {
    courseId: r.course_id as string,
    courseName: r.course_name as string,
    periodId: r.class_id as string,
    period: r.period as string,
    handInId: (r.hand_in_id as string | null) ?? null,
    assessmentId: (r.assessment_id as string | null) ?? null,
    activityId: r.activity_id as string,
    labId,
    title: (labId && getLab(labId)?.name) || (r.title as string),
    waiting: Number(r.waiting),
    papers: r.papers === true,
    late: Number(r.late),
    again: Number(r.again),
    oldestAt: r.oldest_at as string,
    handedInAt: ((r.handed_in_at as string[] | null) ?? []).filter(Boolean),
    };
  });
});
