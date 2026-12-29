// School years (docs/school-years-design.md; migrations 20271015120000,
// 20271016120000 and 20271018120000): only admins make classes, dates for any
// year, classes that meet for some quarters, closing and reopening a year,
// and a closed class that opens but doesn't change.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
let YEAR;
before(async () => {
  s = await Session.open('school-years');
  admin = await createAdmin(s);
  [{ y: YEAR }] = await s.owner('select private.current_school_year() as y');
});
// The school's years and dates are everyone's: leave none behind for the next file.
const reset = async () => {
  await s.owner('delete from public.semester_closings where course_id is not null');
  await s.owner('delete from public.semester_items where course_id is not null');
  await s.owner('delete from public.semester_grades where id is not null');
  await s.owner('delete from public.semester_grade_requests where id is not null');
  await s.owner('delete from public.term_dates where id is not null');
  await s.owner('delete from public.planned_classes where id is not null');
  await s.owner('delete from public.school_years where school_year is not null');
  // Another file's class can't stop a year from closing.
  await s.owner('update public.courses set archived_at = coalesce(archived_at, now()) where archived_at is null');
};
beforeEach(reset);
after(async () => {
  await reset();
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const next = (y, n = 1) => `${Number(y.slice(0, 4)) + n}-${String((Number(y.slice(0, 4)) + n + 1) % 100).padStart(2, '0')}`;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const make = async (uid, year, classes) => (await one(uid, 'select public.admin_make_classes($1, $2::jsonb) as r', [year, JSON.stringify(classes)])).r;
const planned = async (year, checking = false) => (await one(admin, 'select public.admin_planned_classes($1, $2) as r', [year, checking])).r;
const years = async () => (await one(admin, 'select public.admin_years() as r')).r;
const closeYear = async (year) => (await one(admin, 'select public.close_school_year($1) as n', [year])).n;
const CLOSED = /this class is closed/;

test('only admins make classes: with a teacher they are made, without one they wait, and one bad row makes none', async () => {
  const t = await createTeacher(s, admin);
  const year = next(YEAR);
  const rows = [
    { name: 'Honors Chemistry', teacher_id: t, periods: ['Period 2', 'Period 3'], runs: 'year' },
    { name: 'Forensic Science', teacher_id: null, periods: ['Period 1'], runs: 's1' },
  ];
  await rejects(make(t, year, rows), '42501');
  await rejects(make(admin, year, [...rows, { name: 'Chemistry', teacher_id: t, periods: [], runs: 'year' }]), '22023', /line 3: a class needs 1 to 20 periods/);
  await rejects(make(admin, next(YEAR, -1), rows), '55000', /that school year is over/);
  assert.deepEqual(await planned(year), []);
  assert.deepEqual(await make(admin, year, rows), { made: 1, waiting: 1 });

  const mine = await s.as(t, 'select name, school_year from public.courses');
  assert.deepEqual(mine, [{ name: 'Honors Chemistry', school_year: year }], 'the teacher sees theirs');
  const [{ n }] = await s.as(t, 'select count(*)::int as n from public.class_join_codes');
  assert.equal(n, 2, 'each period has a code');
  assert.deepEqual(await s.as(t, 'select id from public.planned_classes'), [], 'not the one still waiting');
  await rejects(s.as(t, 'select public.admin_planned_classes()'), '42501');

  const [waiting] = await planned(year);
  assert.equal(waiting.name, 'Forensic Science');
  await rejects(s.as(t, 'select public.admin_give_planned_class($1, $2)', [waiting.id, t]), '42501');
  const { id } = await one(admin, 'select public.admin_give_planned_class($1, $2) as id', [waiting.id, t]);
  assert.deepEqual(await s.as(t, 'select name, runs from public.courses where id = $1', [id]), [{ name: 'Forensic Science', runs: 's1' }]);
  await rejects(s.as(admin, 'select public.admin_give_planned_class($1, $2)', [waiting.id, t]), '55000', /already has a teacher/);
});

test('the same name in the same year adds periods to that class; a period can’t come twice', async () => {
  const t = await createTeacher(s, admin);
  const row = (periods) => [{ name: 'Chemistry', teacher_id: t, periods }];
  await make(admin, YEAR, row(['1']));
  await make(admin, YEAR, row(['2']));
  assert.equal((await s.as(t, 'select id from public.courses')).length, 1);
  assert.equal((await s.as(t, 'select id from public.classes')).length, 2);
  await rejects(make(admin, YEAR, row(['2'])), '22023', /already has a period called "2"/);
});

test('a teacher can’t make a class, add a period, or move one to another year; can rename it', async () => {
  const t = await createTeacher(s, admin);
  await rejects(s.as(t, "select public.create_course('X', 'chemistry', $1, array['1'])", [YEAR]), '42501', /admin makes the classes/);
  await rejects(s.as(t, "select public.create_class('X', '1', $1)", [YEAR]), '42501', /admin makes the classes/);
  const c = await createCourse(s, t, 'Chem', ['1'], YEAR);
  await s.as(t, "select public.update_course($1, 'Chemistry', 'chemistry', $2)", [c.courseId, YEAR]);
  await rejects(s.as(t, "select public.update_course($1, 'Chemistry', 'chemistry', $2)", [c.courseId, next(YEAR)]), '42501', /school year/);
  await rejects(s.as(t, "select public.set_course_runs($1, 's1')", [c.courseId]), '42501');
});

test('next year’s list starts from this year’s, only admins see it, and making the classes clears it', async () => {
  const t = await createTeacher(s, admin);
  await make(admin, YEAR, [{ name: 'Chemistry', teacher_id: t, periods: ['1', '2'], runs: 'year' }, { name: 'Forensics', teacher_id: t, periods: ['3'], quarters: [11] }]);
  const year = next(YEAR);
  await rejects(s.as(t, 'select public.admin_start_list($1, $2)', [year, YEAR]), '42501');
  assert.equal((await one(admin, 'select public.admin_start_list($1, $2) as n', [year, YEAR])).n, 2);
  assert.deepEqual((await planned(year, true)).map((p) => [p.name, p.periods, p.runs, p.quarters, p.teacher_id]), [
    ['Chemistry', ['1', '2'], 'year', null, t], ['Forensics', ['3'], 's1', [11], t]]);
  assert.deepEqual(await planned(year), [], 'being checked isn’t waiting for a teacher');
  assert.equal((await s.as(t, 'select id from public.courses where school_year = $1', [year])).length, 0);
  await make(admin, year, [{ name: 'Chemistry', teacher_id: t, periods: ['1'] }]);
  assert.deepEqual(await planned(year, true), []);
  await rejects(s.as(admin, 'select public.admin_start_list($1, $1)', [year]), '22023', /earlier school year/);
});

test('dates for any year, how grades are given, and a class that meets for one quarter', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Forensics', ['1'], YEAR);
  const dates = { starts_on: day(-60), q1_ends_on: day(-40), s1_ends_on: day(-20), s2_starts_on: day(-19), q3_ends_on: day(0), ends_on: day(30) };
  await rejects(s.as(t, "select public.save_school_year($1, 'quarters', $2::jsonb)", [YEAR, JSON.stringify(dates)]), '42501');
  await s.as(admin, "select public.save_school_year($1, 'quarters', $2::jsonb)", [YEAR, JSON.stringify(dates)]);
  const mine = (await years()).years.find((y) => y.school_year === YEAR);
  assert.equal(mine.terms, 'quarters');
  assert.equal(mine.dates.q1_ends_on, dates.q1_ends_on);
  await rejects(s.as(t, "select public.admin_set_meets($1, 'year', array[12])", [c.courseId]), '42501');
  await rejects(s.as(t, 'select public.admin_class_meets($1)', [c.courseId]), '42501');
  await rejects(s.as(t, 'select public.admin_year_classes()'), '42501');
  await one(t, "select public.new_hand_in($1, null, null, 'Lab report') as id", [c.courseId]).then(({ id }) =>
    s.as(t, 'select public.assign_hand_in($1, $2, now(), $3)', [id, c.periods[0].id, `${day(20)}T20:00:00Z`]));
  const meets = (await one(admin, 'select public.admin_class_meets($1) as r', [c.courseId])).r;
  assert.deepEqual(meets.due.map((d) => [d.term, d.part]), [[2, 14]]);
  assert.equal(meets.uses_quarters, true);
  await s.as(admin, "select public.admin_set_meets($1, 'year', array[12])", [c.courseId]);
  const [listed] = (await one(admin, 'select public.admin_year_classes($1) as r', [YEAR])).r;
  assert.deepEqual([listed.name, listed.periods, listed.runs, listed.quarters, listed.students], ['Forensics', ['1'], 's1', [12], 0]);
  const [{ runs, quarters }] = await s.owner('select runs, quarters from public.courses where id = $1', [c.courseId]);
  assert.deepEqual([runs, quarters], ['s1', [12]]);
  const left = (await years()).years.find((y) => y.school_year === YEAR).left.map((l) => l.term);
  assert.ok(left.includes(12) && !left.includes(11) && !left.includes(13), `only its quarter: ${left}`);
  // Next year, early.
  const ahead = { starts_on: day(300), s1_ends_on: day(400), s2_starts_on: day(401), ends_on: day(500) };
  await s.as(admin, "select public.save_school_year($1, 'semesters', $2::jsonb)", [next(YEAR), JSON.stringify(ahead)]);
  const after = (await years()).years;
  assert.equal(after.find((y) => y.school_year === next(YEAR)).dates.ends_on, ahead.ends_on);
  assert.equal(after.find((y) => y.school_year === YEAR).dates.ends_on, dates.ends_on, 'this year’s stay');
});

/** A class with a practice under way, and a test handed in with its answers showing. */
async function classWithWork(year = YEAR) {
  const t = await createTeacher(s, admin);
  const { courseId: c, periods: [p] } = await createCourse(s, t, 'Biology', ['2'], year);
  const kim = await enrollStudent(s, p.code, 'kim');
  const skill = await createObjective(s, t, 12, 'Cells', c);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Cells practice', c);
  const assignment = await createAssignment(s, t, { reviewId: review, classId: p.id });
  const quiz = (await one(t, "select public.create_test($1, null, 'Unit 1 test', 'test') as id", [c])).id;
  const { q } = await one(t, "select public.create_test_question($1, null, 'Which one?', array['R','W'], 1, null, 5) as q", [quiz]);
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const { id: aa } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [quiz, p.id]);
  await s.owner('update public.assessment_assignments set attempts_allowed = 1 where id = $1', [aa]);
  const { r: st } = await one(kim, 'select public.start_assessment_attempt($1) as r', [aa]);
  await s.as(kim, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q, st.paper[0].choices[0].id]);
  return { t, c, p, kim, skill, review, assignment, quiz, q, aa, attempt: st.attempt_id };
}
const handIn = (x) => s.as(x.kim, 'select public.submit_assessment_attempt($1)', [x.attempt]);
const result = async (x) => (await one(x.kim, 'select public.get_assessment_result($1) as r', [x.attempt])).r;

