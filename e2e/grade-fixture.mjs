// A class in the LOCAL database for the class grade (docs/class-grade-design.md):
// weighted Practice 40 and Tests 60; Ana did the practice (100%) and got a
// shared quiz (75%) and an unshared one (0%); Ben did nothing. "Extra practice",
// graded before the class had categories, is in none and done by neither. A
// hand-in, "Write-up", and a lab in unit Moles aren't assigned yet. Prints
// {"admin","teacher","student","anaId","courseId","periodId","handInId","labId","looseId"}.
//   node e2e/grade-fixture.mjs <password>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAssignment, createCourse, createObjective, createPublishedReview, enrollStudent, practice } = await import(
  '../supabase/tests/lib/fixtures.mjs'
);
const [password] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);
const s = await Session.open('e2e-grade-fixture');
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
  const teacherEmail = `grade-t-${tag}@stemwise.test`;
  const studentEmail = `grade-s-${tag}@stemwise.test`;
  const t = await account(teacherEmail, 'Ms. Rivera');
  // An admin who can sign in (privileged bootstrap, as in the DB tests).
  const adminEmail = `grade-a-${tag}@stemwise.test`;
  const admin = await account(adminEmail, 'Dr. Admin');
  await s.owner("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);
  const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [teacherEmail]);
  await s.as(t, 'select public.redeem_teacher_invite($1)', [code]);
  const { courseId, periods } = await createCourse(s, t, `Grades ${tag}`, ['Period 1']);
  const [p1] = periods;
  const ana = await account(studentEmail, 'Ana Ortiz');
  await s.as(ana, 'select public.join_class($1)', [p1.code]);
  await enrollStudent(s, p1.code, 'Ben');

  const setCategory = async (col, id, cat) => {
    const [{ id: act }] = await s.owner(`select id from public.activities where ${col} = $1`, [id]);
    await s.as(t, 'select public.set_item_category($1, $2)', [act, cat]);
  };
  const skill = await createObjective(s, t, 12, 'Moles', courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', courseId);
  const loose = await createPublishedReview(s, t, [skill.objectiveId], 'Extra practice', courseId);
  // Graded before the class had categories, so it's in none.
  await createAssignment(s, t, { reviewId: loose, classId: p1.id, dueInSeconds: 12 });
  await s.as(t, "select public.save_gradebook_categories($1, true, $2::jsonb, '{}'::jsonb)", [
    courseId, JSON.stringify([{ id: null, name: 'Practice', weight: 40 }, { id: null, name: 'Tests', weight: 60 }]),
  ]);
  const cats = await s.owner('select id from public.gradebook_categories where course_id = $1 order by position', [courseId]);
  await setCategory('review_id', review, cats[0].id);
  const done = await createAssignment(s, t, { reviewId: review, classId: p1.id, dueInSeconds: 12 });
  await practice(s, ana, done, 10);

  // A 4-question quiz with `right` answers right, closed; shared or not.
  const quiz = async (title, right, shared) => {
    const [{ id }] = await s.as(t, "select public.create_test($1, null, $2, 'quiz') as id", [courseId, title]);
    const qs = [];
    for (let i = 0; i < 4; i += 1) {
      const [{ q }] = await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as q', [id, `${title} ${i}`, ['Right', 'W1', 'W2', 'W3']]);
      qs.push(q);
    }
    await s.as(t, 'select public.publish_test($1)', [id]);
    await setCategory('assessment_id', id, cats[1].id);
    const [{ aa }] = await s.as(
      t,
      "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'manual', false) as aa",
      [id, p1.id],
    );
    const [{ r }] = await s.as(ana, 'select public.start_assessment_attempt($1) as r', [aa]);
    for (const [i, q] of qs.entries()) {
      const [{ id: choice }] = await s.owner(
        `select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
          where ch.question_id = $1 and (ch.id = k.correct_choice_id) = $2 order by ch.position limit 1`,
        [q, i < right],
      );
      await s.as(ana, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, q, choice]);
    }
    await s.as(ana, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
    await s.owner("update public.assessment_assignments set opens_at = now() - interval '2 hours', closes_at = now() where id = $1", [aa]);
    if (shared) await s.as(t, 'select public.release_test_results($1)', [aa]);
  };
  await quiz('Shared quiz', 3, true);
  await quiz('Hidden quiz', 0, false);
  const [{ id: handInId }] = await s.as(t, 'select public.new_hand_in($1, null, null, $2) as id', [courseId, 'Write-up']);
  const [{ id: unit }] = await s.as(t, 'select public.create_unit($1, $2) as id', [courseId, 'Moles']);
  const [{ id: labId }] = await s.as(t, 'select public.add_lab_activity($1, $2, $3) as id', [courseId, unit, 'titration']);
  // Both practices past due.
  await s.owner('select pg_sleep(greatest(0, extract(epoch from (select max(due_at) from public.assignments where class_id = $1) - clock_timestamp())) + 0.5)', [p1.id]);
  process.stdout.write(JSON.stringify({ admin: adminEmail, teacher: teacherEmail, student: studentEmail, anaId: ana, courseId, periodId: p1.id, handInId, labId, looseId: loose }));
} finally {
  await s.close();
}
