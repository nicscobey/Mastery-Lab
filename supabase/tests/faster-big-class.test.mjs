// Quicker reads in a big class. Two migrations, each undone and redone inside a
// transaction and compared on the same data at the same moment (lib/same-rows.mjs):
//   20271213120000  four permission checks under nearly every row rule
//                   (before: lib/permission-checks-before.sql)
//   20271213130000  student_missing_work and assessment_item_stats
//                   (before: lib/missing-and-results-before.sql)
// For every kind of person, everything they can read must be the same, and the
// class grade with its hidden scores. Then: access that ends or changes part way
// through stops at once, and nothing is remembered from one person to the next.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';
import { before as asBefore, readable, relationsOf } from './lib/same-rows.mjs';

// `s` makes the classes below, and ends other tests' connections. Every test
// asks on its own (`connect`).
let s;
let w;
const call = async (uid, sql, params = []) => (await s.as(uid, `select public.${sql} as r`, params))[0].r;

before(async () => {
  s = await Session.open('faster-big-class');
  w = await world();
});
after(() => s.close());

/**
 * A connection for one test, ended with it. A test that runs out of time is
 * reported, but its code carries on: on a shared connection, the next test's
 * commit would keep its half-done work, triggers switched off included. The
 * database is told to end this one, and undoes what it had open.
 */
async function connect(t, name) {
  const mine = await Session.open(`faster-big-class-${name}`);
  mine.client.on('error', () => {}); // ended below, perhaps in the middle of a question
  t.after(async () => {
    await s.query('select pg_terminate_backend($1, 10000)', [mine.pid]);
    await mine.close().catch(() => {});
  });
  return mine;
}

