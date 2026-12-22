import { NO_FILTERS } from "@/lib/grade-filters";
import { getClassGrades } from "@/lib/grades-data";

/** How many students' class grades would read differently with these drops (category id: how many). Call after requireTeacher(). */
export async function countDropChanges(teacherId: string, courseId: string, drops: Record<string, number>): Promise<number> {
  const grades = await getClassGrades(teacherId, courseId, { period: null, unit: "all", onlyGraded: true, filters: NO_FILTERS });
  return grades?.changedBy(drops) ?? 0;
}
