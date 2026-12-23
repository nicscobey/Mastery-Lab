// Quarters and the other semester choices, step 6 of
// docs/letter-grades-semesters-design.md: an admin's choices for the school or a
// class, which quarter work counts in, and no more hand-ins once a semester closes.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('quarters');
  admin = await createAdmin(s);
});
// The school's dates and settings are everyone's: leave none behind for the next file.
const reset = async () => {
  await s.owner('delete from public.semester_closings where course_id is not null');
  await s.owner('delete from public.semester_items where course_id is not null');
  await s.owner('delete from public.semester_grades where id is not null');
  await s.owner('delete from public.semester_grade_requests where id is not null');
  await s.owner('delete from public.term_dates where id is not null');
  await s.owner("update public.school_grading set semesters = '{}', semesters_draft = null where only_row");
};
beforeEach(reset);
after(async () => {
  await reset();
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
// Semester 1 ended two days ago.
const dates = (courseId = null) => s.as(admin, 'select public.save_term_dates($1, $2, $3, $4, $5)', [courseId, day(-20), day(-2), day(-1), day(5)]);
const grade = (id, percent, letter = null, hidden = []) => ({ student_id: id, percent, letter, detail: { categories: [], dropped: [] }, hidden });
const ready = (t, c, grades, term = 1) => s.as(t, 'select public.mark_semester_ready($1, $2, $3::jsonb)', [c, term, JSON.stringify(grades)]);
const close = async (c, term = 1) => (await one(admin, 'select public.close_semester($1, $2) as n', [c, term])).n;
const reopen = async (c, term = 1) => (await one(admin, 'select public.reopen_semester($1, $2) as n', [c, term])).n;
const ask = (t, c, g, term = 1) => s.as(t, 'select public.request_semester_update($1, $2, $3::jsonb)', [c, term, JSON.stringify(g)]);
const state = async (t, c) => (await one(t, 'select public.semester_state($1) as r', [c])).r;
const mine = async (a, c) => (await one(a, 'select public.my_semester_grades($1) as r', [c])).r;
const page = async () => (await one(admin, 'select public.admin_closing() as r')).r;

const setup = async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const [p] = c.periods;
  const a = await enrollStudent(s, p.code, 'ana');
  const b = await enrollStudent(s, p.code, 'ben');
  // In the class since the semester began, so its work is theirs.
  await s.begin(null);
  for (const [table, column] of [['class_enrollments', 'joined_at'], ['class_enrollment_events', 'occurred_at']]) {
    await s.query(`alter table public.${table} disable trigger user`);
    await s.query(`update public.${table} set ${column} = now() - interval '20 days' where class_id = $1`, [p.id]);
    await s.query(`alter table public.${table} enable trigger user`);
  }
  await s.commit();
  return { t, courseId: c.courseId, p, a, b };
};
/** A hand-in due `due` days from now, handed in by Ana, and scored when `points` is given. */
const handIn = async (x, due, points = null) => {
  const { id: work } = await one(x.t, "select public.new_hand_in($1, null, null, 'Lab report') as id", [x.courseId]);
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [work]);
  const { id } = await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, x.p.id, at(-15), at(due)]);
  const [{ id: version }] = await s.owner(
    `insert into public.hand_in_versions (assignment_id, class_id, teacher_id, student_id, version, handed_in_at, late, due_at, page_count)
     values ($1, $2, $3, $4, 1, now() - interval '10 days', false, $5, 1) returning id`, [id, x.p.id, x.t, x.a, at(due)]);
  const score = (n) => s.owner('insert into public.hand_in_grades (version_id, teacher_id, total, assignment_id, student_id, class_id) values ($1, $2, $3, $4, $5, $6)', [version, x.t, n, id, x.a, x.p.id]);
  if (points !== null) await score(points);
  const [{ id: act }] = await s.owner('select id from public.activities where hand_in_id = $1', [work]);
  return { work, id, act, score };
};

const DEFAULTS = { terms: 'semesters', carry_on: false, shares: null, year_grade: false, late_work: true };
const save = (rules, c = null) => s.as(admin, 'select public.save_semester_rules($1, $2::jsonb)', [c, JSON.stringify(rules)]);
const apply = (c = null) => s.as(admin, 'select public.apply_semester_rules($1)', [c]);
const use = async (rules, c = null) => {
  await save(rules, c);
  await apply(c);
};
// Quarter 1 ended ten days ago; Quarter 3 ends in two days.
const quarters = (c = null) => s.as(admin, 'select public.save_quarter_dates($1, $2, $3)', [c, day(-10), day(2)]);
const setupOf = async (x) => (await one(x.t, 'select public.class_grade_setup($1) as r', [x.courseId])).r;
beforeEach(async () => {
  await s.owner('delete from public.course_grading where course_id is not null');
});