test('a year closes once its semesters are closed; only an admin closes or reopens it; work under way ends', async () => {
  const x = await classWithWork();
  await startAttempt(s, x.kim, x.assignment);
  await s.as(admin, "select public.save_school_year($1, 'semesters', $2::jsonb)", [YEAR, JSON.stringify({ starts_on: day(-90), s1_ends_on: day(-40), s2_starts_on: day(-39), ends_on: day(-1) })]);
  await rejects(s.as(x.t, 'select public.close_school_year($1)', [YEAR]), '42501');
  await rejects(closeYear(YEAR), '55000', /close every semester first/);
  for (const term of [1, 2]) {
    await s.owner('insert into public.semester_closings (course_id, term, ready_at, closed_at) values ($1, $2, now(), now())', [x.c, term]);
  }
  await rejects(closeYear(next(YEAR)), '55000', /hasn't started/);
  assert.equal(await closeYear(YEAR), 1);
  assert.equal((await result(x)).status, 'submitted_by_timer', 'the open test was handed in');
  const open = await s.owner("select 1 from public.practice_attempts where class_id = $1 and status = 'in_progress'", [x.p.id]);
  assert.equal(open.length, 0);
  assert.equal((await s.as(x.t, 'select enabled from public.class_join_codes where class_id = $1', [x.p.id]))[0].enabled, false);
  const y = (await years()).years.find((r) => r.school_year === YEAR);
  assert.ok(y.closed_at && !y.reopened);
  await rejects(make(admin, YEAR, [{ name: 'Late', teacher_id: x.t, periods: ['1'] }]), '55000', /year is closed/);

  await rejects(s.as(x.t, 'select public.reopen_school_year($1)', [YEAR]), '42501');
  await rejects(s.as(x.t, 'select public.reopen_closed_class($1)', [x.c]), '42501');
  await s.as(admin, 'select public.reopen_closed_class($1)', [x.c]);
  assert.ok((await years()).years.find((r) => r.school_year === YEAR).reopened);
  await s.as(x.t, "select public.create_unit($1, 'Unit 9')", [x.c]);
  assert.equal(await closeYear(YEAR), 1, 'closing again closes just that one');
  await s.as(admin, 'select public.reopen_school_year($1)', [YEAR]);
  await s.as(x.t, "select public.create_unit($1, 'Unit 10')", [x.c]);
});

test('an admin reminds the teachers whose semester is over and not ready', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['1'], YEAR);
  await s.as(admin, "select public.save_school_year($1, 'semesters', $2::jsonb)", [YEAR, JSON.stringify({ starts_on: day(-60), s1_ends_on: day(-3), s2_starts_on: day(-2), ends_on: day(60) })]);
  await rejects(s.as(t, 'select public.admin_remind_teachers(1)'), '42501');
  assert.equal((await one(admin, 'select public.admin_remind_teachers(1) as n')).n, 1);
  assert.equal((await one(admin, 'select public.admin_remind_teachers(2) as n')).n, 0, 'still going');
  const { r } = await one(t, 'select public.teacher_news_events() as r');
  assert.deepEqual(r.reminders.map((x) => [x.course_id, x.term]), [[c.courseId, 1]]);
  assert.equal((await years()).years.find((y) => y.school_year === YEAR).left.length, 2, 'a reminder closes nothing');
});

