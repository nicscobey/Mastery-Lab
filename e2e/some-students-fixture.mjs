// A class in the LOCAL database for giving work to some students, groups and
// group hand-ins (docs/some-students-design.md): Ms. Rivera's Honors Chemistry,
// Period 2 with twelve students and Period 3 with four.
// "Unit 4 test" closed 2 days ago in Period 2: Kim, Leo and Sam missed it, the
// others have a score. "Unit 4 quiz" and the hand-in "Density report" are ready
// to assign, and so are a practice, a lab and a video. Everyone signs in with the password.
// Prints {"teacher","courseId","p2","p3","testId","testAssignment","quizId","quizActivity","handInId","practiceId","labActivity","videoId","students":{first name: {id,email}}}.
//   node e2e/some-students-fixture.mjs <password>
import { readFileSync } from 'node:fs';
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createCourse, createObjective, createPublishedReview } = await import('../supabase/tests/lib/fixtures.mjs');
const TOURS = [...readFileSync(new URL('../lib/tutorials.ts', import.meta.url), 'utf8').match(/TUTORIAL_KEYS = \[([^\]]+)\]/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
const [password] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);
const s = await Session.open('e2e-some-students-fixture');
try {
  const email = (who) => `ss-${who}-${tag}@stemwise.test`;
  const account = async (who, name) => {
    const [{ id }] = await s.owner(
      `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                               raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                               confirmation_token, email_change, email_change_token_new, recovery_token)
       values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
               extensions.crypt($2, extensions.gen_salt('bf', 4)), now(),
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
    // The guided tours are seen, so none covers a page.
    for (const tour of TOURS) await s.as(id, 'select public.complete_tutorial($1)', [tour]);
    return id;
  };
  const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
  const admin = await createAdmin(s);
  const t = await account('teacher', 'Ms. Rivera');
  await s.as(t, 'select public.redeem_teacher_invite($1)', [(await one(admin, 'select public.create_teacher_invite($1) as code', [email('teacher')])).code]);
  const { courseId, periods } = await createCourse(s, t, `Honors Chemistry ${tag}`, ['Period 2', 'Period 3']);
  const [p2, p3] = periods;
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

  const students = {};
  const join = async (names, code) => {
    for (const name of names) {
      const who = name.split(' ')[0].toLowerCase();
      const id = await account(who, name);
      await s.as(id, 'select public.join_class($1)', [code]);
      students[who] = { id, email: email(who), name };
    }
  };
  await join(['Quinn Adams', 'Omar Ali', 'Ana Cruz', 'Yara Haddad', 'Ben Ito', 'Sam Lee', 'Leo Martin', 'Maya Novak', 'Kim Park', 'Rosa Ruiz', 'Theo Shaw', 'Ivy Tran'], p2.code);
  await join(['Dev Bose', 'Ella Fox', 'Gus Hall', 'Nora Kent'], p3.code);
  // They've been in the class a month, so past work is theirs.
  await s.owner("update public.class_enrollments set joined_at = now() - interval '30 days' where class_id = any($1)", [[p2.id, p3.id]]);
  await s.owner('alter table public.class_enrollment_events disable trigger user');
  await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '30 days' where class_id = any($1)", [[p2.id, p3.id]]);
  await s.owner('alter table public.class_enrollment_events enable trigger user');

  const quiz = async (title, kind, points) => {
    const { id } = await one(t, 'select public.create_test($1, null, $2, $3) as id', [courseId, title, kind]);
    for (let q = 1; q <= 2; q += 1) {
      await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, $4)', [id, `${title}, question ${q}`, ['Right', 'W1', 'W2', 'W3'], points / 2]);
    }
    await s.as(t, 'select public.publish_test($1)', [id]);
    return { id, act: await inCategory('assessment_id', id, 0, points) };
  };
  const test = await quiz('Unit 4 test', 'test', 50);
  const { aa } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false) as aa", [test.id, p2.id]);
  await s.owner("update public.assessment_assignments set opens_at = now() - interval '3 days', closes_at = now() - interval '2 days', due_at = now() - interval '2 days' where id = $1", [aa]);
  const scores = Object.entries(students).filter(([who, x]) => !['kim', 'leo', 'sam'].includes(who) && !['Dev Bose', 'Ella Fox', 'Gus Hall', 'Nora Kent'].includes(x.name));
  await s.as(t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify(scores.map(([, x], i) => ({ activity_id: test.act, student_id: x.id, set: 52 + i * 5 })))]);
  const next = await quiz('Unit 4 quiz', 'quiz', 20);
  const { id: handInId } = await one(t, 'select public.new_hand_in($1, null, null, $2) as id', [courseId, 'Density report']);
  await inCategory('hand_in_id', handInId, 1, 20);
  // One of every other kind of work, none of it assigned yet.
  const skill = await createObjective(s, t, 12, 'Moles', courseId);
  const practiceId = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', courseId);
  const { id: labActivity } = await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [courseId]);
  const { id: videoId } = await one(t, "select public.new_video($1, null, null, 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'Moles video', null, 213, null, null) as id", [courseId]);

  process.stdout.write(JSON.stringify({ teacher: email('teacher'), courseId, p2: p2.id, p3: p3.id, testId: test.id, testAssignment: aa, quizId: next.id, quizActivity: next.act, handInId, practiceId, labActivity, videoId, students }));
} finally {
  await s.close();
}
