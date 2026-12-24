import { randomUUID } from "node:crypto";
import { localSupabase } from "./local-supabase.mjs";
import { seedFamily, type Family } from "./family-seed";
import { makeLogin } from "./grader-seed";

// The observers' tests (docs/observers-design.md): the family tests' teacher,
// admin and student Kim Park, who has a hand-in past due, plus Leo Park in
// the same class with nothing missing, and an office account nobody has made
// staff yet. Everyone signs in with the seed's password. Local database only.

export type ObserverSchool = Family & {
  tag: string;
  leo: { id: string; email: string; name: string };
  office: { email: string };
  courseId: string;
};

export async function seedObserverSchool(label: string): Promise<ObserverSchool> {
  const family = await seedFamily(label);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const tag = randomUUID().slice(0, 8);
  const s = await Session.open(`e2e-observers-${tag}`);
  try {
    const [{ id: teacher }] = await s.owner("select id from auth.users where email = $1", [family.teacherEmail]);
    const [{ course_id: courseId, class_id: periodId }] = await s.owner("select c.course_id, c.id as class_id from public.classes c join public.class_enrollments e on e.class_id = c.id where e.student_id = $1", [family.student.id]);
    const login = async (who: string, name: string) => {
      const made = await makeLogin(s as never, `${who}-${tag}@stemwise.test`);
      await s.owner("update public.profiles set display_name = $2 where id = $1", [made.id, name]);
      return made;
    };
    // A hand-in nobody did, due yesterday. Leo is excused from it.
    const [{ id: work }] = await s.as(teacher, "select public.new_hand_in($1, null, null, 'Balancing worksheet') as id", [courseId]);
    const [{ id: given }] = await s.as(teacher, "select public.assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '1 day') as id", [work, periodId]);
    await s.owner("update public.hand_in_assignments set opens_at = now() - interval '4 days', due_at = now() - interval '1 day' where id = $1", [given]);
    const leo = await login("leo.park", "Leo Park");
    const [{ code }] = await s.owner("select code from public.class_join_codes where class_id = $1", [periodId]);
    await s.as(leo.id, "select public.join_class($1)", [code]);
    const [{ id: activity }] = await s.owner("select id from public.activities where hand_in_id = $1", [work]);
    await s.as(teacher, "select public.set_work_excused($1, $2, true)", [activity, leo.id]);
    const office = await login("office", "Pat Office");
    return { ...family, tag, leo: { ...leo, name: "Leo Park" }, office: { email: office.email }, courseId };
  } finally {
    await s.close();
  }
}