test('the choices: an admin only, checked, saved as a draft, applied; a class can differ and go back', async () => {
  const x = await setup();
  await rejects(s.as(x.t, "select public.save_semester_rules(null, '{}')"), '42501');
  await rejects(s.as(x.t, 'select public.admin_semester_rules()'), '42501');
  await rejects(s.as(x.t, 'select public.save_quarter_dates(null, $1, $2)', [day(-10), day(2)]), '42501');
  await rejects(s.as(x.a, 'select public.apply_semester_rules(null)'), '42501');
  for (const bad of [{ terms: 'months' }, { shares: [40, 40, 10] }, { shares: [0, 0, 100] }, { shares: [50, 50] }, { shares: [33.5, 46.5, 20] }, { carry_on: 'yes' }, { extra: 1 }]) {
    await rejects(save(bad), '22023');
  }
  const view = async () => (await one(admin, 'select public.admin_semester_rules() as r')).r;
  assert.deepEqual([(await view()).settings, (await view()).draft], [DEFAULTS, null]);
  await save({ ...DEFAULTS, year_grade: true });
  assert.equal((await view()).draft.year_grade, true);
  assert.equal((await view()).settings.year_grade, false, 'not applied yet');
  await save(DEFAULTS);
  assert.equal((await view()).draft, null, 'the same as now: nothing waits');
  await use({ ...DEFAULTS, year_grade: true });
  await use({ late_work: false }, x.courseId);
  const rules = async (y) => (await one(y.t, 'select public.course_grading_view($1) as r', [y.courseId])).r;
  assert.deepEqual([(await rules(x)).semesters, (await rules(x)).own], [{ ...DEFAULTS, year_grade: true, late_work: false }, true]);
  await s.as(admin, 'select public.clear_course_grading($1)', [x.courseId]);
  assert.deepEqual([(await rules(x)).semesters.late_work, (await rules(x)).own], [true, false]);
});

test('quarters: work goes by its date, or where the teacher says; an exam only while it has a share', async () => {
  const x = await setup();
  await rejects(quarters(), '55000', /semester dates first/);
  await dates();
  const q1 = await handIn(x, -12);
  const q2 = await handIn(x, -5);
  const q3 = await handIn(x, 1);
  const q4 = await handIn(x, 4);
  assert.deepEqual((await setupOf(x)).item_parts, {}, 'no quarters');
  await use({ terms: 'quarters' });
  assert.equal((await setupOf(x)).terms.quarters, false, 'not until they have dates');
  await rejects(s.as(admin, 'select public.save_quarter_dates(null, $1, $2)', [day(-1), day(2)]), '22023', /inside Semester 1/);
  await quarters();
  const parts = async () => {
    const r = (await setupOf(x)).item_parts;
    return [q1, q2, q3, q4].map((i) => r[i.id]);
  };
  assert.deepEqual(await parts(), [11, 12, 13, 14]);
  const put = (i, p) => s.as(x.t, 'select public.set_item_term($1, $2)', [i.act, p]);
  await put(q4, 11);
  assert.deepEqual([(await parts())[3], (await setupOf(x)).item_terms[q4.id]], [11, 1]);
  await put(q4, 1);
  assert.equal((await parts())[3], 12, 'in Semester 1, with a later date: its last quarter');
  await rejects(put(q2, 21), '22023');
  await use({ terms: 'quarters', shares: [40, 40, 20] });
  await put(q2, 21);
  assert.deepEqual([(await parts())[1], (await setupOf(x)).item_terms[q2.id]], [21, 1]);
  const v = (await one(x.t, 'select public.item_term_view($1) as r', [q2.act])).r;
  assert.deepEqual([v.quarters, v.exam, v.counts_part, v.by_date], [true, true, 21, [12]]);
  await use({ terms: 'quarters', shares: [50, 50, 0] });
  assert.equal((await parts())[1], 12, 'no exam share: by its date');
  const mineOf = (await one(x.a, 'select public.my_class_grade($1) as r', [x.courseId])).r;
  assert.deepEqual([mineOf.items.find((i) => i.item_id === q1.id).part, mineOf.terms.rules.shares], [11, [50, 50, 0]]);
  // Semester dates the quarters don't fit clear them.
  await s.as(admin, 'select public.save_term_dates(null, $1, $2, $3, $4)', [day(-9), day(-2), day(-1), day(5)]);
  assert.equal((await setupOf(x)).terms.quarters, false);
});