async function world() {
  const admin = await createAdmin(s);
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const people = { teacher: t, admin };
  for (const who of ['co', 'coOne', 'helper', 'helperOne', 'past', 'stranger', 'giver']) people[who] = await createTeacher(s, admin);
  const add = (who, role, periods) => call(t, 'add_class_teacher($1, $2, $3, $4::uuid[], null, true)', [c.courseId, people[who], role, periods]);
  const staff = { co: await add('co', 'co_teacher', null), coOne: await add('coOne', 'co_teacher', [p1.id]), helper: await add('helper', 'helper', null), helperOne: await add('helperOne', 'helper', [p2.id]) };
  await s.owner('update public.class_staff set last_day = current_date - 2 where id = $1', [await add('past', 'co_teacher', null)]);

  const students = [];
  for (const p of c.periods) {
    const here = [];
    for (let i = 0; i < 7; i += 1) here.push(await enrollStudent(s, p.code));
    await call(t, 'open_test_student($1)', [p.id]);
    students.push(here);
  }
  const testStudents = (await s.owner('select student_id as id from public.test_students where class_id = any ($1::uuid[])', [c.periods.map((p) => p.id)])).map((r) => r.id);
  people.student = students[0][0];
  people.left = students[0][1];
  people.moved = students[0][2];
  people.testStudent = testStudents[0];
  people.observer = await createUser(s, 'observer');
  await linkObserver(s, people.observer, students[0][0]);

  const { objectiveId } = await createObjective(s, t, 2, 'Moles', c.courseId);
  const quizzes = [];
  for (let i = 0; i < 6; i += 1) {
    const id = await call(t, "create_test($1, null, $2, 'quiz')", [c.courseId, `Quiz ${i + 1}`]);
    for (let n = 1; n <= 3; n += 1) await call(t, "create_test_question($1, $2, $3, array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, null, 1)", [id, objectiveId, `Question ${n}`]);
    await call(t, "create_test_number_question($1, $2, 'How many?', $3::jsonb, null, 2)", [id, objectiveId, JSON.stringify({ answers: [{ kind: 'percent', written: '0.250', tolerance: '1' }], sig_figs: 3, unit: 'M', unit_aliases: ['mol/L'] })]);
    await call(t, 'publish_test($1)', [id]);
    const given = [];
    for (const p of c.periods) given.push(await call(t, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false)", [id, p.id]));
    quizzes.push({ id, given });
  }
  // One student left, one moved period.
  await call(t, 'remove_student($1, $2)', [p1.id, people.left]);
  await call(t, 'move_student_period($1, $2, $3)', [people.moved, p1.id, p2.id]);

  // Two more classes: another teacher's, and one whose owner has given it away, with a quiz each.
  const others = {};
  for (const who of ['stranger', 'giver']) {
    const o = await createCourse(s, people[who], 'Bio', ['P1']);
    const pupil = await enrollStudent(s, o.periods[0].code);
    await call(people[who], 'open_test_student($1)', [o.periods[0].id]);
    const id = await call(people[who], "create_test($1, null, 'Theirs', 'quiz')", [o.courseId]);
    await call(people[who], "create_test_question($1, null, 'One?', array['Right', 'Wrong'], 1, null, 1)", [id]);
    await call(people[who], 'publish_test($1)', [id]);
    const aa = await call(people[who], "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false)", [id, o.periods[0].id]);
    others[who] = { ...o, pupil, aa };
  }
  people.pupil = others.stranger.pupil;
  await s.owner('insert into public.classes_given_away (course_id, owner_id) values ($1, $2)', [others.giver.courseId, people.giver]);
  return { t, c, people, staff, students, testStudents, quizzes, others, given: quizzes.flatMap((q) => q.given) };
}

const TABLES = ['assessment_attempts', 'assessment_attempt_items', 'assessment_attempt_scores', 'assessment_score_overrides', 'assessment_student_settings', 'assessment_assignments', 'assessments', 'attention_dismissals', 'excused_work', 'work_not_given', 'student_accommodations', 'class_enrollment_events'];

/** Half a year of quizzes: every state a quiz can be in for a student. Undone by the caller's rollback. */
async function mix(db, seed) {
  for (const table of TABLES) await db.query(`alter table public.${table} disable trigger user`);
  await db.query('select setseed($1)', [seed / 100]);
  const classes = w.c.periods.map((p) => p.id);
  await db.query("update public.class_enrollment_events set occurred_at = occurred_at - interval '60 days' where class_id = any ($1::uuid[]) and event = 'joined'", [classes]);
  await db.query(`update public.assessment_assignments aa set opens_at = now() - interval '30 days', due_at = null, due_day = null, due_rule = null, grade_locks_at = null, graded = x < 0.85,
        closes_at = case when r < 0.08 then null when r < 0.25 then now() + interval '2 hours' when r < 0.5 then now() - x * interval '40 minutes' else now() - interval '3 days' end,
        results_release = (array['on_submit', 'after_close', 'manual'])[1 + floor(x * 3)::int], attempt_counts = (array['highest', 'latest', 'average'])[1 + floor(r * 3)::int], attempts_allowed = 3
      from (select id, random() as r, random() as x from public.assessment_assignments where id = any ($1::uuid[])) p where p.id = aa.id`, [w.given]);
  await db.query(`create temp table pairs on commit drop as select aa.id as assignment_id, aa.assessment_id, aa.class_id, aa.teacher_id, aa.closes_at, e.student_id, random() as r, random() as x, random() as y
      from public.assessment_assignments aa join public.class_enrollments e using (class_id) where aa.id = any ($1::uuid[])`, [w.given]);
  await db.query(`insert into public.assessment_student_settings (assignment_id, class_id, teacher_id, student_id, time_multiplier, attempts_allowed, opens_at, closes_at)
      select assignment_id, class_id, teacher_id, student_id, case when y < 0.5 then 1.5 end, 2, case when y > 0.3 then now() - interval '20 days' end, case when y > 0.8 then now() + interval '1 day' when y > 0.3 then now() - interval '9 days' end
        from pairs where x < 0.15`);
  await db.query(`insert into public.work_recipients (assignment_id, kind, class_id, teacher_id, mode) select distinct assignment_id, 'test', class_id, teacher_id, 'except' from pairs on conflict do nothing`);
  await db.query('insert into public.work_not_given (assignment_id, student_id, class_id) select assignment_id, student_id, class_id from pairs where x > 0.92');
  await db.query(`insert into public.excused_work (activity_id, student_id, teacher_id) select distinct act.id, p.student_id, p.teacher_id from pairs p join public.activities act on act.assessment_id = p.assessment_id where p.x between 0.15 and 0.2`);
  await db.query(`insert into public.attention_dismissals (teacher_id, student_id, kind, assessment_assignment_id, dismissed_at)
      select teacher_id, student_id, 'missing', assignment_id, coalesce(closes_at, now()) + (y - 0.5) * interval '2 hours' from pairs where x between 0.2 and 0.45`);
  // Up to three attempts: handed in, still open, paused, and practice.
  await db.query(`create temp table made on commit drop as
      select gen_random_uuid() as id, p.*, n, random() as k from pairs p, generate_series(1, 3) n where p.r < 0.75 and n <= 1 + floor(p.y * 3)`);
  await db.query(`insert into public.assessment_attempts (id, assignment_id, class_id, teacher_id, student_id, attempt_number, status, started_at, deadline_at, submitted_at, paused_at, practice)
      select id, assignment_id, class_id, teacher_id, student_id, 10 + n, case when open then 'in_progress' else 'submitted' end, now() - interval '9 days', now() - interval '8 days',
             case when not open then now() - interval '8 days' + n * interval '1 day' end, case when open and k < 0.4 then now() - interval '1 hour' end, k > 0.93
        from (select m.*, n = max(n) over (partition by assignment_id, student_id) and x > 0.6 as open from made m) z`);
  await db.query(`create temp table asked on commit drop as
      select m.id as attempt_id, m.student_id, i.id as item_id, i.position, i.points, i.question_id, q.answer_type, random() as r,
             (select array_agg(ch.id order by ch.position) from public.question_choices ch where ch.question_id = i.question_id) as choices,
             (select key.correct_choice_id from public.question_answer_keys key where key.question_id = i.question_id) as right_one
        from made m join public.assessment_items i on i.assessment_id = m.assessment_id join public.questions q on q.id = i.question_id`);
  await db.query(`insert into public.assessment_attempt_items (attempt_id, student_id, position, item_id, question_id, choice_order, points)
      select attempt_id, student_id, position, item_id, question_id, coalesce(choices, '{}'), points from asked`);
  // Some left without an answer; wrong answers that tie, both choices and typed numbers.
  await db.query(`insert into public.assessment_attempt_scores (attempt_id, student_id, points_earned, points_possible, score_percent, item_results)
      select attempt_id, rows.student_id, sum(points) filter (where ok), sum(points), round(100 * sum(points) filter (where ok) / sum(points), 2), jsonb_agg(result order by position)
        from (select z.*, case when answer_type = 'number' then jsonb_build_object('question_id', question_id, 'points', case when ok then points else 0 end, 'correct', ok, 'typed', given, 'value', given)
                               else jsonb_build_object('question_id', question_id, 'points', case when ok then points else 0 end, 'correct', ok, 'choice_id', picked) end as result
                from (select y.*, case when answer_type = 'number' then given = '2.5' else coalesce(picked = right_one, false) end as ok
                        from (select a.*, case when r > 0.1 then choices[1 + floor(r * cardinality(choices))::int] end as picked, (array['2.5', '25', '0.25', '3'])[1 + floor(r * 4)::int] as given from asked a) y) z) rows
        join public.assessment_attempts at on at.id = rows.attempt_id and at.status <> 'in_progress'
       group by attempt_id, rows.student_id having sum(points) filter (where ok) is not null`);
  await db.query("insert into public.assessment_score_overrides (attempt_id, student_id, teacher_id, score_percent, note) select m.id, m.student_id, m.teacher_id, 88, 'By hand' from made m join public.assessment_attempt_scores sc on sc.attempt_id = m.id where m.k > 0.85");
}

const CHECKS = () => ({
  'teaches which classes': "select count(*)::int as n, string_agg(coalesce(private.is_class_teacher(id)::text, 'null'), ',' order by id) as h from unnest(array[" + [...w.c.periods, ...w.others.stranger.periods, ...w.others.giver.periods].map((p) => `'${p.id}'::uuid`).join(', ') + '])  as c(id)',
  'classes given away': 'select cardinality(private.given_away_class_ids()) as n, private.given_away_class_ids()::text as h',
  'courses given away': 'select cardinality(private.given_away_course_ids()) as n, private.given_away_course_ids()::text as h',
  'Test students left out': 'select cardinality(private.left_out_students()) as n, (select string_agg(x::text, $$,$$ order by x) from unnest(private.left_out_students()) x) as h',
  // Its lists come in no order (the app looks things up in them), so they're sorted here.
  'the class grade, with hidden scores': `select 1 as n, string_agg(e.key || ' ' || md5(case when jsonb_typeof(e.value) = 'array' then (select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements(e.value) x)::text else e.value::text end), ', ' order by e.key) as h
      from jsonb_each(public.class_grade_setup('${w.c.courseId}')) e`,
});

const STATES = Array.from({ length: Number(process.env.STATES) || 2 }, (_, i) => i + 1);
const PEOPLE = ['teacher', 'admin', 'co', 'coOne', 'helper', 'helperOne', 'past', 'stranger', 'giver', 'student', 'left', 'moved', 'testStudent', 'observer', 'pupil', 'nobody'];
const NO_RESULTS = ['past', 'stranger', 'student', 'observer', 'pupil', 'giver', 'left'];

/** How much of each thing the teacher sees in the state `db` is in. */
async function amounts(db) {
  await db.query('set local role authenticated');
  await db.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [w.t, JSON.stringify({ sub: w.t, role: 'authenticated' })]);
  const [n] = await db.query(`select (select count(*) from public.student_missing_work where kind = 'test' and not paused)::int as missing, (select count(*) from public.student_missing_work where paused)::int as paused,
      (select count(*) from public.assessment_item_stats)::int as results, (select count(*) from public.assessment_item_stats where top_wrong_count > 1)::int as "wrongChoice",
      (select count(*) from public.assessment_item_stats where top_wrong_value_count > 1)::int as "wrongValue", jsonb_array_length(public.class_grade_setup($1)->'hidden') as hidden`, [w.c.courseId]);
  await db.query('reset role');
  return n;
}

