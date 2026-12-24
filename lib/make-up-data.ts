import { isUuid } from "@/lib/classes";
import type { ClassContent } from "@/lib/class-content";
import { createClient } from "@/lib/supabase/server";
import type { TestResults } from "@/lib/test-results";

// "Make-up for 3 students" on a test's results (docs/some-students-design.md §6):
// who missed it, and the class's other assessments they could take instead.
// Call after requireTeacher().

export type MakeUp = {
  students: { id: string; name: string }[];
  versions: { id: string; label: string }[];
};

/** Null when nobody missed it. */
export async function getMakeUp(content: ClassContent, results: TestResults): Promise<MakeUp | null> {
  const missing = results.rows.filter((r) => r.status === "missing" && !r.isTest && !r.removed);
  if (missing.length === 0 || !isUuid(content.course.id)) return null;
  const supabase = await createClient();
  const others = content.tests.filter((t) => t.testId !== results.test.testId && !t.archived && t.itemCount > 0);
  const [typed, points] = await Promise.all([
    supabase.from("score_changes").select("student_id").eq("activity_id", results.test.activityId).eq("kind", "set"),
    supabase.from("activities").select("id, points").in("id", others.map((t) => t.activityId)),
  ]);
  if (typed.error || points.error) throw new Error("Could not load who missed it.");
  // A score the teacher typed: they have a grade, so there's nothing to make up.
  const scored = new Set(typed.data.map((t) => t.student_id as string));
  const students = missing.filter((r) => !scored.has(r.studentId)).map((r) => ({ id: r.studentId, name: r.name }));
  if (students.length === 0) return null;
  const worth = new Map(points.data.map((a) => [a.id as string, Number(a.points)]));
  // The same unit's first, and in it the ones named like this one ("Unit 4 test, version B").
  const near = (t: (typeof others)[number]) => (t.title.toLowerCase().startsWith(results.test.title.toLowerCase()) ? 0 : t.unitId === results.test.unitId ? 1 : 2);
  const versions = [...others]
    .sort((a, b) => near(a) - near(b) || a.title.localeCompare(b.title))
    .map((t) => {
      const p = worth.get(t.activityId) ?? 0;
      return { id: t.testId, label: [t.title, `${t.itemCount} ${t.itemCount === 1 ? "question" : "questions"}`, ...(p > 0 ? [`${Number(p.toFixed(2))} ${p === 1 ? "point" : "points"}`] : [])].join(" · ") };
    });
  return { students, versions };
}
