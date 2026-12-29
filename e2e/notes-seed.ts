import { randomUUID } from "node:crypto";
import { seedFamily, type Family } from "./family-seed";
import { makeLogin } from "./grader-seed";
import { localSupabase } from "./local-supabase.mjs";

// The notes tests' class (docs/notes-design.md): the family tests' teacher and
// Kim Park (Period 2), whose observer already follows them, with a unit, a
// Period 3 and Leo Park in it. Everyone signs in with the seed's password.
// Local database only.

export type NotesClass = Family & { courseId: string; leo: { email: string } };
export const UNIT = "Unit 1: Cells";

export async function seedNotesClass(label: string): Promise<NotesClass> {
  const family = await seedFamily(label, true);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const tag = randomUUID().slice(0, 8);
  const s = await Session.open(`e2e-notes-${tag}`);
  try {
    const [{ id: teacher }] = await s.owner("select id from auth.users where email = $1", [family.teacherEmail]);
    const [{ course_id: courseId }] = await s.owner("select c.course_id from public.classes c join public.class_enrollments e on e.class_id = c.id where e.student_id = $1", [family.student.id]);
    await s.as(teacher, "select public.create_unit($1, $2)", [courseId, UNIT]);
    // Periods come with a class; one more for this test, as create_course makes them.
    const [{ id: period }] = await s.owner(
      "insert into public.classes (teacher_id, name, section, school_year, course_id) select teacher_id, name, 'Period 3', school_year, course_id from public.classes where course_id = $1 returning id",
      [courseId],
    );
    const [{ code }] = await s.owner("insert into public.class_join_codes (class_id, code) values ($1, private.generate_join_code()) returning code", [period]);
    const leo = await makeLogin(s as never, `leo.park-${tag}@stemwise.test`);
    await s.owner("update public.profiles set display_name = 'Leo Park' where id = $1", [leo.id]);
    await s.as(leo.id, "select public.join_class($1)", [code]);
    return { ...family, courseId, leo: { email: leo.email } };
  } finally {
    await s.close();
  }
}

/** A period of the class put away, or brought back. */
export async function putAway(courseId: string, period: string, away: boolean) {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-away-${randomUUID().slice(0, 8)}`);
  try {
    if (away) await s.owner("update public.class_join_codes set enabled = false where class_id = (select id from public.classes where course_id = $1 and section = $2)", [courseId, period]);
    await s.owner("update public.classes set archived_at = case when $3 then now() end where course_id = $1 and section = $2", [courseId, period, away]);
  } finally {
    await s.close();
  }
}
