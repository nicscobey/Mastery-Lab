import { localSupabase } from "./local-supabase.mjs";
import { seedFamily, type Family } from "./family-seed";

// A family (e2e/family-seed.ts) with work that's past due, for the words the
// student's and observer's pages use. LOCAL database only.
//   - "Full credit practice": every answer right by the due time (100%), then
//     two wrong, so its score now is lower; no final grades yet;
//   - "Half done practice": three answers by the due time, so part credit;
//   - a titration lab nobody started.

export type FullCredit = Family & { courseId: string };

export async function seedFullCredit(label: string): Promise<FullCredit> {
  const f = await seedFamily(label, true);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAssignment, createObjective, createPublishedReview, practice } = await import("../supabase/tests/lib/fixtures.mjs");
  const { withTriggersOff } = await import("./triggers-off.mjs");
  const s = await Session.open(`e2e-full-credit-${label}`);
  try {
    const [{ course_id: courseId, class_id: classId, teacher_id: teacher }] = await s.owner(
      `select c.course_id, c.id as class_id, co.teacher_id from public.classes c join public.courses co on co.id = c.course_id where co.name = $1`,
      [f.courseName],
    );
    const skill = await createObjective(s, teacher, 10, "Naming compounds", courseId);
    const make = async (title: string) => createAssignment(s, teacher, { reviewId: await createPublishedReview(s, teacher, [skill.objectiveId], title, courseId), classId });
    const full = await make("Full credit practice");
    const half = await make("Half done practice");
    const [{ id: activity }] = await s.as(teacher, "select public.add_lab_activity($1, null, 'titration') as id", [courseId]);
    const [{ id: lab }] = await s.as(
      teacher,
      "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id",
      [activity, classId],
    );
    await practice(s, f.student.id, full, 10);
    await practice(s, f.student.id, full, 2, false);
    await practice(s, f.student.id, half, 3);
    // Due a moment ago: the app only moves a deadline later, so its checks are skipped here.
    await withTriggersOff(s, ["assignments", "assignment_progress", "lab_assignments"], async () => {
      await s.query("update public.assignments set due_at = now(), original_due_at = now() where id = any($1::uuid[])", [[full, half]]);
      await s.query("update public.assignment_progress set effective_due_at = now() where assignment_id = any($1::uuid[])", [[full, half]]);
      await s.query("update public.lab_assignments set due_at = now() where id = $1", [lab]);
    });
    const [p] = await s.owner("select current_pct::float as now, best_pct_before_due::float as best from public.assignment_progress where assignment_id = $1", [full]);
    if (p.best !== 100 || p.now >= 100) throw new Error(`the practice isn't as this test needs it: ${JSON.stringify(p)}`);
    return { ...f, courseId };
  } finally {
    await s.close();
  }
}
