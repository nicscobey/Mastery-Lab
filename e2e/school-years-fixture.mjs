// Two school years in the LOCAL database (docs/school-years-design.md): an
// admin, two teachers, a student (Ana) and her observer. Last year's "Honors
// Chemistry" is Ms. Rivera's: a unit with a skill, a practice, a quiz Ana took
// (75%, shared), a hand-in nobody handed in, and a page. This year's was just
// made by the admin and is empty. `suffix` keeps the names this file's own.
// Last year is left OPEN, with no semester dates: the spec closes it.
//   node e2e/school-years-fixture.mjs <password> [suffix]
import { localSupabase } from './local-supabase.mjs';
import { withTriggersOff } from './triggers-off.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createCourse, createObjective, createPublishedReview, enrollStudent } = await import('../supabase/tests/lib/fixtures.mjs');
const [password, suffix = Math.random().toString(36).slice(2, 7)] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);
const s = await Session.open('e2e-school-years-fixture');
try {
  const account = async (who, name) => {
    const email = `years-${who}-${tag}@stemwise.test`;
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
    return { id, email };
  };
  const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
  const admin = await account('admin', 'Dr. Admin');
  await s.owner("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin.id]);
  const teacher = async (who, name) => {
    const a = await account(who, name);
    const { code } = await one(admin.id, 'select public.create_teacher_invite($1) as code', [a.email]);
    await s.as(a.id, 'select public.redeem_teacher_invite($1)', [code]);
    return a;
  };
  const rivera = await teacher('rivera', `Ms. Rivera ${suffix}`);
  const osei = await teacher('osei', `Mr. Osei ${suffix}`);
  const ana = await account('ana', 'Ana Ortiz');
  const observer = await account('observer', 'Marta Ortiz');
  const { r: family } = await one(ana.id, 'select public.make_family_code() as r');
  await s.as(observer.id, 'select public.link_family_code($1)', [family.code]);

  const [{ y: year }] = await s.owner('select private.current_school_year() as y');
  const first = Number(year.slice(0, 4));
  const label = (n) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
  const last = label(first - 1);
  const name = `Honors Chemistry ${suffix}`;
  const t = rivera.id;

  // Last year.
  const { courseId: oldId, periods } = await createCourse(s, t, name, ['Period 2', 'Period 3'], last);
  await s.as(ana.id, 'select public.join_class($1)', [periods[0].code]);
  await enrollStudent(s, periods[0].code, 'Ben');
  const { id: unitId } = await one(t, "select public.create_unit($1, 'Unit 1: Atoms') as id", [oldId]);
  await s.as(t, "select public.create_unit($1, 'Unit 2: Moles') as id", [oldId]);
  const skill = await createObjective(s, t, 12, 'Isotopes', oldId);
  await s.owner('update public.learning_objectives set unit_id = $2 where id = $1', [skill.objectiveId, unitId]);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Isotopes practice', oldId);
  await s.owner('update public.activities set unit_id = $2 where review_id = $1', [review, unitId]);
  await s.as(t, `select public.save_gradebook_categories($1, true, '[{"id":null,"name":"Work","weight":40},{"id":null,"name":"Tests","weight":60}]'::jsonb, '{}'::jsonb)`, [oldId]);
  const cats = await s.owner('select id from public.gradebook_categories where course_id = $1 order by position', [oldId]);
  const { id: quizId } = await one(t, "select public.create_test($1, $2, 'Atoms quiz', 'quiz') as id", [oldId, unitId]);
  const qs = [];
  for (let i = 1; i <= 4; i += 1) {
    qs.push((await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as q', [quizId, `Atoms question ${i}`, ['Right', 'W1', 'W2', 'W3']])).q);
  }
  await s.as(t, 'select public.publish_test($1)', [quizId]);
  const { id: handInId } = await one(t, "select public.new_hand_in($1, $2, null, 'Lab report') as id", [oldId, unitId]);
  await s.owner(`update public.activities set category_id = case when assessment_id is null then $2::uuid else $3::uuid end where course_id = $1 and kind in ('practice','test','handin')`, [oldId, cats[0].id, cats[1].id]);
  const { aa } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'manual', true) as aa", [quizId, periods[0].id]);
  const { r } = await one(ana.id, 'select public.start_assessment_attempt($1) as r', [aa]);
  for (const [i, q] of qs.entries()) {
    const [{ id: choice }] = await s.owner(
      `select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
        where ch.question_id = $1 and (ch.id = k.correct_choice_id) = $2 order by ch.position limit 1`,
      [q, i < 3],
    );
    await s.as(ana.id, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, q, choice]);
  }
  await s.as(ana.id, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
  await s.owner("update public.assessment_assignments set opens_at = now() - interval '300 days 2 hours', closes_at = now() - interval '300 days' where id = $1", [aa]);
  await s.as(t, 'select public.release_test_results($1)', [aa]);
  await s.as(t, "select public.assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '1 day')", [handInId, periods[0].id]);
  await s.owner("update public.hand_in_assignments set opens_at = now() - interval '310 days', due_at = now() - interval '300 days' where hand_in_id = $1", [handInId]);

  // They joined when that year began.
  await withTriggersOff(s, ['class_enrollment_events'], () =>
    s.query("update public.class_enrollment_events set occurred_at = now() - interval '400 days' where class_id = $1", [periods[0].id]),
  );

  // This year: the admin just made it.
  await s.as(admin.id, 'select public.admin_make_classes($1, $2::jsonb)', [year, JSON.stringify([{ name, teacher_id: t, periods: ['Period 2', 'Period 4'], runs: 'year' }])]);
  const [{ id: newId }] = await s.owner('select id from public.courses where teacher_id = $1 and school_year = $2', [t, year]);
  process.stdout.write(JSON.stringify({
    admin: admin.email, teacher: rivera.email, teacher2: osei.email, student: ana.email, observer: observer.email, anaId: ana.id,
    teacherName: `Ms. Rivera ${suffix}`, teacher2Name: `Mr. Osei ${suffix}`, className: name,
    year, last, next: label(first + 1), oldId, newId, oldPeriod: periods[0].id, quizId, quizGiven: aa, handInId, unitId, skillId: skill.objectiveId,
  }));
} finally {
  await s.close();
}
