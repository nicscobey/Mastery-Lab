// faster-practice-flags (migration 20271211120000): student_speed_flags and
// student_struggling work their rows out another way. The views as they were
// are loaded into the schema flags_before (lib/practice-flags-before.sql), and
// for made-up answers every row must be the same as before, for each kind of
// person who can or can't see the class: its teacher, co-teachers and helpers
// of all or some periods, one whose last day has passed, a teacher with no part
// in it, an admin, a student and an observer. The cases: times that tie, zero
// and missing times, few classmates, both kinds of dismissal, the Test student,
// a student not given the work, and ones who left, came back or moved period.
// Then: many answers, quickly.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

const VIEWS = ['student_speed_flags', 'student_struggling'];
const QUESTIONS = 12;
let s;
let w;
const call = async (uid, sql, params = []) => (await s.as(uid, `select public.${sql} as r`, params))[0].r;

before(async () => {
  s = await Session.open('faster-practice-flags');
  await s.client.query(readFileSync(new URL('./lib/practice-flags-before.sql', import.meta.url), 'utf8'));
  w = await world();
});
after(async () => {
  await s.owner('drop schema if exists flags_before cascade');
  await s.close();
});

const TABLES = ['question_responses', 'attempt_items', 'practice_attempts', 'assignment_progress', 'watch_dismissals'];
/** Work with the change guards off for this one transaction, to make up answers from past weeks. */
async function madeUp(work) {
  await s.begin();
  try {
    for (const table of TABLES) await s.query(`alter table public.${table} disable trigger user`);
    await work();
    await s.query('set constraints all immediate');
    for (const table of TABLES) await s.query(`alter table public.${table} enable trigger user`);
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

async function world() {
  const admin = await createAdmin(s);
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const people = { teacher: t, admin };
  for (const who of ['co', 'coOne', 'helper', 'helperOne', 'past', 'stranger']) people[who] = await createTeacher(s, admin);
  const add = (who, role, periods) => call(t, 'add_class_teacher($1, $2, $3, $4::uuid[], null, true)', [c.courseId, who, role, periods]);
  await add(people.co, 'co_teacher', null);
  await add(people.coOne, 'co_teacher', [c.periods[0].id]);
  await add(people.helper, 'helper', null);
  await add(people.helperOne, 'helper', [c.periods[1].id]);
  await s.owner('update public.class_staff set last_day = current_date - 2 where id = $1', [await add(people.past, 'co_teacher', null)]);

  const { objectiveId, questionIds } = await createObjective(s, t, QUESTIONS, 'Moles', c.courseId);
  const reviews = [];
  for (const title of ['One', 'Two', 'Three']) reviews.push(await createPublishedReview(s, t, [objectiveId], title, c.courseId));
  const given = [];
  const students = [];
  for (const p of c.periods) {
    const here = [];
    for (let i = 0; i < 9; i += 1) here.push(await enrollStudent(s, p.code));
    await call(t, 'open_test_student($1)', [p.id]);
    here.push((await s.owner(`select e.student_id as id from public.class_enrollments e where e.class_id = $1 and not (e.student_id = any ($2::uuid[]))`, [p.id, here]))[0].id);
    for (const reviewId of reviews) given.push({ id: await createAssignment(s, t, { reviewId, classId: p.id, mode: 'formative' }), classId: p.id, students: here });
    students.push(...here);
  }
  await call(t, "set_who_gets_it('practice', $1, 'except', $2::uuid[])", [given[0].id, [given[0].students[1]]]);
  people.student = students[0];
  people.observer = await createUser(s, 'observer');
  await linkObserver(s, people.observer, students[0]);
  // A second class, its own teacher: sharing the first one shows none of it.
  const other = await createCourse(s, people.stranger, 'Bio', ['P1']);
  const pupil = await enrollStudent(s, other.periods[0].code);
  return { t, c, people, objectiveId, questionIds, given, students, pupil };
}

/** `each` answers for every student in every practice, times up to `most`, some students much faster and some often wrong: by their place in the period, so it's the same on every run. */
async function answers(seed, each, most) {
  await madeUp(async () => {
    // Only this file's own: other tests' work stays.
    for (const table of TABLES.slice(0, 4)) await s.query(`delete from public.${table} where assignment_id = any ($1::uuid[])`, [w.given.map((g) => g.id)]);
    await s.query('delete from public.watch_dismissals where teacher_id = any ($1::uuid[])', [[w.t, w.people.co]]);
    await s.query('select setseed($1)', [seed / 100]);
    await s.query(`create temp table given on commit drop as
        select x.a as assignment_id, x.c as class_id, st as student_id, nth, gen_random_uuid() as attempt_id
          from (select (g->>'id')::uuid a, (g->>'classId')::uuid c, g->'students' as sts from jsonb_array_elements($1::jsonb) g) x,
               lateral (select v::uuid st, nth from jsonb_array_elements_text(x.sts) with ordinality e(v, nth)) y`, [JSON.stringify(w.given)]);
    await s.query(`insert into public.assignment_progress (assignment_id, student_id, class_id, assignment_mode) select assignment_id, student_id, class_id, 'formative' from given`);
    await s.query(`insert into public.practice_attempts (id, assignment_id, class_id, student_id, status, ended_reason, started_at, ended_at)
        select attempt_id, assignment_id, class_id, student_id, 'completed', 'completed_by_student', now() - interval '20 days', now() - interval '10 days' from given`);
    await s.query(`create temp table made on commit drop as
        select g.*, gen_random_uuid() as item_id, n, ($1::uuid[])[1 + floor(random() * $4)::int] as question_id,
               random() < 0.2 + (nth - 1) * 7 % 10 * 0.07 as right_answer,
               case when random() < 0.05 then 0 when random() < 0.03 then null
                    when (nth + $5::int) % 4 = 0 then (random() * $3::int / 8)::int
                    else (random() * $3::int)::int + $3::int / 2 end as ms
          from given g, generate_series(1, $2::int) n where random() < 0.9`, [w.questionIds, each, most, QUESTIONS, seed]);
    await s.query(`insert into public.attempt_items (id, attempt_id, student_id, assignment_id, objective_id, question_id, position, choice_order, issued_at)
        select item_id, attempt_id, student_id, assignment_id, $1, question_id, n, '{}', now() - interval '20 days' + n * interval '1 hour' from made`, [w.objectiveId]);
    await s.query(`insert into public.question_responses (attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id, selected_choice_id, is_correct, answered_at, response_seq, response_ms)
        select item_id, attempt_id, assignment_id, student_id, $1, question_id, (select id from public.question_choices ch where ch.question_id = made.question_id limit 1),
               right_answer, now() - interval '20 days' + n * interval '1 hour', n, ms from made`, [w.objectiveId]);
    // Dismissed part of the way through: across classes by the teacher and by a co-teacher, and for one practice.
    await s.query(`insert into public.watch_dismissals (teacher_id, student_id, dismissed_at)
        select who, st, now() - interval '20 days' + 6 * interval '1 hour' from unnest($1::uuid[], $2::uuid[]) as x(who, st)`,
      [[w.t, w.people.co], [w.students[2], w.students[3]]]);
    await s.query(`insert into public.watch_dismissals (teacher_id, student_id, assignment_id, dismissed_at) values ($1, $2, $3, now() - interval '20 days' + 6 * interval '1 hour')`,
      [w.t, w.students[4], w.given[0].id]);
  });
}

const rows = async (uid, schema, view) => (await s.as(uid, `select to_jsonb(v)::text as r from ${schema}.${view} v`)).map((r) => r.r).sort();

test('every row is the same as before, for everyone', async () => {
  const seen = Object.fromEntries(VIEWS.map((v) => [v, {}]));
  for (const [i, [each, most]] of [[45, 7], [30, 300], [50, 20000], [24, 40]].entries()) {
    await answers(i + 1, each, most);
    for (const [who, uid] of Object.entries({ ...w.people, pupil: w.pupil })) {
      for (const view of VIEWS) {
        const now = await rows(uid, 'public', view);
        assert.deepEqual(now, await rows(uid, 'flags_before', view), `${view}, ${who}, answers ${i + 1}`);
        seen[view][who] = (seen[view][who] ?? 0) + now.length;
      }
    }
  }
  // The made-up answers do raise flags, and only for people who teach or help with the class.
  for (const view of VIEWS) {
    for (const who of ['teacher', 'co', 'coOne', 'helper', 'helperOne']) assert.ok(seen[view][who] > 0, `${view}: ${who} sees some`);
    for (const who of ['past', 'stranger', 'student', 'observer', 'pupil']) assert.equal(seen[view][who], 0, `${view}: ${who} sees none`);
    assert.ok(seen[view].coOne < seen[view].co, `${view}: one period's co-teacher sees less than the whole class`);
  }
});

test('access is as before: they run as the person asking, and only signed-in people may read them', async () => {
  const views = await s.owner(`select relname, reloptions::text as options, has_table_privilege('authenticated', oid, 'select') as read,
      has_table_privilege('authenticated', oid, 'insert, update, delete') as write, has_table_privilege('anon', oid, 'select') as anon
      from pg_class where oid = any ($1::regclass[]) order by relname`, [VIEWS.map((v) => `public.${v}`)]);
  assert.deepEqual(views, VIEWS.map((relname) => ({ relname, options: '{security_invoker=true}', read: true, write: false, anon: false })));
});

test('many answers: the flags come well inside the 8 seconds a page may take', async () => {
  // About 21,600 answers. Before: over 15 seconds. Now: under half a second.
  await answers(9, 400, 20000);
  await s.owner('analyze public.question_responses');
  const start = Date.now();
  for (const view of VIEWS) await rows(w.t, 'public', view);
  assert.ok(Date.now() - start < 5000, `took ${Date.now() - start} ms`);
});

// Last: moving a student carries progress over, which holds on to the made-up answers.
test('a student who left, came back or moved period: the same rows as before, and no answer is without its progress row', async () => {
  await answers(5, 45, 300);
  const [p1, p2] = w.c.periods;
  const flagged = (await s.as(w.t, 'select student_id, class_id from public.student_struggling')).filter((r) => r.class_id === p1.id);
  const [left, back, moved] = [...new Set(flagged.map((r) => r.student_id))];
  assert.ok(moved, 'three students of the first period have a flag to keep or lose');
  await call(w.t, 'remove_student($1, $2)', [p1.id, left]);
  await call(w.t, 'remove_student($1, $2)', [p1.id, back]);
  await s.as(back, 'select public.join_class($1)', [p1.code]);
  await call(w.t, 'move_student_period($1, $2, $3)', [moved, p1.id, p2.id]);
  for (const [who, uid] of Object.entries(w.people)) {
    for (const view of VIEWS) assert.deepEqual(await rows(uid, 'public', view), await rows(uid, 'flags_before', view), `${view}, ${who}`);
  }
  assert.ok((await s.as(w.t, 'select 1 from public.student_struggling where student_id = $1', [back])).length > 0, 'the one who came back is there');
  // student_struggling starts from the progress rows. The database keeps one for every answer:
  // each table's rows need their row in the next, and none can be deleted first.
  const needs = await s.owner(`select conrelid::regclass::text || ' > ' || confrelid::regclass::text as link from pg_constraint
      where contype = 'f' and convalidated and confdeltype = 'r' and conname = any ($1::text[]) order by 1`,
    [['question_responses_item_fk', 'attempt_items_attempt_fk', 'practice_attempts_progress_fk']]);
  assert.deepEqual(needs.map((n) => n.link.replaceAll('public.', '')),
    ['attempt_items > practice_attempts', 'practice_attempts > assignment_progress', 'question_responses > attempt_items']);
});
