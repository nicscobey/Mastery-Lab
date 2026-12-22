// Times the my_tests view (a student's list of assessments) on realistic data.
// Local only, and only in the browser tests' database (the e2e stack, port
// 55322), never the dev database with the hand-test accounts. It takes the
// browser tests' lock while it runs, so no browser run empties that database
// under it (and it waits for one that's running).
//
//   node supabase/tests/bench/my-tests-bench.mjs build     # make the data (a few minutes)
//   node supabase/tests/bench/my-tests-bench.mjs measure   # EXPLAIN ANALYZE + timings as the student
//
// Measuring uses the bench student in the most classes. A browser test run empties the
// database; build again after one.
//
// The data: one student in 6 classes (each with 5 periods of 30 students), 40
// assessments a class with 10 questions each, assigned to every period. Most
// are closed with attempts (some allow 3 attempts and the student used 2),
// some are open, a few are upcoming. The student has their own later due and an
// extra attempt on a few. The student and two classmates sit their assessments
// through the app's functions; the other students' attempts are copies of
// those (same papers and answers), so the tables are the size they'd be.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Session } from '../lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent } from '../lib/fixtures.mjs';
import { acquireLock } from '../../../e2e/lock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
process.env.DATABASE_URL = process.env.BENCH_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55322/postgres';
if (!process.env.DATABASE_URL.includes(':55322/')) throw new Error('The bench only runs in the browser tests database (port 55322).');

const COURSES = Number(process.env.BENCH_COURSES ?? 6);
const PERIODS = Number(process.env.BENCH_PERIODS ?? 5);
const STUDENTS = Number(process.env.BENCH_STUDENTS ?? 30);
const TESTS = Number(process.env.BENCH_TESTS ?? 40);
const QUESTIONS = Number(process.env.BENCH_QUESTIONS ?? 10);
const UPCOMING = 4;
const OPEN_NOW = 4;
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const TARGET = 'bench-target';
const log = (m) => console.log(`[bench] ${m}`);

const mode = process.argv[2];
if (!['build', 'measure'].includes(mode)) {
  console.error('usage: my-tests-bench.mjs build|measure');
  process.exit(2);
}

const release = await acquireLock(ROOT, { what: `my_tests bench (${mode})`, log });
const s = await Session.open('my-tests-bench');
await s.query("set statement_timeout = '30min'");
try {
  if (mode === 'build') await build();
  else await measure();
} finally {
  await s.close();
  release();
}

async function target() {
  // The bench student in the most classes (the full-size build, not a small trial).
  const rows = await s.owner(
    `select u.id from auth.users u where u.email like '${TARGET}-%'
      order by (select count(*) from public.class_enrollments ce where ce.student_id = u.id) desc limit 1`);
  return rows[0]?.id ?? null;
}

