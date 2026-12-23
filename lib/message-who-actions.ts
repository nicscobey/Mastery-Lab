"use server";

import { requireTeacher } from "@/lib/auth";
import { cellGrade } from "@/lib/class-grade";
import { isUuid } from "@/lib/classes";
import { hasStatus, NO_FILTERS } from "@/lib/grade-filters";
import { isMissing } from "@/lib/grades";
import { getClassGrades } from "@/lib/grades-data";
import type { ItemStudent } from "@/lib/message-who";
import { getStudentEmails } from "@/lib/student-emails";
import { noScore, typedScore } from "@/lib/score-changes";
import { toTerm, type Term } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

/** Everyone given an item, in one period or all of them, for "Message students who…". Only for the class's teacher. */
export async function itemStudents(
  courseId: string,
  activityId: string,
  periodId: string | null,
  semester: Term | null,
): Promise<{ students: ItemStudent[]; teacherEmail: string | null } | { error: string }> {
  const user = await requireTeacher();
  const gone = { error: "Couldn't load the students. Reload the page and try again." };
  if (!isUuid(courseId) || !isUuid(activityId) || (periodId !== null && !isUuid(periodId))) return gone;
  const grades = await getClassGrades(user.id, courseId, { period: periodId, unit: "all", onlyGraded: false, semester: toTerm(semester === null ? null : String(semester)), filters: NO_FILTERS });
  const i = grades?.columns.findIndex((c) => c.activityId === activityId) ?? -1;
  if (!grades || i < 0) return gone;
  const rows = [...new Map(grades.groups.flatMap((g) => g.rows).map((r) => [r.studentId, r] as const)).values()].filter((r) => r.cells[i] !== null);
  const emails = await getStudentEmails(await createClient(), rows.map((r) => r.studentId));
  return {
    teacherEmail: user.email ?? null,
    students: rows
      .map((r) => {
        const cell = r.cells[i]!;
        const none = noScore(cell.status) && typedScore(cell.status, cell.change) === null;
        return { name: r.name, email: emails.get(r.studentId) ?? null, missing: isMissing(cell), notStarted: hasStatus(cell, "not_started"), score: none ? null : cellGrade(cell) };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
