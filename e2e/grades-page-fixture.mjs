// A class in the LOCAL database for the Grades page (docs/grades-page-design.md):
// Tests 60, Homework 40. Kim has 85 on Unit 2 test (in last week's grade) and
// 91 on Unit 3 test (new this week, with a note), a Missing problem set worth
// 90% if it's handed in today, practice under way and Unit 4 test still to
// come. Eleven classmates have a Unit 3 score; "Short quiz" has only Kim's.
// Sam is in it too. Jo observes Kim and Sam; Lee observes Kim only.
// Prints {"teacher","kim","jo","lee","kimId","samId","courseId","periodId","unit3"}.
//   node e2e/grades-page-fixture.mjs <password>
// With "classes" after the password, for the graph of grades over time
// (docs/grades-page-design.md §4a), Kim is in three more: Spanish 2 (six quizzes,
// 90 each until a 60 ten days ago, which became 72 four days ago), Art (three
// scores) and Health (none). Also prints "spanishId".
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, enrollStudent, linkObserver, practice } = await import('../supabase/tests/lib/fixtures.mjs');
const [password, more] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);
const s = await Session.open('e2e-grades-page-fixture');
try {
  const email = (who) => `gp-${who}-${tag}@stemwise.test`;
  const account = async (who, name) => {
    const [{ id }] = await s.owner(
      `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                               raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                               confirmation_token, email_change, email_change_token_new, recovery_token)
       values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
               extensions.crypt($2, extensions.gen_salt('bf')), now(),
               '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', $3::text), now(), now(), '', '', '', '')
       returning id`,
      [email(who), password, name],
    );
    await s.owner(
      `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
       values (gen_random_uuid(), $1::uuid, $1::text, jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
               'email', now(), now(), now())`,
      [id, email(who)],
    );
    await s.as(id, 'select public.update_my_profile($1)', [name]);
    return id;
  };
  const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
  const admin = await createAdmin(s);
  const t = await account('teacher', 'Ms. Rivera');
  await s.as(t, 'select public.redeem_teacher_invite($1)', [(await one(admin, 'select public.create_teacher_invite($1) as code', [email('teacher')])).code]);
  const { courseId, periods } = await createCourse(s, t, `Honors Chemistry ${tag}`, ['Period 2']);
  const [p] = periods;
  await s.as(t, "select public.save_gradebook_categories($1, true, $2::jsonb, '{}'::jsonb)", [
    courseId, JSON.stringify([{ id: null, name: 'Tests', weight: 60 }, { id: null, name: 'Homework', weight: 40 }]),
  ]);
  const cats = await s.owner('select id from public.gradebook_categories where course_id = $1 order by position', [courseId]);
  const inCategory = async (col, id, cat, points) => {
    const [{ id: act }] = await s.owner(`select id from public.activities where ${col} = $1`, [id]);
    await s.as(t, 'select public.set_item_category($1, $2)', [act, cats[cat].id]);
    await s.owner('update public.activities set points = $2 where id = $1', [act, points]);
    return act;
  };
  const kim = await account('kim', 'Kim Park');
  const sam = await account('sam', 'Sam Park');
  for (const id of [kim, sam]) await s.as(id, 'select public.join_class($1)', [p.code]);
  const mates = [];
  for (let i = 0; i < 10; i += 1) mates.push(await enrollStudent(s, p.code, `mate-${i}`));
  // They've been in the class a month, so work due since then is theirs.
  await s.owner("update public.class_enrollments set joined_at = now() - interval '30 days' where class_id = $1", [p.id]);
  await s.owner('alter table public.class_enrollment_events disable trigger user');
  await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '30 days' where class_id = $1", [p.id]);
  await s.owner('alter table public.class_enrollment_events enable trigger user');

  // A test that closed `daysAgo`, with typed scores; or one that opens later.
  const quiz = async (title, kind, points, daysAgo, scores) => {
    const { id } = await one(t, 'select public.create_test($1, null, $2, $3) as id', [courseId, title, kind]);
    await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, $4)', [id, `${title} question`, ['Right', 'W1', 'W2', 'W3'], points]);
    await s.as(t, 'select public.publish_test($1)', [id]);
    const act = await inCategory('assessment_id', id, 0, points);
    const open = daysAgo > 0 ? ["now() - interval '1 hour'", "now() + interval '1 day'"] : ["now() + interval '20 days'", "now() + interval '21 days'"];
    const { aa } = await one(t, `select public.assign_test($1, $2, ${open[0]}, ${open[1]}, true, '{}', 'on_submit', false) as aa`, [id, p.id]);
    if (daysAgo <= 0) return act;
    await s.owner(`update public.assessment_assignments set opens_at = now() - make_interval(days => $2 + 1), closes_at = now() - make_interval(days => $2) where id = $1`, [aa, daysAgo]);
    await s.as(t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify(scores.map(([student_id, set, note]) => ({ activity_id: act, student_id, set, ...(note ? { note } : {}) })))]);
    await s.owner(`update public.score_changes set changed_at = now() - make_interval(days => $2) where activity_id = $1`, [act, daysAgo]);
    return act;
  };
  await quiz('Unit 2 test', 'test', 100, 12, [[kim, 85], [sam, 70]]);
  const unit3 = await quiz('Unit 3 test', 'test', 100, 3, [[kim, 91], [sam, 74], ...mates.map((m, i) => [m, 55 + i * 5])]);
  await quiz('Short quiz', 'quiz', 20, 5, [[kim, 80]]);
  await quiz('Unit 4 test', 'test', 100, 0, []);

  // A problem set due yesterday: 10% off a day.
  await s.owner(`insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent, late_interval, lowest_percent, applied_at)
                 values ($1, $2, true, 0, true, 10, 'day', 0, now())
                 on conflict (course_id) do update set missing_on = true, missing_percent = 0, late_on = true, late_percent = 10, late_interval = 'day', lowest_percent = 0, applied_at = now()`, [courseId, t]);
  const { id: work } = await one(t, 'select public.new_hand_in($1, null, null, $2) as id', [courseId, 'Molar mass problem set']);
  await inCategory('hand_in_id', work, 1, 20);
  const { id: given } = await one(t, "select public.assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '1 day') as id", [work, p.id]);
  await s.owner("update public.hand_in_assignments set opens_at = now() - interval '4 days', due_at = now() - interval '5 hours' where id = $1", [given]);

  // Practice: one finished, one with a skill of two done.
  const [ions, moles] = [await createObjective(s, t, 12, 'Name ions', courseId), await createObjective(s, t, 12, 'Convert moles', courseId)];
  const done = await createPublishedReview(s, t, [ions.objectiveId], 'Ions practice', courseId);
  await inCategory('review_id', done, 1, 20);
  await practice(s, kim, await createAssignment(s, t, { reviewId: done, classId: p.id }), 10);
  const both = await createPublishedReview(s, t, [ions.objectiveId, moles.objectiveId], 'Mole conversions practice', courseId);
  await inCategory('review_id', both, 1, 20);
  const bothId = await createAssignment(s, t, { reviewId: both, classId: p.id });
  await practice(s, kim, bothId, 3);

  // Another class of Kim's: [points out of 100, days ago], or more of those when the teacher changed it later.
  const another = async (name, quizzes) => {
    const c = await createCourse(s, t, name, ['Period 5']);
    await s.as(kim, 'select public.join_class($1)', [c.periods[0].code]);
    await s.owner("update public.class_enrollments set joined_at = now() - interval '60 days' where class_id = $1", [c.periods[0].id]);
    await s.owner('alter table public.class_enrollment_events disable trigger user');
    await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '60 days' where class_id = $1", [c.periods[0].id]);
    await s.owner('alter table public.class_enrollment_events enable trigger user');
    for (const [n, typed] of quizzes.entries()) {
      const { id } = await one(t, "select public.create_test($1, null, $2, 'quiz') as id", [c.courseId, `Quiz ${n + 1}`]);
      await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 100)', [id, `Question ${n + 1}`, ['Right', 'W1', 'W2', 'W3']]);
      await s.as(t, 'select public.publish_test($1)', [id]);
      const { aa } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false) as aa", [id, c.periods[0].id]);
      const [{ id: act }] = await s.owner('select id from public.activities where assessment_id = $1', [id]);
      await s.owner(`update public.assessment_assignments set opens_at = now() - make_interval(days => $2 + 1), closes_at = now() - make_interval(days => $2, secs => 60) where id = $1`, [aa, typed[0][1]]);
      for (const [set, days] of typed) {
        await s.as(t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: act, student_id: kim, set }])]);
        await s.owner("update public.grade_log set logged_at = now() - make_interval(days => $2) where activity_id = $1 and logged_at > now() - interval '5 minutes'", [act, days]);
        await s.owner('update public.score_changes set changed_at = now() - make_interval(days => $2) where activity_id = $1', [act, days]);
      }
    }
    return c.courseId;
  };
  let spanishId = null;
  if (more === 'classes') {
    spanishId = await another('Spanish 2', [[[90, 40]], [[90, 35]], [[90, 30]], [[90, 25]], [[90, 20]], [[60, 10], [72, 4]]]);
    await another('Art', [[[70, 12]], [[80, 9]], [[90, 6]]]);
    await another('Health', []);
  }

  const watch = async (who, name, students) => {
    const id = await account(who, name);
    for (const student of students) await linkObserver(s, id, student);
  };
  await watch('jo', 'Jo Park', [kim, sam]);
  await watch('lee', 'Lee Tutor', [kim]);
  process.stdout.write(JSON.stringify({ teacher: email('teacher'), kim: email('kim'), jo: email('jo'), lee: email('lee'), kimId: kim, samId: sam, courseId, periodId: p.id, unit3, spanishId }));
} finally {
  await s.close();
}
