// faster-held-questions (migration 20271212120000): test_period_closes_for_all
// and question_held work their answer out another way. The versions before it
// are loaded into the schema held_before (lib/held-questions-before.sql), and
// every answer must be the same: first for many made-up mixes of everything they
// read (dates, students' own dates, extra time, attempts that are paused, open,
// submitted or practice, work not given, students who left, the Test student,
// archived and waiting), then after each step a teacher and student can take in
// the app, for each kind of person. Then: a big class, quickly.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let w;
const call = async (uid, sql, params = []) => (await s.as(uid, `select public.${sql} as r`, params))[0].r;
const soon = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
const own = (uid, given, students, opens, closes) => call(uid, "set_dates_for_students('test', $1, $2::uuid[], $3, $4, $4)", [given, students, opens, closes]);

before(async () => {
  s = await Session.open('faster-held-questions');
  await s.client.query(readFileSync(new URL('./lib/held-questions-before.sql', import.meta.url), 'utf8'));
  w = await world();
});
after(async () => {
  await s.owner('drop schema if exists held_before cascade');
  await s.close();
});

async function world() {
  const admin = await createAdmin(s);
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const people = { teacher: t, admin };
  for (const who of ['co', 'helper', 'stranger']) people[who] = await createTeacher(s, admin);
  for (const [who, role] of [['co', 'co_teacher'], ['helper', 'helper']]) await call(t, 'add_class_teacher($1, $2, $3, null::uuid[], null, true)', [c.courseId, people[who], role]);
  const { objectiveId } = await createObjective(s, t, 1, 'Moles', c.courseId);
  const students = [];
  for (const p of c.periods) {
    const here = [];
    for (let i = 0; i < 7; i += 1) here.push(await enrollStudent(s, p.code));
    await call(t, 'open_test_student($1)', [p.id]);
    students.push(here);
  }
  people.student = students[0][0];
  people.observer = await createUser(s, 'observer');
  await linkObserver(s, people.observer, students[0][0]);

  // Eight quizzes with three new questions each, held for them, assigned to both periods (the last one to neither).
  const quizzes = [];
  for (let i = 0; i < 8; i += 1) {
    const id = await call(t, "create_test($1, null, $2, 'quiz')", [c.courseId, `Quiz ${i + 1}`]);
    const questions = [];
    for (let n = 1; n <= 3; n += 1) questions.push(await call(t, "create_test_question($1, $2, $3, array['Right', 'Wrong 1', 'Wrong 2'], 1, null, 1)", [id, objectiveId, `Quiz ${i + 1}, question ${n}`]));
    await call(t, 'publish_test($1)', [id]);
    const given = [];
    if (i < 7) for (const p of c.periods) given.push(await call(t, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false)", [id, p.id]));
    quizzes.push({ id, questions, given });
  }
  return { t, c, people, questionIds: quizzes.flatMap((q) => q.questions), students, quizzes, given: quizzes.flatMap((q) => q.given) };
}

/** Both versions' answers, for the assignments and questions of this file. */
const closes = (schema) =>
  s.query(`select a.id, ${schema}.test_period_closes_for_all(a.id)::text as at, ${schema}.test_period_closes_for_all(a.id) > now() as open from unnest($1::uuid[]) a(id) order by a.id`, [w.given]);
const held = (schema) => s.query(`select q.id, ${schema}.question_held(q.id) as held from unnest($1::uuid[]) q(id) order by q.id`, [w.questionIds]);
const list = async (schema) => (await s.query(`select to_jsonb(v)::text as r from ${schema}.held_questions v`)).map((r) => r.r).sort();

const TABLES = ['assessment_attempts', 'assessment_student_settings', 'student_accommodations', 'work_not_given', 'assessment_assignments', 'assessments', 'assessment_question_holds', 'assessment_items', 'class_enrollments'];

/** One mix of everything they read. The change guards are off, and it's all undone by the caller's rollback. */
async function mix(seed) {
  for (const table of TABLES) await s.query(`alter table public.${table} disable trigger user`);
  await s.query('select setseed($1)', [seed / 1000]);
  const mine = [w.given];
  const quizzes = [w.quizzes.map((q) => q.id)];
  await s.query('delete from public.assessment_student_settings where assignment_id = any ($1::uuid[])', mine);
  await s.query('delete from public.work_not_given where assignment_id = any ($1::uuid[])', mine);
  await s.query('delete from public.student_accommodations where course_id = $1', [w.c.courseId]);
  // Periods: never closing, open, closed just now (extra time still counts) or long ago.
  await s.query(`update public.assessment_assignments aa set opens_at = now() - interval '30 days', due_at = null, due_day = null, due_rule = null, grade_locks_at = null,
        closes_at = case when r < 0.06 then null when r < 0.14 then now() + interval '2 hours' when r < 0.6 then now() - x * interval '40 minutes' else now() - interval '3 days' end,
        archived_at = case when x < 0.12 then now() end
      from (select id, random() as r, random() as x from public.assessment_assignments where id = any ($1::uuid[])) p where p.id = aa.id`, mine);
  await s.query(`update public.assessments t set time_limit_minutes = (array[1, 7, 30, 45, 90])[1 + floor(random() * 5)::int], archived_at = case when random() < 0.08 then now() end where t.id = any ($1::uuid[])`, quizzes);
  await s.query(`update public.assessment_question_holds h set waiting = random() < 0.5, released_at = case when random() < 0.15 then now() end where h.assessment_id = any ($1::uuid[])`, quizzes);
  await s.query('delete from public.assessment_items where assessment_id = any ($1::uuid[]) and random() < 0.3', quizzes);
  // Students who left stay in class_enrollments, with their dates, extra time and attempts.
  await s.query(`update public.class_enrollments e set status = 'removed', removed_at = now() where class_id = any ($1::uuid[]) and random() < 0.15`, [w.c.periods.map((p) => p.id)]);
  await s.query(`insert into public.student_accommodations (course_id, student_id, teacher_id, time_multiplier)
      select $1, e.student_id, $2, (array[1.25, 1.5, 2, 3])[1 + floor(random() * 4)::int] from public.class_enrollments e where e.class_id = any ($3::uuid[]) and random() < 0.2`,
    [w.c.courseId, w.t, w.c.periods.map((p) => p.id)]);
  await s.query(`create temp table pairs on commit drop as select aa.id as assignment_id, aa.class_id, aa.teacher_id, e.student_id, random() as r, random() as x, random() as y, random() as busy
      from public.assessment_assignments aa join public.class_enrollments e using (class_id) where aa.id = any ($1::uuid[])`, mine);
  // Some periods have a lot going on, most have little, so that every answer turns up.
  await s.query('update pairs p set busy = b.busy from (select assignment_id, random() as busy from pairs group by 1) b where b.assignment_id = p.assignment_id');
  await s.query(`insert into public.assessment_student_settings (assignment_id, class_id, teacher_id, student_id, time_multiplier, attempts_allowed, opens_at, closes_at)
      select assignment_id, class_id, teacher_id, student_id, case when x < 0.4 then (array[1, 1.25, 2, 3])[1 + floor(x * 10)::int] end, 1 + floor(y * 4)::int,
             case when y < 0.6 then now() - interval '20 days' end, case when y < 0.1 then now() + interval '1 day' when y < 0.35 then now() - y * interval '3 hours' when y < 0.6 then now() - interval '9 days' end
        from pairs where r < 0.3 * busy`);
  await s.query("insert into public.work_recipients (assignment_id, kind, class_id, teacher_id, mode) select distinct assignment_id, 'test', class_id, teacher_id, 'except' from pairs on conflict do nothing");
  await s.query('insert into public.work_not_given (assignment_id, student_id, class_id) select assignment_id, student_id, class_id from pairs where x < 0.2');
  await s.query(`insert into public.assessment_attempts (assignment_id, class_id, teacher_id, student_id, attempt_number, status, started_at, deadline_at, submitted_at, paused_at, practice)
      select assignment_id, class_id, teacher_id, student_id, 50, case when y < 0.6 then 'in_progress' else 'submitted' end, now() - interval '5 days',
             now() + (x - 0.7) * interval '2 hours', case when y >= 0.6 then now() end, case when y < 0.15 then now() end, r > 1 - 0.1 * busy
        from pairs where r > 1 - 0.25 * busy`);
}

test('every answer is the same as before, for many mixes of everything they read', async () => {
  const seen = { open: 0, closed: 0, never: 0, later: 0, held: 0, free: 0 };
  for (let seed = 1; seed <= 60; seed += 1) {
    await s.begin();
    try {
      await mix(seed);
      const now = await closes('private');
      assert.deepEqual(now, await closes('held_before'), `closing times, mix ${seed}`);
      const questions = await held('private');
      assert.deepEqual(questions, await held('held_before'), `held, mix ${seed}`);
      const own = new Map((await s.query('select id, closes_at::text as at from public.assessment_assignments where id = any ($1::uuid[])', [w.given])).map((r) => [r.id, r.at]));
      for (const r of now) {
        seen[r.open ? 'open' : 'closed'] += 1;
        if (r.at === 'infinity') seen.never += 1;
        else if (r.at !== own.get(r.id)) seen.later += 1;
      }
      for (const q of questions) seen[q.held ? 'held' : 'free'] += 1;
      await s.query('set local role authenticated');
      for (const [who, uid] of Object.entries(w.people)) {
        await s.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' }), uid]);
        assert.deepEqual(await list('public'), await list('held_before'), `held_questions, ${who}, mix ${seed}`);
      }
    } finally {
      await s.rollback();
    }
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > 50, `the mixes have enough that are ${what}: ${JSON.stringify(seen)}`);
});

/** After one step in the app: both versions agree, for everyone. Returns how many of quiz `n`'s questions are held. */
async function same(step, n) {
  const was = await closesOf('held_before');
  assert.deepEqual(await closesOf('private'), was, step);
  for (const [who, uid] of Object.entries(w.people)) {
    const rows = async (schema) => (await s.as(uid, `select to_jsonb(v)::text as r from ${schema}.held_questions v`)).map((r) => r.r).sort();
    assert.deepEqual(await rows('public'), await rows('held_before'), `${step}, ${who}`);
    const ask = async (schema) => s.as(uid, `select q.id, ${schema}.question_held(q.id) as held from unnest($1::uuid[]) q(id) order by q.id`, [w.questionIds]);
    assert.deepEqual(await ask('private'), await ask('held_before'), `${step}, asked by ${who}`);
  }
  const [{ n: count }] = await s.owner('select count(*) filter (where private.question_held(q))::int as n from unnest($1::uuid[]) q', [w.quizzes[n].questions]);
  return count;
}
const closesOf = (schema) => s.owner(`select a.id, ${schema}.test_period_closes_for_all(a.id)::text as at from unnest($1::uuid[]) a(id) order by a.id`, [w.given]);

test('step by step in the app: own dates, extra time, another attempt, groups, a moved student, pausing', async () => {
  const { t, c, students, quizzes } = w;
  const [p1, p2] = c.periods;
  const [ana, ben, cam, dee] = students[0];
  assert.equal(await same('open in both periods', 0), 3);
  for (const given of quizzes[0].given) await call(t, 'close_test_period_now($1)', [given]);
  assert.equal(await same('closed in both periods', 0), 0);

  await own(t, quizzes[0].given[0], [ana], soon(-60), soon(600));
  assert.equal(await same("one student's own later date", 0), 3);
  await call(t, 'set_who_gets_it($1, $2, $3, $4::uuid[])', ['test', quizzes[0].given[0], 'except', [ana]]);
  assert.equal(await same('that student is no longer given it', 0), 0);
  await call(t, 'set_who_gets_it($1, $2, $3, $4::uuid[])', ['test', quizzes[0].given[0], 'all', []]);
  await same('everyone again', 0);
  await call(t, "clear_dates_for_students('test', $1, $2::uuid[])", [quizzes[0].given[0], [ana]]);
  assert.equal(await same('the later date is taken off', 0), 0);

  // Extra time after the close: for one assessment, then for the whole class.
  await call(t, 'set_test_student_time($1, $2, 2)', [quizzes[0].given[1], students[1][0]]);
  assert.equal(await same('double time on one quiz, in the period that just closed', 0), 3);
  await call(t, 'set_test_student_time($1, $2, null)', [quizzes[0].given[1], students[1][0]]);
  await call(t, 'set_extra_time($1, $2, 1.5)', [c.courseId, ben]);
  assert.equal(await same('extra time for the whole class', 0), 3);
  await call(t, 'set_extra_time($1, $2, null)', [c.courseId, ben]);
  assert.equal(await same('no extra time', 0), 0);

  // An attempt that's open, paused, then another attempt with its own dates.
  const quiz = quizzes[1];
  const { attempt_id: attempt } = await call(cam, 'start_assessment_attempt($1, null)', [quiz.given[0]]);
  assert.ok(attempt);
  await call(t, 'close_test_period_now($1)', [quiz.given[1]]);
  await same('a student is taking it', 1);
  await call(t, 'pause_student($1)', [attempt]);
  assert.equal(await same('paused', 1), 3);
  await call(t, 'unpause_student($1)', [attempt]);
  await call(cam, 'submit_assessment_attempt($1)', [attempt]);
  await call(t, 'close_test_period_now($1)', [quiz.given[0]]);
  assert.equal(await same('handed in and closed', 1), 0);
  await call(t, 'allow_another_attempt($1, $2, $3, $4)', [quiz.given[0], cam, soon(-1), soon(120)]);
  assert.equal(await same('another attempt', 1), 3);

  // A student with a later date moves period, leaves and comes back.
  const third = quizzes[2];
  await own(t, third.given[0], [dee], soon(-60), soon(900));
  for (const given of third.given) await s.owner("update public.assessment_assignments set closes_at = now() - interval '2 days', opens_at = now() - interval '9 days' where id = $1", [given]);
  assert.equal(await same('a later date, both periods closed days ago', 2), 3);
  await call(t, 'move_student_period($1, $2, $3)', [dee, p1.id, p2.id]);
  await same('that student moves period', 2);
  await call(t, 'remove_student($1, $2)', [p2.id, dee]);
  assert.equal(await same('and leaves', 2), 0);
  await s.as(dee, 'select public.join_class($1)', [p1.code]);
  await same('and comes back to the first period', 2);

  // A quiz for one group, one assigned to nobody, a question let go, and one taken off the list.
  const fourth = quizzes[3];
  const set = await call(t, "save_group_set($1, null, 'Tables', 'tables', true, null, null)", [c.courseId]);
  await call(t, 'save_groups($1, $2, $3::jsonb)', [set, p1.id, JSON.stringify([{ id: null, name: 'Table 1', students: [ana, ben] }])]);
  const [{ id: group }] = await s.owner('select id from public.student_groups where set_id = $1 limit 1', [set]);
  await call(t, 'set_who_gets_it($1, $2, $3, $4::uuid[], $5)', ['test', fourth.given[0], 'only', [ana, ben], group]);
  for (const given of fourth.given) await call(t, 'close_test_period_now($1)', [given]);
  assert.equal(await same('for one group, closed', 3), 0);
  await own(t, fourth.given[0], [ben], soon(-60), soon(600));
  assert.equal(await same('a later date for one of the group', 3), 3);
  assert.equal(await same('assigned to nobody', 7), 3);
  await call(t, 'release_held_question($1)', [quizzes[7].questions[0]]);
  assert.equal(await same('one question let go', 7), 2);
});

test('who may ask is as before', async () => {
  const rows = await s.owner(`select proname, prosecdef, provolatile::text as v, pg_get_userbyid(proowner) = (select pg_get_userbyid(proowner) from pg_proc where oid = 'private.is_given(uuid, uuid)'::regprocedure) as same_owner,
      has_function_privilege('authenticated', oid, 'execute') as signed_in, has_function_privilege('anon', oid, 'execute') as anyone
      from pg_proc where oid = any (array['private.question_held(uuid)', 'private.test_period_closes_for_all(uuid)']::regprocedure[]) order by proname`);
  assert.deepEqual(rows, [
    { proname: 'question_held', prosecdef: true, v: 's', same_owner: true, signed_in: true, anyone: false },
    { proname: 'test_period_closes_for_all', prosecdef: false, v: 's', same_owner: true, signed_in: false, anyone: false },
  ]);
});

// Last: it fills the first period.
test('a big class: closed quizzes no longer go through every student', async () => {
  const { t, c, quizzes } = w;
  for (let i = 0; i < 120; i += 1) await enrollStudent(s, c.periods[0].code);
  for (const quiz of quizzes.slice(0, 7)) await s.owner("update public.assessment_assignments set opens_at = now() - interval '9 days', closes_at = now() - interval '2 days' where assessment_id = $1", [quiz.id]);
  await same('a big class', 0);
  const time = async (schema) => {
    const start = performance.now();
    for (let i = 0; i < 3; i += 1) await s.as(t, `select count(*) from public.questions q where q.id = any ($1::uuid[]) and ${schema}.question_held(q.id)`, [w.questionIds]);
    return performance.now() - start;
  };
  await time('private');
  const [now, was] = [await time('private'), await time('held_before')];
  assert.ok(now * 3 < was, `now ${now.toFixed(0)} ms, before ${was.toFixed(0)} ms`);
});
