// A class in the LOCAL database for the Game mode teacher tests (GS2): Period
// 1 and Period 2 with 5 students each, a current unit "Moles" with one skill
// and its practice in both periods. Two Period 1 students are Proficient
// (Period 1: 40%, Period 2: 0%). One Period 1 student can sign in and has
// answered 3 questions right (3 stars today). Gradebook categories Practice
// and Tests. Prints
// {"teacher","student","studentId","courseId","practiceP1"}.
//   node e2e/stars-fixture.mjs <password>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createAssignment, createCourse, enrollStudent, practice } = await import('../supabase/tests/lib/fixtures.mjs');
const [password] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);

const s = await Session.open('e2e-stars-fixture');
try {
  const account = async (email, name) => {
    const [{ id }] = await s.owner(
      `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                               raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                               confirmation_token, email_change, email_change_token_new, recovery_token)
       values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
               extensions.crypt($2, extensions.gen_salt('bf')), now(),
               '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', $3::text), now(), now(), '', '', '', '')
       returning id`,
      [email, password, name],
    );
    await s.owner(
      `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
       values (gen_random_uuid(), $1::uuid, $1::text, jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
               'email', now(), now(), now())`,
      [id, email],
    );
    await s.as(id, 'select public.update_my_profile($1)', [name]);
    return id;
  };
  const teacherEmail = `stars-t-${tag}@stemwise.test`;
  const studentEmail = `stars-s-${tag}@stemwise.test`;
  const teacher = await account(teacherEmail, 'Mr. Okafor');
  const admin = await createAdmin(s);
  const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [teacherEmail]);
  await s.as(teacher, 'select public.redeem_teacher_invite($1)', [code]);

  const { courseId, periods } = await createCourse(s, teacher, `Stars ${tag}`, ['Period 1', 'Period 2']);
  const [p1, p2] = periods;
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, 'Moles']);
  // Gradebook categories, for extra credit (GS3).
  await s.as(teacher, "select public.save_gradebook_categories($1, true, $2::jsonb, '{}'::jsonb)", [
    courseId,
    JSON.stringify([{ id: null, name: 'Practice', weight: 50 }, { id: null, name: 'Tests', weight: 50 }]),
  ]);
  await s.as(teacher, 'select public.set_current_unit($1, $2)', [courseId, unit]);
  const [{ id: skill }] = await s.as(teacher, 'select public.create_objective($1, $2, null, $3, null) as id', [courseId, unit, 'Molar mass']);
  for (let i = 1; i <= 12; i += 1) {
    const [{ q }] = await s.as(
      teacher,
      `select public.create_question($1, $2, array['Right answer', 'Wrong answer A', 'Wrong answer B', 'Wrong answer C'], 1, 'Because.') as q`,
      [skill, `Molar mass ${i}`],
    );
    await s.as(teacher, 'select public.activate_question($1)', [q]);
  }
  const [{ id: review }] = await s.as(teacher, 'select public.create_review($1, $2, $3, null) as id', [courseId, unit, 'Moles practice']);
  await s.as(teacher, 'select public.set_review_objectives($1, $2::uuid[])', [review, [skill]]);
  await s.as(teacher, 'select public.publish_review($1)', [review]);
  // Graded work needs a category.
  await s.as(
    teacher,
    `select public.set_item_category(a.id, g.id) from public.activities a join public.gradebook_categories g on g.course_id = a.course_id
      where a.review_id = $1 and g.name = 'Practice'`,
    [review],
  );
  const practiceP1 = await createAssignment(s, teacher, { reviewId: review, classId: p1.id });
  await createAssignment(s, teacher, { reviewId: review, classId: p2.id });

  const studentId = await account(studentEmail, 'Mia Chen');
  await s.as(studentId, 'select public.join_class($1)', [p1.code]);
  await practice(s, studentId, practiceP1, 3, true);
  for (let i = 0; i < 4; i += 1) {
    const other = await enrollStudent(s, p1.code, `p1-${i}`);
    if (i < 2) await practice(s, other, practiceP1, 10, true);
  }
  for (let i = 0; i < 5; i += 1) await enrollStudent(s, p2.code, `p2-${i}`);
  process.stdout.write(JSON.stringify({ teacher: teacherEmail, student: studentEmail, studentId, courseId, practiceP1 }));
} finally {
  await s.close();
}
