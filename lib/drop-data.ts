import { NO_FILTERS } from "@/lib/grade-filters";
import { getClassGrades, type GradeChange } from "@/lib/grades-data";

/** How many students' class grades would read differently with this change. Call after requireTeacher(). */
export async function countGradeChanges(teacherId: string, courseId: string, change: GradeChange): Promise<number> {
  const grades = await getClassGrades(teacherId, courseId, { period: null, unit: "all", onlyGraded: true, filters: NO_FILTERS });
  return grades?.changedBy(change) ?? 0;
}