test('every kind of person made above is compared below', async (t) => {
  const db = await connect(t, 'people');
  assert.deepEqual([...PEOPLE].sort(), [...Object.keys(w.people), 'nobody'].sort());
  const relations = await relationsOf(db);
  assert.ok(relations.length > 100 && relations.includes('public.student_missing_work') && relations.includes('public.assessment_item_stats'));
});

// One test for each person and state. Reading everything takes longer the more
// the tests before this file have left in the database, so none reads much.
for (const seed of STATES) {
  for (const who of PEOPLE) {
    test(`everything they can read is the same: ${who}, state ${seed} of a class`, async (t) => {
      const db = await connect(t, `${who}-${seed}`);
      const uid = who === 'nobody' ? null : w.people[who];
      const relations = await relationsOf(db);
      // Every table and view for the first state, then the ones about quizzes, grades and classes.
      const asked = seed === 1 ? relations : relations.filter((r) => /assessment|test|cells|missing|attention|class|student/.test(r));
      await db.begin();
      try {
        await mix(db, seed);
        const now = await readable(db, uid, asked, CHECKS());
        if (who === 'teacher') {
          const has = await amounts(db);
          for (const [what, n] of Object.entries(has)) assert.ok(n > 2, `the made-up classes have ${what}: ${JSON.stringify(has)}`);
        }
        // They do see different things, so the same answer for everyone would not pass.
        if (who === 'coOne') assert.notEqual(now['public.student_missing_work'], (await readable(db, w.t, ['public.student_missing_work']))['public.student_missing_work']);
        if (who === 'stranger') assert.match(now['the class grade, with hidden scores'], /^refused/);
        if (NO_RESULTS.includes(who)) assert.match(now['public.assessment_item_stats'], /^0 rows/);
        await db.query(asBefore('permission-checks'));
        await db.query(asBefore('missing-and-results'));
        assert.deepEqual(now, await readable(db, uid, asked, CHECKS()));
      } finally {
        await db.rollback();
      }
    });
  }
}