async function build() {
  const t0 = Date.now();
  const admin = await createAdmin(s);
  const me = await createUser(s, TARGET);
  const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
  const key = async (q) => (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [q]))[0].id;
  const wrong = async (q) =>
    (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                     where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [q]))[0].id;
  const sit = async (uid, aaId, right) => {
    const st = (await one(uid, 'select public.start_assessment_attempt($1, null) as r', [aaId])).r;
    if (!st.attempt_id) throw new Error(`could not start: ${JSON.stringify(st)}`);
    let i = 0;
    for (const q of st.paper) {
      const choice = i < right ? await key(q.question_id) : await wrong(q.question_id);
      await s.as(uid, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q.question_id, choice]);
      i += 1;
    }
    await s.as(uid, 'select public.submit_assessment_attempt($1)', [st.attempt_id]);
  };

  for (let c = 0; c < COURSES; c += 1) {
    const teacher = await createTeacher(s, admin);
    const labels = Array.from({ length: PERIODS }, (_, i) => `P${i + 1}`);
    const course = await createCourse(s, teacher, `Bench class ${c + 1}`, labels);
    const [p1] = course.periods;
    await s.as(me, 'select public.join_class($1)', [p1.code]);
    const sitters = [me];
    for (let i = 0; i < 2; i += 1) sitters.push(await enrollStudent(s, p1.code, 'bench-mate'));
    for (const p of course.periods) {
      const others = p === p1 ? STUDENTS - 3 : STUDENTS;
      for (let i = 0; i < others; i += 1) await enrollStudent(s, p.code, 'bench-student');
    }
    for (let k = 0; k < TESTS; k += 1) {
      const kind = k % 5 === 4 ? 'test' : 'quiz';
      const { id: testId } = await one(teacher, 'select public.create_test($1, null, $2, $3) as id', [course.courseId, `Bench ${kind} ${k + 1}`, kind]);
      for (let q = 0; q < QUESTIONS; q += 1) {
        await s.as(teacher, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, `Q${q + 1}`, CHOICES]);
      }
      await s.as(teacher, 'select public.publish_test($1)', [testId]);
      const upcoming = k >= TESTS - UPCOMING;
      const how = ['after_close', 'on_submit', 'manual'][k % 3];
      for (const p of course.periods) {
        await s.as(
          teacher,
          `select public.assign_test($1, $2, now() + $3::interval, now() + $4::interval, true, '{}', $5, false)`,
          [testId, p.id, upcoming ? '7 days' : '-1 hour', upcoming ? '8 days' : '1 day', how],
        );
      }
      if (k % 4 === 0) await s.as(teacher, 'select public.set_test_attempts($1, 3, $2)', [testId, 'none']);
      if (upcoming) continue;
      const [{ id: aaId }] = await s.owner('select id from public.assessment_assignments where assessment_id = $1 and class_id = $2', [testId, p1.id]);
      for (const [i, uid] of sitters.entries()) await sit(uid, aaId, (k + i) % (QUESTIONS + 1));
      if (k % 4 === 0) await sit(me, aaId, QUESTIONS - 1);
    }
    log(`class ${c + 1}: built (${Math.round((Date.now() - t0) / 1000)} s)`);
  }

  // Everyone else's attempts: copies of a P1 sitter's attempt (same paper and
  // answers), in their own period's assignment. Triggers off for the copy only.
  await s.begin();
  await s.query("set local session_replication_role = 'replica'");
  await s.query(`
    with tmpl as (
      select distinct on (aa.assessment_id) at.*, aa.assessment_id
        from public.assessment_attempts at
        join public.assessment_assignments aa on aa.id = at.assignment_id
       where at.student_id = $1 and at.attempt_number = 1
       order by aa.assessment_id
    ), who as materialized (
      select gen_random_uuid() as new_id, ce.student_id, ce.class_id, aa.id as assignment_id, tmpl.id as tmpl_id
        from tmpl
        join public.assessment_assignments aa on aa.assessment_id = tmpl.assessment_id
        join public.class_enrollments ce on ce.class_id = aa.class_id and ce.status = 'active'
       where not exists (select 1 from public.assessment_attempts x where x.assignment_id = aa.id and x.student_id = ce.student_id)
         and hashtext(ce.student_id::text || aa.id::text) % 10 <> 0
    ), made as (
      insert into public.assessment_attempts (id, assignment_id, class_id, teacher_id, student_id, attempt_number, status, started_at,
                                               deadline_at, time_multiplier, submitted_at, last_seen_at, furthest_position, practice, paper, paper_version)
      select who.new_id, who.assignment_id, who.class_id, t.teacher_id, who.student_id, 1, t.status, t.started_at,
             t.deadline_at, t.time_multiplier, t.submitted_at, t.last_seen_at, t.furthest_position, t.practice, t.paper, t.paper_version
        from who join tmpl t on t.id = who.tmpl_id
      returning id
    )
    insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, flagged, saved_at)
    select who.new_id, who.student_id, an.question_id, an.choice_id, an.flagged, an.saved_at
      from who
      join public.assessment_answers an on an.attempt_id = who.tmpl_id
     where who.new_id in (select id from made)`, [me]);

  // History: all but the last OPEN_NOW + UPCOMING of each class closed in the
  // past, a few days apart, with the attempts moved back with them.
  await s.query(`
    with ranked as (
      select aa.id, aa.assessment_id,
             (dense_rank() over (partition by c.course_id order by t.created_at desc))::int as back
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id
        join public.classes c on c.id = aa.class_id
       where aa.opens_at < now()
    ), moved as (
      update public.assessment_assignments aa
         set opens_at = aa.opens_at - make_interval(days => ((r.back - $1) * 4)::int),
             closes_at = aa.closes_at - make_interval(days => ((r.back - $1) * 4)::int)
        from ranked r
       where r.id = aa.id and r.back > $1
      returning aa.id, ((r.back - $1) * 4)::int as days
    )
    update public.assessment_attempts at
       set started_at = at.started_at - make_interval(days => m.days),
           submitted_at = at.submitted_at - make_interval(days => m.days),
           deadline_at = at.deadline_at - make_interval(days => m.days),
           last_seen_at = at.last_seen_at - make_interval(days => m.days)
      from moved m
     where at.assignment_id = m.id`, [OPEN_NOW]);
  await s.commit();

  // The student's own later due and an extra attempt on a few closed ones, and
  // half of the "manual" ones released.
  const mine = await s.owner(
    `select aa.id, aa.teacher_id, aa.results_release from public.assessment_assignments aa
       join public.class_enrollments ce on ce.class_id = aa.class_id and ce.student_id = $1
      where aa.closes_at < now() order by aa.id`, [me]);
  for (const [i, aa] of mine.entries()) {
    if (i % 9 === 0) {
      await s.as(aa.teacher_id, "select public.allow_another_attempt($1, $2, now() - interval '1 hour', now() + interval '3 days')", [aa.id, me]);
    }
    if (aa.results_release === 'manual' && i % 2 === 0) await s.as(aa.teacher_id, 'select public.release_test_results($1)', [aa.id]);
  }
  await s.owner('analyze');
  const [n] = await s.owner(`select (select count(*) from public.assessment_assignments)::int as assignments,
                                    (select count(*) from public.assessment_attempts)::int as attempts,
                                    (select count(*) from public.assessment_answers)::int as answers,
                                    (select count(*) from public.class_enrollments)::int as enrollments`);
  log(`done in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(n)}`);
}