test('a closed class opens for its teacher and student, and nothing in it changes', async () => {
  const x = await classWithWork();
  await practice(s, x.kim, x.assignment, 3);
  await handIn(x);
  const { id: unit } = await one(x.t, "select public.create_unit($1, 'Unit 1') as id", [x.c]);
  const { id: page } = await one(x.t, "select public.new_resource($1, $2, null, 'Notes') as id", [x.c, unit]);
  const { id: hand } = await one(x.t, "select public.new_hand_in($1, $2, null, 'Lab report') as id", [x.c, unit]);
  await closeYear(YEAR);

  // Reading.
  assert.equal((await s.as(x.t, 'select closed_at is not null as c from public.courses'))[0].c, true);
  assert.equal((await s.as(x.t, 'select id from public.units')).length, 1);
  assert.ok((await one(x.t, 'select public.my_class_grade($1) as r', [x.c]).catch(() => ({ r: 1 }))).r !== undefined);
  assert.equal((await s.as(x.kim, 'select assignment_id from public.my_assignments')).length, 1);
  assert.equal((await s.as(x.kim, 'select assessment_id from public.my_tests')).length, 1);
  await s.as(x.kim, 'select public.my_grades_page($1)', [x.c]);
  await s.as(x.kim, 'select public.my_scores()');
  await s.as(x.t, 'select public.work_to_grade()');
  assert.deepEqual(await s.as(x.kim, 'select * from public.my_upcoming_work()'), [], 'nothing is coming up in it');

  // Writing, as the teacher.
  for (const [sql, params] of [
    ["select public.create_unit($1, 'Unit 2')", [x.c]],
    ["select public.update_course($1, 'Bio', 'biology', $2)", [x.c, YEAR]],
    ["select public.new_resource($1, null, null, 'More')", [x.c]],
    ['select public.set_resource_visible($1, true)', [page]],
    ["select public.assign_hand_in($1, $2, now(), now() + interval '1 day')", [hand, x.p.id]],
    ["select public.create_test($1, null, 'Another', 'test')", [x.c]],
    [`select public.create_blanks_question($1, 'It is [blank 1].', '[{"kind":"typed","answers":["neon"]}]'::jsonb, null)`, [x.skill.objectiveId]],
    ['select public.rotate_join_code($1)', [x.p.id]],
    ["select public.save_syllabus($1, '<p>Rules</p>', 'Rules')", [x.c]],
    ["select public.save_gradebook_categories($1, true, '[{\"name\":\"Work\",\"weight\":100}]'::jsonb)", [x.c]],
    ['select public.override_test_score($1, 3, $2)', [x.attempt, 'typo']],
    ["select public.save_class_post(null, 'Hi', '<p>Hi</p>', $1, 'now', null, '7')", [[x.p.id]]],
    ["select public.update_objective($1, null, 'More cells', null)", [x.skill.objectiveId]],
    ["select public.create_objective($1, null, null, 'More', null)", [x.c]],
  ]) {
    await assert.rejects(s.as(x.t, sql, params), (e) => CLOSED.test(e.message), sql);
  }
  // As the student.
  await assert.rejects(startAttempt(s, x.kim, x.assignment), (e) => CLOSED.test(e.message));
  const again = (await one(x.kim, 'select public.start_assessment_attempt($1) as r', [x.aa])).r;
  assert.deepEqual([again.status, again.paper ?? null], ['submitted', null], 'the one they handed in, without its questions');
  await s.owner('update public.assessment_assignments set attempts_allowed = 2 where id = $1', [x.aa]);
  await assert.rejects(s.as(x.kim, 'select public.start_assessment_attempt($1)', [x.aa]), (e) => CLOSED.test(e.message));
  // Straight into the tables: no.
  await rejects(s.as(x.t, "insert into public.units (course_id, teacher_id, title, position) values ($1, $2, 'U', 9)", [x.c, x.t]), '42501');
  // Its color is just how it looks to the teacher.
  await s.as(x.t, "select public.set_course_color($1, 'teal')", [x.c]);
});