const teaches = (sess, classId) => sess.query('select private.is_class_teacher($1) as r', [classId]).then((r) => r[0].r);
const cells = (sess, courseId) => sess.query('select count(*)::int as n from public.test_gradebook_cells where course_id = $1', [courseId]).then((r) => r[0].n);

test('access that ends or changes part way through stops at once, on a connection that already asked', async (test) => {
  const { t, c, people, staff, others } = w;
  const [p1] = c.periods;
  // One connection, as the app's are: kept, and warm (the database settles on its plan after a few calls).
  const app = await connect(test, 'app');
  const office = await connect(test, 'office');
  const as = async (uid, work) => {
    await app.begin(uid);
    try { return await work(); } finally { await app.rollback(); }
  };
  try {
    for (let i = 0; i < 8; i += 1) assert.equal(await as(people.co, () => teaches(app, p1.id)), true);
    assert.ok((await as(people.co, () => cells(app, c.courseId))) > 0);

    // In the middle of the co-teacher's own transaction, the teacher takes them off the class.
    await app.begin(people.co);
    assert.equal(await teaches(app, p1.id), true);
    await office.as(t, 'select public.remove_class_teacher($1)', [staff.co]);
    assert.equal(await teaches(app, p1.id), false, 'the next question, in the same transaction');
    assert.equal(await cells(app, c.courseId), 0);
    await app.rollback();
    assert.equal(await as(people.co, () => teaches(app, p1.id)), false);

    // Fewer periods: the one taken away is gone, on the same warm connection.
    assert.equal(await as(people.helper, () => teaches(app, p1.id)), true);
    await office.as(t, 'select public.change_class_teacher($1, $2, $3::uuid[], null, true)', [staff.helper, 'helper', [c.periods[1].id]]);
    assert.equal(await as(people.helper, () => teaches(app, p1.id)), false);
    assert.equal(await as(people.helper, () => teaches(app, c.periods[1].id)), true);

    // A class given away and taken back.
    const theirs = others.stranger;
    const owner = people.stranger;
    assert.equal(await as(owner, () => teaches(app, theirs.periods[0].id)), true);
    const leftOut = () => app.query('select cardinality(private.left_out_students()) as n').then((r) => r[0].n);
    assert.equal(await as(owner, leftOut), 1);
    await office.owner('insert into public.classes_given_away (course_id, owner_id) values ($1, $2)', [theirs.courseId, owner]);
    assert.equal(await as(owner, () => teaches(app, theirs.periods[0].id)), false);
    assert.equal(await as(owner, () => cells(app, theirs.courseId)), 0);
    assert.equal(await as(owner, leftOut), 0);
    await office.owner('delete from public.classes_given_away where course_id = $1', [theirs.courseId]);
    assert.equal(await as(owner, () => teaches(app, theirs.periods[0].id)), true);
  } finally {
    await app.close();
  }
});

