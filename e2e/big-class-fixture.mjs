// A full-size class in the LOCAL database, for the long-list browser tests
// only (docs/review/long-lists.md): a teacher of their own, 5 periods of 30
// students, 240 skills with 1,205 questions, and 8 graded practices,
// due tomorrow in every period, that nobody has started (1,200 grade cells).
// Prints {"email","courseId","unit","firstSkill","lastSkill"}.
//   node e2e/big-class-fixture.mjs <password>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createCourse } = await import('../supabase/tests/lib/fixtures.mjs');
const [password] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);
const numbers = (n) => Array.from({ length: n }, (_, i) => i + 1);

const s = await Session.open('e2e-big-class-fixture');
try {
  const email = `big-${tag}@stemwise.test`;
  const [{ id: teacher }] = await s.owner(
    `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                             raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                             confirmation_token, email_change, email_change_token_new, recovery_token)
     values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
             extensions.crypt($2, extensions.gen_salt('bf')), now(),
             '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
     returning id`,
    [email, password],
  );
  await s.owner(
    `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1::uuid, $1::text, jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
             'email', now(), now(), now())`,
    [teacher, email],
  );
  const admin = await createAdmin(s);
  const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [email]);
  await s.as(teacher, 'select public.redeem_teacher_invite($1)', [code]);

  const T = async (sql, params) => (await s.as(teacher, sql, params))[0];
  const { courseId, periods } = await createCourse(s, teacher, `Big class ${tag}`, numbers(5).map((n) => `Period ${n}`));
  const { id: unit } = await T('select public.create_unit($1, $2) as id', [courseId, 'Unit 1: Everything']);
  await T('select public.set_current_unit($1, $2)', [courseId, unit]);

  const skills = [];
  for (const n of numbers(240)) {
    const { id } = await T('select public.create_objective($1, $2, null, $3, null) as id', [courseId, unit, `Skill ${String(n).padStart(3, '0')}`]);
    skills.push(id);
    for (const q of numbers(n === 240 ? 10 : 5)) {
      const { id: question } = await T(
        `select public.create_question($1, $2, array['Right', 'Wrong A', 'Wrong B', 'Wrong C'], 1, null) as id`,
        [id, `Skill ${n}, question ${q}`],
      );
      await T('select public.activate_question($1)', [question]);
    }
  }

  // 30 students in each period, as accounts that never sign in.
  for (const [i, period] of periods.entries()) {
    const students = await s.owner(
      `insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
       select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
              'big-' || $1::text || '-' || $2::int || '-' || n || '@stemwise.test', '{}', '{}', now(), now()
       from generate_series(1, 30) n returning id`,
      [tag, i + 1],
    );
    for (const { id } of students) {
      const [{ r }] = await s.as(id, 'select public.join_class($1) as r', [period.code]);
      if (r.status !== 'joined') throw new Error(`join failed: ${JSON.stringify(r)}`);
    }
    await s.owner(
      `update public.profiles p set display_name = 'P' || $2::int || ' Student ' || lpad(split_part(split_part(u.email, '@', 1), '-', 4), 2, '0')
       from auth.users u where u.id = p.id and u.email like 'big-' || $1::text || '-' || $2::int || '-%'`,
      [tag, i + 1],
    );
  }

  for (const n of numbers(8)) {
    const { id: review } = await T('select public.create_review($1, $2, $3, null) as id', [courseId, unit, `Practice ${n}`]);
    await T('select public.set_review_objectives($1, $2::uuid[])', [review, [skills[239]]]);
    await T('select public.publish_review($1)', [review]);
    for (const period of periods) {
      await T(
        `select public.create_assignment($1, $2, 'graded', now() - interval '3 days', now() + interval '1 day', 10) as id`,
        [review, period.id],
      );
    }
  }
  // What the tabs' own short lists have to get right: a skill shared in from
  // another class counts in the current unit, an archived one doesn't, and a
  // draft practice isn't offered for extra credit.
  const other = await createCourse(s, teacher, `Other class ${tag}`, ['Period 1']);
  const { id: shared } = await T('select public.create_objective($1, null, null, $2, null) as id', [other.courseId, 'Shared from the other class']);
  await T('select public.share_skill($1, $2, $3)', [shared, courseId, unit]);
  const { id: gone } = await T('select public.create_objective($1, $2, null, $3, null) as id', [courseId, unit, 'Archived skill']);
  await T('select public.archive_objective($1)', [gone]);
  await T('select public.create_review($1, $2, $3, null) as id', [courseId, unit, 'Draft practice']);
  // Extra credit is offered once the class has a gradebook category.
  await T("select public.save_gradebook_categories($1, false, $2::jsonb, '{}'::jsonb)", [courseId, JSON.stringify([{ id: null, name: 'Practice', weight: 100 }])]);
  process.stdout.write(JSON.stringify({ email, courseId, unit, firstSkill: skills[0], lastSkill: skills[239] }));
} finally {
  await s.close();
}