test('a quarter closes by itself, and what closed holds the choices still', async () => {
  const x = await setup();
  await dates();
  await use({ terms: 'quarters' });
  await quarters();
  const q1 = await handIn(x, -12, 8);
  const q2 = await handIn(x, -5);
  assert.deepEqual((await state(x.t, x.courseId)).terms.map((t) => [t.term, t.ended, t.to_grade ?? null]), [
    [1, true, 1], [2, false, null], [11, true, 0], [12, true, 1], [13, false, null], [14, false, null],
  ]);
  await ready(x.t, x.courseId, [grade(x.a, 80, 'B−')], 11);
  await rejects(ready(x.t, x.courseId, [], 13), '55000', /not ended/);
  await close(x.courseId, 11);
  assert.deepEqual((await mine(x.a, x.courseId)).map((m) => [m.term, m.waiting, m.grade?.percent]), [[11, false, 80]]);
  await rejects(s.as(x.t, 'select public.set_item_term($1, 12)', [q1.act]), '55000', /closed/);
  await rejects(s.as(x.t, 'select public.set_item_term($1, 11)', [q2.act]), '55000', /closed/);
  assert.equal((await one(x.t, 'select public.item_term_view($1) as r', [q1.act])).r.closed, 11);
  // Its due date moves on; it stays in the closed quarter.
  await s.as(x.t, 'select public.update_hand_in_assignment($1, $2, $3, null)', [q1.id, at(-15), at(4)]);
  assert.deepEqual([(await setupOf(x)).item_parts[q1.id], (await setupOf(x)).item_terms[q1.id]], [11, 1]);
  await save({ terms: 'year' });
  await rejects(apply(), '55000', /reopen/);
  await rejects(s.as(admin, 'select public.save_quarter_dates(null, $1, $2)', [day(-8), day(2)]), '55000', /reopen/);
  await use({ terms: 'quarters', year_grade: true });
  await ready(x.t, x.courseId, [grade(x.a, 90)], 1);
  await close(x.courseId, 1);
  await reopen(x.courseId, 1);
  assert.equal((await setupOf(x)).item_parts[q1.id], 11, 'the quarter is still closed');
  await reopen(null, 11);
  await use({ terms: 'year' });
  assert.equal((await setupOf(x)).terms, null);
  assert.equal(await state(x.t, x.courseId), null);
});

test('no more hand-ins once the semester closes, when the school says so', async () => {
  const x = await setup();
  await dates();
  const old = await handIn(x, -5);
  const next = await handIn(x, 3);
  await ready(x.t, x.courseId, [grade(x.a, 80)]);
  await close(x.courseId);
  const lock = (i, uid = x.a) => s.owner('select private.lock_my_hand_in($1, $2)', [i.id, uid]);
  const closed = async (uid, i) => (await one(uid, 'select public.late_work_closed($1) as r', [i.id])).r;
  await lock(old);
  assert.equal(await closed(x.a, old), false);
  await use({ late_work: false });
  await rejects(lock(old), '55000', /semester this counted in is closed/);
  await lock(next);
  assert.deepEqual([await closed(x.a, old), await closed(x.a, next)], [true, false]);
  const other = await setup();
  assert.equal(await closed(other.a, old), false);
  await reopen(x.courseId);
  await lock(old);
});

test('an assessment, a graded lab and a hand-in can\'t be started, or finished, in it; a lab nobody assigned never can', async () => {
  const x = await setup();
  await dates();
  const labAct = (await one(x.t, "select public.add_lab_activity($1, null, 'titration') as id", [x.courseId])).id;
  const lab = (await one(x.t, 'select public.create_lab_assignment($1, $2, $3, $4, true) as id', [labAct, x.p.id, at(-6), at(-5)])).id;
  const quiz = (await one(x.t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [x.courseId])).id;
  await s.as(x.t, "select public.create_test_question($1, null, 'Q', $2, 1, null, 4)", [quiz, ['Right', 'W1', 'W2', 'W3']]);
  await s.as(x.t, 'select public.publish_test($1)', [quiz]);
  const quizId = (await one(x.t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'on_submit', false) as id", [quiz, x.p.id, at(-6), at(1)])).id;
  // The teacher counts the quiz in Semester 1, though it's still open.
  const [{ id: quizAct }] = await s.owner('select id from public.activities where assessment_id = $1', [quiz]);
  await s.as(x.t, 'select public.set_item_term($1, 1)', [quizAct]);
  const startLab = (uid, id) => one(uid, "select public.start_lab_attempt('titration', '1.0.0', 'guided'::public.lab_mode, true, $1) as r", [id]);
  const startQuiz = (uid) => one(uid, 'select public.start_assessment_attempt($1) as r', [quizId]);
  // Ben started the lab before it closed.
  await startLab(x.b, lab);
  await ready(x.t, x.courseId, [grade(x.a, 80), grade(x.b, 70)]);
  await close(x.courseId);
  await use({ late_work: false });
  await rejects(startLab(x.a, lab), '55000', /closed, so it can't be handed in/);
  await rejects(startQuiz(x.a), '55000', /closed, so it can't be handed in/);
  const [{ id: attempt }] = await s.owner("select id from public.lab_attempts where student_id = $1 and assignment_id = $2", [x.b, lab]);
  const finish = async () => {
    // As the hand-in function does it: with its rights, and Ben signed in.
    await s.begin(null);
    try {
      await s.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub: x.b, role: 'authenticated' }), x.b]);
      await s.query("update public.lab_attempts set status = 'handed_in', ended_at = now() where id = $1", [attempt]);
    } finally {
      await s.rollback();
    }
  };
  await rejects(finish(), '55000', /closed, so it can't be handed in/);
  await rejects(startLab(x.a, null), '42501', /only when a teacher assigns it/);
  await use({ late_work: true });
  await finish();
  await startLab(x.a, lab);
  await startQuiz(x.a);
});