test('nothing is remembered from one person to the next, in one transaction or on one connection', async (test) => {
  const db = await connect(test, 'people-in-turn');
  const { t, c, people, others } = w;
  const order = [t, people.stranger, people.student, people.coOne, null, t, people.giver, people.admin, people.stranger, people.observer, t];
  const expected = new Map([[t, [true, false]], [people.stranger, [false, true]], [people.coOne, [true, false]]]);
  await db.begin();
  try {
    for (let round = 0; round < 3; round += 1) {
      for (const uid of order) {
        await db.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '', uid ?? '']);
        const got = [await teaches(db, c.periods[0].id), await teaches(db, others.stranger.periods[0].id)];
        assert.deepEqual(got, expected.get(uid) ?? [false, false]);
        const [given] = await db.query('select private.given_away_course_ids() as r');
        assert.deepEqual(given.r, uid === people.giver ? [others.giver.courseId] : []);
      }
    }
    // The header that shows the Test student counts for its own request only.
    const shown = async (value) => {
      await db.query("select set_config('request.headers', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claims', $3, true)", [value, t, JSON.stringify({ sub: t, role: 'authenticated' })]);
      return (await db.query('select cardinality(private.left_out_students()) as n'))[0].n;
    };
    assert.deepEqual([await shown(''), await shown('{"x-show-test-student":"1"}'), await shown('{}'), await shown('{"x-show-test-student":"0"}')], [2, 0, 2, 2]);
  } finally {
    await db.rollback();
  }
});

test('who may use them is as before', async (test) => {
  const db = await connect(test, 'about');
  const about = () => db.query(`select p.oid::regprocedure::text as f, prosecdef, provolatile::text as v, proparallel::text as par, procost, proisstrict, proleakproof, pg_get_userbyid(proowner) as owner, proacl::text as acl, proconfig::text as config, pg_get_function_result(p.oid) as r
      from pg_proc p where p.oid = any (array['private.given_away_class_ids()', 'private.given_away_course_ids()', 'private.left_out_students()', 'private.is_class_teacher(uuid)']::regprocedure[]) order by 1`);
  const views = () => db.query(`select relname, reloptions::text as o, pg_get_userbyid(relowner) as owner, relacl::text as acl, (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0) as columns
      from pg_class c where oid = any (array['public.student_missing_work', 'public.assessment_item_stats']::regclass[]) order by 1`);
  await db.begin();
  try {
    const now = [await about(), await views()];
    await db.query(asBefore('permission-checks'));
    await db.query(asBefore('missing-and-results'));
    assert.deepEqual(now, [await about(), await views()]);
  } finally {
    await db.rollback();
  }
});
