// A class in the LOCAL database for the change-period browser tests: Period 3
// and Period 5 with a teacher and one student in Period 3, both able to sign
// in. The student is proficient in "Moles practice" (both periods have it) and
// answered 3 questions in "Period 3 only". Prints
// {"teacher","student","studentId","courseId","p3","p5","moles5"}.
//   node e2e/carry-fixture.mjs <password>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, practice } = await import(
  '../supabase/tests/lib/fixtures.mjs'
);
const [password] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);

const s = await Session.open('e2e-carry-fixture');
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
  const teacherEmail = `carry-t-${tag}@stemwise.test`;
  const studentEmail = `carry-s-${tag}@stemwise.test`;
  const teacher = await account(teacherEmail, 'Dr. Vega');
  const admin = await createAdmin(s);
  const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [teacherEmail]);
  await s.as(teacher, 'select public.redeem_teacher_invite($1)', [code]);

  const { courseId, periods } = await createCourse(s, teacher, `Moving ${tag}`, ['Period 3', 'Period 5']);
  const [p3, p5] = periods;
  const moles = await createObjective(s, teacher, 14, 'Moles', courseId);
  const gases = await createObjective(s, teacher, 10, 'Gases', courseId);
  const both = await createPublishedReview(s, teacher, [moles.objectiveId], 'Moles practice', courseId);
  const only3 = await createPublishedReview(s, teacher, [gases.objectiveId], 'Period 3 only', courseId);
  const moles3 = await createAssignment(s, teacher, { reviewId: both, classId: p3.id });
  const moles5 = await createAssignment(s, teacher, { reviewId: both, classId: p5.id, dueInSeconds: 172800 });
  const gases3 = await createAssignment(s, teacher, { reviewId: only3, classId: p3.id });

  const studentId = await account(studentEmail, 'Ana Ruiz');
  await s.as(studentId, 'select public.join_class($1)', [p3.code]);
  await practice(s, studentId, moles3, 10, (i) => i !== 0);
  await practice(s, studentId, gases3, 3, true);
  process.stdout.write(
    JSON.stringify({ teacher: teacherEmail, student: studentEmail, studentId, courseId, p3: p3.id, p5: p5.id, moles5 }),
  );
} finally {
  await s.close();
}