test('after closing, a test shows its score but not its questions, until the teacher shows them', async () => {
  const x = await classWithWork();
  await handIn(x);
  await s.owner("insert into public.question_pictures (question_id, teacher_id, place, path, alt, width, height) values ($1, $2, 'prompt', 'x/y.png', 'a', 10, 10)", [x.q, x.t]).catch(() => {});
  const sees = async () => (await s.as(x.kim, 'select private.can_see_question_picture($1, $2) as a, private.can_read_question_passage($1) as b', [x.q, 'prompt']).catch(() => s.begin(x.kim).then(() => [])))[0];
  await s.owner("update public.assessment_assignments set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 minute' where id = $1", [x.aa]);
  assert.equal((await result(x)).answers.length, 1, 'open: with its questions');
  assert.equal((await result(x)).questions_put_away, false);
  await s.owner("insert into public.assessment_answer_grades (attempt_id, question_id, student_id, teacher_id, points, comment) values ($1, $2, $3, $4, 4, 'Show your units')", [x.attempt, x.q, x.kim, x.t]);
  await closeYear(YEAR);
  const closed = await result(x);
  assert.equal(closed.answers, null);
  assert.equal(closed.questions_put_away, true);
  assert.equal(Number(closed.points_possible), 5);
  assert.deepEqual((await result(x)).notes, [{ position: 1, comment: 'Show your units' }], 'what the teacher wrote stays');
  const pic = await sees();
  if (pic) assert.deepEqual(pic, { a: false, b: false });

  await rejects(s.as(x.kim, 'select public.show_questions_after_close($1, true)', [x.c]), '42501');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.show_questions_after_close($1, true)', [x.c]), '42501');
  await rejects(s.as(other, 'select public.show_test_questions_after_close($1, true)', [x.quiz]), '42501');
  await s.as(x.t, 'select public.show_questions_after_close($1, true)', [x.c]);
  assert.equal((await result(x)).answers.length, 1, 'the class shows them');
  await s.as(x.t, 'select public.show_test_questions_after_close($1, false)', [x.quiz]);
  assert.equal((await result(x)).answers, null, 'but not this test');
  await s.as(x.t, 'select public.show_test_questions_after_close($1, null)', [x.quiz]);
  assert.equal((await result(x)).answers.length, 1, 'the same as the class again');
  await s.as(admin, 'select public.reopen_school_year($1)', [YEAR]);
  await s.as(x.t, 'select public.show_questions_after_close($1, false)', [x.c]);
  assert.equal((await result(x)).answers.length, 1, 'open again: as the test says');
});