async function measure() {
  const me = await target();
  if (!me) throw new Error('No bench data: run "build" first.');
  const runs = Number(process.env.BENCH_RUNS ?? 15);
  const asMe = async (sql) => {
    await s.begin(me);
    try {
      return await s.query(sql);
    } finally {
      await s.rollback();
    }
  };
  const queries = {
    'all (the class and Home pages)': 'select * from public.my_tests',
    'one (an assessment page)': `select * from public.my_tests where assessment_assignment_id = (select assessment_assignment_id from public.my_tests limit 1)`,
  };
  const rows = (await asMe('select count(*)::int as n from public.my_tests'))[0].n;
  log(`the student sees ${rows} assessments`);
  for (const [name, sql] of Object.entries(queries)) {
    await asMe(sql); // warm up
    const times = [];
    for (let i = 0; i < runs; i += 1) {
      const t = process.hrtime.bigint();
      await asMe(sql);
      times.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
    times.sort((a, b) => a - b);
    log(`${name}: median ${times[Math.floor(runs / 2)].toFixed(0)} ms, fastest ${times[0].toFixed(0)} ms, slowest ${times[runs - 1].toFixed(0)} ms (${runs} runs)`);
  }
  if (process.env.BENCH_EXPLAIN !== '0') {
    const plan = await asMe(`explain (analyze, buffers, verbose off, costs off) ${queries['all (the class and Home pages)']}`);
    console.log(plan.map((r) => r['QUERY PLAN']).join('\n'));
  }
}
