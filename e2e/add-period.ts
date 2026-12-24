import { localSupabase } from "./local-supabase.mjs";

/** Adds a period to a class. Only an admin can in the app, and these tests are the teacher's. Local database only. */
export async function addPeriod(courseId: string, label: string) {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-add-period");
  try {
    await s.owner(
      `insert into public.classes (teacher_id, course_id, name, section, school_year)
       select co.teacher_id, co.id, co.name, $2, co.school_year from public.courses co where co.id = $1`,
      [courseId, label],
    );
  } finally {
    await s.close();
  }
}
