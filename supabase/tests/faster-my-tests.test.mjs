// faster-my-tests (migration 20270218120000_mastery_lab_faster_my_tests.sql):
// my_tests and the functions under it were rewritten to work each value out
// once. These tests check that nothing anyone sees changed: the old
// definitions are loaded into the schema before_change
// (lib/my-tests-before.sql), and every student's my_tests rows, and each
// rewritten function for every assessment, student and attempt, must be
// exactly the same as before, as the student, the teacher and the system.
// The cases: drafts, archived assessments and periods, not yet open, attempts
// used up, a student's own later Due and an extra attempt, extra time, the
// average of attempts, late deductions (and a waiver and an override), results
// after close and by hand, and a student removed and added back.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let w;
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const POLICY = { missing_on: true, missing_percent: 50, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0 };

before(async () => {
  s = await Session.open('faster-my-tests');
  w = await world();
});
after(async () => {
  await s.close();
});

const key = async (q) => (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [q]))[0].id;
const wrong = async (q) =>
  (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                   where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [q]))[0].id;
// Starts, answers `right` questions right and the rest wrong, submits.
async function sit(uid, aaId, right) {
  const st = (await one(uid, 'select public.start_assessment_attempt($1, null) as r', [aaId])).r;
  assert.ok(st.attempt_id && st.paper, `started: ${JSON.stringify(st)}`);
  let i = 0;
  for (const q of st.paper) {
    await s.as(uid, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q.question_id, i < right ? await key(q.question_id) : await wrong(q.question_id)]);
    i += 1;
  }
  await s.as(uid, 'select public.submit_assessment_attempt($1)', [st.attempt_id]);
  return st.attempt_id;
}
// Fixture only: moves an assessment's period (and its attempts) back in time,
// with the change guards off for this one transaction.
async function moveBack(aaId, interval) {
  await s.begin();
  try {
    for (const table of ['assessment_assignments', 'assessment_attempts']) await s.query(`alter table public.${table} disable trigger user`);
    await s.query(`update public.assessment_assignments set opens_at = opens_at - $2::interval, closes_at = closes_at - $2::interval,
                          due_at = due_at - $2::interval where id = $1`, [aaId, interval]);
    await s.query(`update public.assessment_attempts set started_at = started_at - $2::interval, submitted_at = submitted_at - $2::interval,
                          deadline_at = deadline_at - $2::interval, last_seen_at = last_seen_at - $2::interval where assignment_id = $1`, [aaId, interval]);
    for (const table of ['assessment_assignments', 'assessment_attempts']) await s.query(`alter table public.${table} enable trigger user`);
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

// One teacher, periods P1 and P2: a, b, c and e in P1, d in P2.
async function world() {
  const admin = await createAdmin(s);
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const st = {};
  for (const n of ['a', 'b', 'c', 'e']) st[n] = await enrollStudent(s, p1.code, n);
  st.d = await enrollStudent(s, p2.code, 'd');
  await s.as(t, 'select public.save_late_policy_draft($1, $2::jsonb)', [c.courseId, JSON.stringify(POLICY)]);
  await s.as(t, 'select public.apply_late_policy($1)', [c.courseId]);
  await s.as(t, 'select public.set_extra_time($1, $2, 1.5)', [c.courseId, st.c]);

  const made = {};
  async function quiz(name, { limit = null, publish = true, periods = [p1], release = 'on_submit', opens = '-1 hour', closes = '1 day' } = {}) {
    const { id } = await one(t, "select public.create_test($1, null, $2, 'quiz') as id", [c.courseId, name]);
    for (const prompt of ['Q1', 'Q2', 'Q3']) await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [id, prompt, CHOICES]);
    if (limit) await s.as(t, "select public.update_test($1, $2, 'quiz', null, $3, true, true)", [id, name, limit]);
    made[name] = { testId: id };
    if (!publish) return made[name];
    await s.as(t, 'select public.publish_test($1)', [id]);
    for (const p of periods) {
      const { aa } = await one(t, `select public.assign_test($1, $2, now() + $3::interval, now() + $4::interval, true, '{}', $5, false) as aa`,
        [id, p.id, opens, closes, release]);
      made[name][p.label] = aa;
    }
    return made[name];
  }

  // Two attempts allowed, highest counts: a sits twice, b once, c not at all; d in P2.
  const open = await quiz('Open', { periods: [p1, p2], limit: 30 });
  await s.as(t, 'select public.set_test_attempts($1, 2, $2)', [open.testId, 'none']);
  await sit(st.a, open.P1, 1);
  await sit(st.a, open.P1, 3);
  await sit(st.b, open.P1, 2);
  await sit(st.d, open.P2, 2);
  await sit(st.e, open.P1, 2);
  await s.as(t, 'select public.set_test_student_time($1, $2, 2.0)', [open.P1, st.b]);
  // The average of three attempts allowed.
  const avg = await quiz('Average');
  await s.as(t, 'select public.set_test_attempts($1, 3, $2)', [avg.testId, 'none']);
  await s.as(t, 'select public.set_test_attempt_counts($1, $2)', [avg.testId, 'average']);
  await sit(st.a, avg.P1, 1);
  await sit(st.a, avg.P1, 3);
  // One attempt: a and b use it up; b then gets their own later Due and an extra attempt.
  const used = await quiz('Used up');
  await sit(st.a, used.P1, 2);
  await sit(st.b, used.P1, 1);
  await s.as(t, "select public.allow_another_attempt($1, $2, now() - interval '1 hour', now() + interval '3 days')", [used.P1, st.b]);
  // Late: the Due was two days ago (the close is still ahead). b's is waived, a's score overridden.
  const late = await quiz('Late', { limit: 20 });
  await s.owner("update public.assessment_assignments set due_at = now() - interval '2 days' where id = $1", [late.P1]);
  const lateA = await sit(st.a, late.P1, 3);
  await sit(st.b, late.P1, 2);
  await sit(st.c, late.P1, 1);
  await s.as(t, 'select public.set_late_waiver($1, $2, $3, true)', ['assessment', late.P1, st.b]);
  await s.as(t, "select public.override_test_score($1, 90, 'Regraded')", [lateA]);
  // Results after close: closed 10 minutes ago for everyone but c (extra time: 30
  // more minutes), then one closed for all.
  const afterClose = await quiz('After close', { release: 'after_close', limit: 60 });
  await sit(st.a, afterClose.P1, 2);
  await sit(st.c, afterClose.P1, 3);
  await moveBack(afterClose.P1, '1 day 10 minutes');
  const allClosed = await quiz('All closed', { release: 'after_close' });
  await sit(st.a, allClosed.P1, 1);
  await moveBack(allClosed.P1, '10 days');
  // Results by hand: one released, one not.
  const manual = await quiz('By hand', { release: 'manual' });
  await sit(st.a, manual.P1, 2);
  const shown = await quiz('By hand, shown', { release: 'manual' });
  await sit(st.a, shown.P1, 2);
  await s.as(t, 'select public.release_test_results($1)', [shown.P1]);
  // Not open yet; a draft (never assigned); an archived period; an archived assessment.
  await quiz('Next week', { opens: '7 days', closes: '8 days' });
  await quiz('Draft', { publish: false });
  const archivedPeriod = await quiz('Archived period');
  await sit(st.a, archivedPeriod.P1, 2);
  await s.as(t, 'select public.set_test_period_archived($1, true)', [archivedPeriod.P1]);
  const archivedTest = await quiz('Archived assessment');
  await s.as(t, 'select public.set_test_archived($1, true)', [archivedTest.testId]);
  await s.owner('analyze');
  return { t, c, p1, p2, st, made };
}

const BEFORE = readFileSync(new URL('./lib/my-tests-before.sql', import.meta.url), 'utf8');
const BEFORE_GRADES = readFileSync(new URL('./lib/big-grades-before.sql', import.meta.url), 'utf8');
const REWRITTEN = ['test_student_multiplier(uuid, uuid)', 'test_student_close_at(uuid, uuid)', 'test_student_due_at(uuid, uuid)',
  'test_student_opens_at(uuid, uuid)', 'test_attempt_graded(uuid)', 'test_counted_attempt(uuid, uuid)', 'test_counted_score(uuid, uuid)',
  // faster-big-grades (20270305120000).
  'test_attempt_score(uuid)', 'late_policy(uuid)', 'late_waived(text, uuid, uuid)', 'test_attempts_used(uuid, uuid)', 'test_results_close(uuid)'];
// Runs fn as uid (null: the system) with the old definitions loaded, all in one
// transaction that is rolled back: the old copies, and the right to call the
// private functions directly to compare them, never outlive it.
async function withBefore(uid, fn) {
  await s.query('begin');
  try {
    await s.query(BEFORE);
    await s.query(BEFORE_GRADES);
    for (const f of REWRITTEN) await s.query(`grant execute on function private.${f} to authenticated`);
    if (uid) {
      await s.query('set local role authenticated');
      await s.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`,
        [JSON.stringify({ sub: uid, role: 'authenticated' }), uid]);
    }
    return await fn();
  } finally {
    await s.rollback();
  }
}

const sortRows = (rows) => rows.sort((x, y) => String(x.assessment_assignment_id).localeCompare(String(y.assessment_assignment_id)));

// The student's own list, before and after, read in one transaction (the same now()).
function lists(uid) {
  return withBefore(uid, async () => ({
    // Excused work (20270221120000) added a last column, false for everyone here; the rest must be as before.
    now: sortRows(await s.query('select * from public.my_tests')).map(({ excused, ...row }) => {
      assert.equal(excused, false);
      return row;
    }),
    was: sortRows(await s.query('select * from before_change.my_tests')),
  }));
}

// Every rewritten function, for every period's assessment and every student
// (and every attempt), as `uid` (null: the system).
async function functionsDiffer(uid) {
  const pairs = await s.owner(
    `select aa.id as aa, ce.student_id as st from public.assessment_assignments aa
       join public.class_enrollments ce on ce.class_id in (select id from public.classes where course_id = $1)
      where aa.class_id in (select id from public.classes where course_id = $1)`, [w.c.courseId]);
  const attempts = await s.owner(
    `select id from public.assessment_attempts where class_id in (select id from public.classes where course_id = $1)`, [w.c.courseId]);
  const differ = [];
  await withBefore(uid, async () => {
    for (const { aa, st } of pairs) {
      for (const fn of ['test_student_multiplier', 'test_student_close_at', 'test_student_due_at', 'test_student_opens_at', 'test_counted_attempt']) {
        const [{ now, was }] = await s.query(`select private.${fn}($1, $2)::text as now, before_change.${fn}($1, $2)::text as was`, [aa, st]);
        if (now !== was) differ.push({ fn, aa, st, now, was });
      }
      const now = await s.query('select * from private.test_counted_score($1, $2)', [aa, st]);
      const was = await s.query('select * from before_change.test_counted_score($1, $2)', [aa, st]);
      if (JSON.stringify(now) !== JSON.stringify(was)) differ.push({ fn: 'test_counted_score', aa, st, now, was });
    }
    for (const { id } of attempts) {
      const now = await s.query('select * from private.test_attempt_graded($1)', [id]);
      const was = await s.query('select * from before_change.test_attempt_graded($1)', [id]);
      if (JSON.stringify(now) !== JSON.stringify(was)) differ.push({ fn: 'test_attempt_graded', id, now, was });
    }
  });
  return { differ, checked: pairs.length * 6 + attempts.length };
}

const row = (rows, aaId) => rows.find((r) => r.assessment_assignment_id === aaId);

test('every student sees exactly the same list as before', async () => {
  for (const [name, uid] of Object.entries(w.st)) {
    const { now, was } = await lists(uid);
    assert.ok(was.length > 0, `${name} has assessments`);
    assert.deepEqual(now, was, `${name}'s my_tests`);
  }
});

test('the cases are really there: drafts and archived left out, not open yet, used up, own later Due, extra attempt, average, late', async () => {
  const { now } = await lists(w.st.a);
  const titles = now.map((r) => r.title);
  for (const gone of ['Draft', 'Archived period', 'Archived assessment']) assert.ok(!titles.includes(gone), `${gone} isn't listed`);
  assert.equal(row(now, w.made['Next week'].P1).status, 'upcoming');
  const used = row(now, w.made['Used up'].P1);
  assert.deepEqual([used.attempts_used, used.attempts_allowed, used.another_attempt], [1, 1, false], 'a used up the one attempt');
  const avg = row(now, w.made.Average.P1);
  assert.equal(avg.attempt_counts, 'average');
  assert.equal(Number(avg.score_percent), 66.67, 'the average of 1 of 3 and 3 of 3');
  const lateRow = row(now, w.made.Late.P1);
  assert.equal(lateRow.late, true);
  assert.equal(Number(lateRow.score_percent), 90, 'overridden: no late deduction on an override');
  assert.equal(row(now, w.made['By hand'].P1).released, false);
  assert.equal(row(now, w.made['By hand, shown'].P1).released, true);
  assert.equal(row(now, w.made['All closed'].P1).released, true);
  assert.equal(row(now, w.made['After close'].P1).released, false, "c's extra time is still running");

  const b = (await lists(w.st.b)).now;
  const bUsed = row(b, w.made['Used up'].P1);
  assert.deepEqual([bUsed.attempts_used, bUsed.attempts_allowed, bUsed.another_attempt], [1, 2, true], "b's extra attempt");
  assert.ok(new Date(bUsed.my_close_at) > new Date(Date.now() + 2 * 24 * 3600 * 1000), "b's own later Due");
  assert.equal(row(b, w.made.Late.P1).late_deduction !== null && Number(row(b, w.made.Late.P1).late_deduction), 0, "b's late work is waived");
  const c = (await lists(w.st.c)).now;
  assert.ok(Number(row(c, w.made.Late.P1).late_deduction) > 0, "c's late work loses points");
  assert.equal(row(c, w.made.Late.P1).my_time_limit_minutes, 30, "c's extra time (1.5x of 20 minutes)");
});

test('each rewritten function gives the same answer for every period, student and attempt: as the system, the teacher and each student', async () => {
  for (const [who, uid] of [['system', null], ['teacher', w.t], ...Object.entries(w.st)]) {
    const { differ, checked } = await functionsDiffer(uid);
    assert.ok(checked > 100, `${who}: checked ${checked}`);
    assert.deepEqual(differ, [], `${who}: differences`);
  }
});

test('a student removed sees nothing, and added back sees the same list again, as before', async () => {
  const before = (await lists(w.st.e)).now;
  assert.ok(row(before, w.made.Open.P1)?.attempt_id, "e's attempt");
  await s.as(w.t, 'select public.remove_student($1, $2)', [w.p1.id, w.st.e]);
  const removed = await lists(w.st.e);
  assert.deepEqual(removed.now, []);
  assert.deepEqual(removed.was, []);
  assert.deepEqual((await functionsDiffer(w.st.e)).differ, []);
  await s.as(w.t, 'select public.restore_student($1, $2)', [w.p1.id, w.st.e]);
  const back = await lists(w.st.e);
  assert.deepEqual(back.now, back.was);
  assert.equal(row(back.now, w.made.Open.P1)?.attempt_id, row(before, w.made.Open.P1).attempt_id, 'the same attempt, kept');
});

test('the teacher\'s grades for the assessments are unchanged too (they use the same functions)', async () => {
  // test_gradebook_cells builds on test_counted_score; the functions above are
  // the same, so the cells are; this checks it end to end on one view.
  const cells = await s.as(w.t, 'select * from public.test_gradebook_cells order by assessment_assignment_id, student_id');
  assert.ok(cells.length > 10);
  const lateA = cells.find((x) => x.assessment_assignment_id === w.made.Late.P1 && x.student_id === w.st.a);
  assert.equal(Number(lateA.score_percent), 90);
});

// faster-big-grades (20270305120000): the view, and the functions it rewrote.
async function gradesDiffer(uid) {
  const items = (await s.owner(
    'select aa.id from public.assessment_assignments aa join public.classes c on c.id = aa.class_id where c.course_id = $1', [w.c.courseId])).map((r) => r.id);
  const attempts = (await s.owner(
    'select at.id from public.assessment_attempts at join public.classes c on c.id = at.class_id where c.course_id = $1', [w.c.courseId])).map((r) => r.id);
  return withBefore(uid, async () => {
    const order = 'order by assessment_assignment_id, student_id';
    const out = {
      now: { cells: await s.query(`select * from public.test_gradebook_cells ${order}`) },
      was: { cells: await s.query(`select * from before_change.test_gradebook_cells ${order}`) },
    };
    for (const [key, schema] of [['now', 'private'], ['was', 'before_change']]) {
      out[key].close = await s.query(`select id, ${schema}.test_results_close(id)::text as at from unnest($1::uuid[]) id order by id`, [items]);
      out[key].policy = await s.query(`select ${schema}.late_policy($1) as p`, [w.c.courseId]);
      out[key].scores = await s.query(`select id, x.* from unnest($1::uuid[]) id left join lateral ${schema}.test_attempt_score(id) x on true order by id`, [attempts]);
      out[key].perStudent = await s.query(
        `select i, st, ${schema}.test_attempts_used(i, st) as used, ${schema}.late_waived('assessment', i, st) as waived
           from unnest($1::uuid[]) i cross join unnest($2::uuid[]) st order by i, st`, [items, Object.values(w.st)]);
    }
    return out;
  });
}

test('Grades: every cell and every function under it is exactly as before, for the teacher, the system and each student', async () => {
  // More cases on top of the ones above: excused, paused, in progress, removed.
  const paused = (await one(w.st.d, 'select public.start_assessment_attempt($1, null) as r', [w.made.Open.P2])).r;
  assert.ok(paused.attempt_id);
  await s.as(w.t, 'select public.pause_student($1)', [paused.attempt_id]);
  const { id: activity } = await one(w.t, 'select id from public.activities where assessment_id = $1', [w.made.Average.testId]);
  await s.owner(
    'insert into public.excused_work (activity_id, student_id, teacher_id) select $1, $2, $3 on conflict do nothing', [activity, w.st.b, w.t]);
  await s.as(w.t, 'select public.remove_student($1, $2)', [w.p1.id, w.st.e]);
  try {
    const seen = await gradesDiffer(w.t);
    assert.deepEqual(seen.now, seen.was);
    const { cells } = seen.now;
    assert.ok(cells.length > 20, `${cells.length} cells`);
    for (const status of ['submitted', 'missing', 'excused', 'in_progress']) assert.ok(cells.some((c) => c.status === status), `a ${status} cell`);
    assert.ok(cells.some((c) => Number(c.late_deduction) > 0), 'a late deduction');
    assert.ok(cells.some((c) => c.enrollment_status === 'removed'), 'a removed student');
    assert.ok(cells.some((c) => c.attempt_counts === 'average' && Number(c.score_percent) === 66.67), 'an average');
    for (const [who, uid] of [['system', null], ...Object.entries(w.st)]) {
      const other = await gradesDiffer(uid);
      assert.deepEqual(other.now, other.was, who);
      assert.equal(other.now.cells.length, 0, `${who} sees no Grades cells`);
    }
  } finally {
    await s.as(w.t, 'select public.restore_student($1, $2)', [w.p1.id, w.st.e]);
  }
});