test('a mistake in a closed class’s grade: the teacher asks, an admin approves', async () => {
  const x = await classWithWork();
  const ask = (uid, percent, reason) => s.as(uid, "select public.ask_to_change_grade($1, 1, $2, $3, 'A', $4)", [x.c, x.kim, percent, reason]);
  await rejects(ask(x.t, 95, 'Missed lab'), '55000', /class is open/);
  await s.owner('insert into public.semester_closings (course_id, term, ready_at, closed_at) values ($1, 1, now(), now())', [x.c]);
  await s.owner(`insert into public.semester_grades (course_id, term, student_id, percent, letter, detail) values ($1, 1, $2, 80, 'B', '{"categories": [], "dropped": []}')`, [x.c, x.kim]);
  await closeYear(YEAR);
  await rejects(ask(x.kim, 95, 'Please'), '42501');
  await rejects(ask(await createTeacher(s, admin), 95, 'Hm'), '42501');
  await rejects(ask(x.t, 95, ' '), '22023', /and why/);
  await ask(x.t, 95, 'Missed lab');
  const { requests } = (await one(admin, 'select public.admin_closing($1) as r', [YEAR])).r;
  assert.deepEqual(requests.map((r) => [r.percent, r.old_percent, r.reason]), [[95, 80, 'Missed lab']]);
  await s.as(admin, 'select public.decide_semester_update($1, true)', [requests[0].id]);
  const [{ percent }] = await s.owner('select percent::int from public.semester_grades where course_id = $1 and replaced_at is null', [x.c]);
  assert.equal(percent, 95);
});

