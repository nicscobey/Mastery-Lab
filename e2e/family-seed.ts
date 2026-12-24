import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// A family of its own for the parent tests (docs/roles-design.md §3): a
// teacher with one period and practice due in 3 days, a student in it who
// has answered a few questions, a parent account and a stranger, all signing
// in with the seed's password. Local database only.

export type Family = {
  student: { id: string; email: string; name: string };
  parent: { email: string };
  stranger: { email: string };
  /** An admin who signs in (the one that invited Ms. Rivera). */
  admin: { email: string };
  teacherEmail: string;
  courseName: string;
};

/** `teacherName`: when a test has two families. `linked`: the parent has already entered the student's family code. */
export async function seedFamily(label: string, linked = false, teacherName = "Ms. Rivera"): Promise<Family> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createCourse, createObjective, createPublishedReview, practice, startAttempt } = await import("../supabase/tests/lib/fixtures.mjs");
  const tag = `${label}-${Math.random().toString(36).slice(2, 7)}`;
  const s = await Session.open(`e2e-family-${tag}`);
  try {
    const loginUser = async (who: string, name: string): Promise<{ id: string; email: string }> => {
      const email = `${who}-${tag}@stemwise.test`;
      const [{ id }] = await s.owner(
        `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                                 raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                                 confirmation_token, email_change, email_change_token_new, recovery_token)
         values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
                 extensions.crypt($2, extensions.gen_salt('bf')), now(),
                 '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
         returning id`,
        [email, seed.password],
      );
      await s.owner(
        `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
         values (gen_random_uuid(), $1::uuid, $3::text, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true),
                 'email', now(), now(), now())`,
        [id, email, String(id)],
      );
      await s.owner("update public.profiles set display_name = $2 where id = $1", [id, name]);
      return { id, email };
    };

    const admin = (await loginUser("family-admin", "Dr. Admin")).id;
    // Privileged bootstrap, as in the DB tests: no function grants admin rights.
    await s.owner("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);
    const adminEmail = `family-admin-${tag}@stemwise.test`;
    const teacher = await loginUser("family-teacher", teacherName);
    const [{ code: invite }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [teacher.email]);
    await s.as(teacher.id, "select public.redeem_teacher_invite($1)", [invite]);
    const courseName = `Chemistry ${tag}`;
    const course = await createCourse(s, teacher.id, courseName, ["Period 2"]);
    const skill = await createObjective(s, teacher.id, 10, "Counting moles", course.courseId);
    const review = await createPublishedReview(s, teacher.id, [skill.objectiveId], "Moles practice", course.courseId);
    const [{ id: assignment }] = await s.as(
      teacher.id,
      "select public.create_assignment($1, $2, 'graded', now() - interval '1 hour', now() + interval '3 days', 10) as id",
      [review, course.periods[0].id],
    );
    const student = await loginUser("family-student", "Kim Park");
    await s.as(student.id, "select public.join_class($1)", [course.periods[0].code]);
    await startAttempt(s, student.id, assignment);
    await practice(s, student.id, assignment, 3);
    const parent = await loginUser("family-parent", "Jordan Park");
    if (linked) {
      const [{ made }] = await s.as(student.id, "select public.make_family_code() as made");
      await s.as(parent.id, "select public.link_family_code($1)", [made.code]);
    }
    const stranger = await loginUser("family-stranger", "Sam Stranger");
    return {
      student: { ...student, name: "Kim Park" },
      parent: { email: parent.email },
      stranger: { email: stranger.email },
      admin: { email: adminEmail },
      teacherEmail: teacher.email,
      courseName,
    };
  } finally {
    await s.close();
  }
}