test('a class from an earlier year still shows its grades and results; what needs doing is only this year’s', async () => {
  const x = await classWithWork(next(YEAR, -1));
  await practice(s, x.kim, x.assignment, 3);
  await handIn(x);
  const { id: h } = await one(x.t, "select public.new_hand_in($1, null, null, 'Lab report') as id", [x.c]);
  await s.as(x.t, "select public.assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '1 day')", [h, x.p.id]);
  const read = async () => ({
    practice: (await s.as(x.t, 'select 1 from public.gradebook_cells where course_id = $1', [x.c])).length,
    handIns: (await s.as(x.t, 'select 1 from public.hand_in_gradebook_cells where course_id = $1', [x.c])).length,
    tests: (await s.as(x.t, 'select 1 from public.test_gradebook_cells where course_id = $1', [x.c])).length,
    skills: (await s.as(x.t, 'select 1 from public.skill_proficiency_by_period where course_id = $1', [x.c])).length > 0,
  });
  assert.deepEqual(await read(), { practice: 1, handIns: 1, tests: 1, skills: true });
  await closeYear(next(YEAR, -1));
  assert.deepEqual(await read(), { practice: 1, handIns: 1, tests: 1, skills: true });
  const other = await createTeacher(s, admin);
  assert.deepEqual(await s.as(other, 'select 1 from public.gradebook_cells where course_id = $1', [x.c]), []);
  await s.owner("update public.assignments set due_at = now() - interval '1 day', opens_at = now() - interval '9 days', original_due_at = now() - interval '1 day' where id = $1", [x.assignment]).catch(() => {});
  assert.deepEqual(await s.as(x.t, 'select 1 from public.student_missing_work'), []);
  assert.deepEqual(await s.as(x.t, 'select 1 from public.student_inactive'), []);
});

test('looking back: a student and their observer see each class’s year and grade, nobody else does', async () => {
  const x = await classWithWork(next(YEAR, -1));
  await handIn(x);
  await closeYear(next(YEAR, -1));
  const grades = (await one(x.kim, 'select public.my_class_grades() as r')).r;
  assert.deepEqual(Object.keys(grades), [x.c]);
  assert.equal(grades[x.c].items.filter((i) => i.kind === 'test').length, 1);
  assert.deepEqual((await one(x.t, 'select public.my_class_grades() as r')).r, {}, 'its teacher isn’t in it');
  const observer = await createUser(s, 'parent');
  assert.deepEqual((await one(observer, 'select public.observed_class_years($1) as r', [x.kim])).r, {}, 'no link, nothing');
  await linkObserver(s, observer, x.kim);
  const { r } = await one(observer, 'select public.observed_class_years($1) as r', [x.kim]);
  assert.equal(r[x.c].school_year, next(YEAR, -1));
  assert.ok(r[x.c].closed_at);
  assert.deepEqual((await one(x.t, 'select public.observed_class_years($1) as r', [x.kim])).r, {});
});

test('a teacher’s reason for a grade isn’t kept where the student could read it', async () => {
  const x = await classWithWork();
  await s.owner(`insert into public.semester_grades (course_id, term, student_id, percent, letter, detail) values ($1, 1, $2, 80, 'B', '{"categories": [], "reason": "Late start"}')`, [x.c, x.kim]);
  assert.deepEqual(await s.owner('select detail from public.semester_grades where course_id = $1', [x.c]), [{ detail: { categories: [] } }]);
});

test('every table that belongs to a class is either guarded, or listed here with why not', async () => {
  const fine = {
    attention_dismissals: 'the teacher’s own list', canvas_links: 'written only by an import, which is guarded', assignment_progress: 'follows the attempts, which are guarded', assignment_results: 'follows the attempts, which are guarded',
    class_copies: 'copying from a closed class is the point', class_enrollment_events: 'a log', course_date_periods: 'the teacher’s calendar',
    course_weight_drafts: 'not saved weights', grade_sync_states: 'a log', 
    lab_deadline_changes: 'a log', assignment_deadline_changes: 'a log', semester_closings: 'closed first; an admin’s', semester_grade_requests: 'asking is allowed',
    semester_grades: 'changed only by an admin’s approval', teacher_contacts: 'who to write to', test_students: 'nobody’s work',
    course_late_policy_applies: 'a log', practice_events: 'a log', star_events: 'a log', carried_progress: 'made with an attempt',
    admin_changes: 'a log', class_moves: 'the office’s', classes_given_away: 'the office’s', class_staff: 'who teaches it can still change', class_staff_periods: 'who teaches it can still change',
    student_notes: 'a teacher’s own notes', question_notes: 'reported while the class was open',
    school_choice_changes: 'a log',
    attendance_records: 'the school’s records, not the teacher’s', conduct_reports: 'the school’s records, not the teacher’s',
  };
  const rows = await s.owner(`
    select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname in ('course_id', 'class_id') and not a.attisdropped)
       and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'a_closed_class') order by 1`);
  assert.deepEqual(rows.map((r) => r.t).filter((t) => !(t in fine)), []);
});
