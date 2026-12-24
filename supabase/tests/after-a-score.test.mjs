// After a score (migration 20270610120000_mastery_lab_after_a_score.sql,
// docs/after-score-design.md): the skills that cost points, practicing them,
// points back, the settings and their course defaults, and who can see what.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('after-a-score');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const key = async (q) => (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [q]))[0].id;
const wrong = async (q) =>
  (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                   where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [q]))[0].id;

// A quiz of 10 points in P1: two questions on Moles (4 points), one on Gases
// (4), one "Only on this assessment" (2). Each skill has a bank beside them.
async function setup({ settings = { practice_missed: true }, bank = 8, release = 'on_submit', showAnswers = false, graded = true } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const skill = async (title) => (await one(t, 'select public.create_objective($1, null, null, $2, null) as id', [c.courseId, title])).id;
  const question = async (skillId, prompt) => {
    const { id } = await one(t, 'select public.create_question($1, $2, $3::text[], 1, null) as id', [skillId, prompt, CHOICES]);
    await s.as(t, 'select public.activate_question($1)', [id]);
    return id;
  };
  const moles = await skill('Moles');
  const gases = await skill('Gases');
  const onTest = [await question(moles, 'Test moles 1'), await question(moles, 'Test moles 2'), await question(gases, 'Test gases 1')];
  for (let i = 0; i < bank; i += 1) {
    await question(moles, `Moles ${i}`);
    await question(gases, `Gases ${i}`);
  }
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 test', 'test') as id", [c.courseId]);
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [testId, JSON.stringify([
    { kind: 'question', question_id: onTest[0], points: 2 },
    { kind: 'question', question_id: onTest[1], points: 2 },
    { kind: 'question', question_id: onTest[2], points: 4 },
  ])]);
  await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 2)', [testId, 'Only here', CHOICES]);
  if (settings) await s.as(t, 'select public.save_assessment_settings($1, $2)', [testId, JSON.stringify(settings)]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', $5, '{}', $3, $4) as id`,
    [testId, p1.id, release, showAnswers, graded],
  );
  return { t, c, p1, a, b, moles, gases, testId, aaId, onTest };
}

/** Sits the quiz, getting these prompts wrong. */
async function sit(uid, aaId, wrongOn = []) {
  const st = (await one(uid, 'select public.start_assessment_attempt($1, null) as r', [aaId])).r;
  for (const q of st.paper) {
    const pick = wrongOn.includes(q.prompt) ? await wrong(q.question_id) : await key(q.question_id);
    await s.as(uid, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q.question_id, pick]);
  }
  await s.as(uid, 'select public.submit_assessment_attempt($1)', [st.attempt_id]);
  return st.attempt_id;
}
const mine = async (uid, aaId) => (await one(uid, 'select public.my_missed_skills($1) as r', [aaId])).r;
const next = async (uid, aaId, skill, swap = false) => (await one(uid, 'select public.next_missed_card($1, $2, $3) as r', [aaId, skill, swap])).r;
const cardQuestion = async (id) => (await s.owner('select question_id as id from public.missed_practice_cards where id = $1', [id]))[0].id;
async function answer(uid, aaId, skill, right = true) {
  const card = await next(uid, aaId, skill);
  const q = await cardQuestion(card.item_id);
  return (await one(uid, 'select public.answer_missed_card($1, $2) as r', [card.item_id, right ? await key(q) : await wrong(q)])).r;
}
async function finish(uid, aaId, skill) {
  let last;
  for (let i = 0; i < 4; i += 1) last = await answer(uid, aaId, skill);
  assert.equal(last.finished_now, true);
  return last;
}
const score = async (uid, aaId) =>
  one(uid, 'select score_percent::float as pct, points_earned::float as pts from public.my_tests where assessment_assignment_id = $1', [aaId]);
const cell = async (t, aaId, st) =>
  one(t, 'select score_percent::float as pct, points_earned::float as pts from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, st]);
const change = (t, testId, set) => s.as(t, 'select public.save_assessment_settings($1, $2)', [testId, JSON.stringify(set)]);

test('settings: off to start, on a new assessment from the course defaults, copied with a duplicate, checked', async () => {
  const { t, c, testId } = await setup({ settings: null });
  const row = async (id) =>
    (await s.owner('select practice_missed, points_back, points_back_days, points_back_from is not null as "from" from public.assessments where id = $1', [id]))[0];
  assert.deepEqual(await row(testId), { practice_missed: false, points_back: 0, points_back_days: 7, from: false });

  await s.as(t, 'select public.save_course_defaults($1, $2, $3)', [c.courseId, 'assessment', JSON.stringify({ practice_missed: true, points_back: 50, points_back_days: 14 })]);
  assert.deepEqual(await row(testId), { practice_missed: false, points_back: 0, points_back_days: 7, from: false }, 'one already made stays');
  const { id: made } = await one(t, "select public.create_test($1, null, 'Next', 'quiz') as id", [c.courseId]);
  assert.deepEqual(await row(made), { practice_missed: true, points_back: 50, points_back_days: 14, from: true });

  await change(t, made, { points_back: 100, points_back_days: null });
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [made]);
  assert.deepEqual(await row(copy), { practice_missed: true, points_back: 100, points_back_days: null, from: true });

  await rejects(change(t, made, { points_back: 60 }), '22023');
  await rejects(change(t, made, { points_back_days: 5 }), '22023');
  await rejects(change(t, made, { practice_missed: 'yes' }), '22023');
  const other = await createTeacher(s, admin);
  await rejects(change(other, made, { points_back: 50 }), '42501');
});

test('skills that cost points: shown with practice off, most points first; positions only with the answers; none before the score', async () => {
  const { t, a, b, moles, gases, testId, aaId } = await setup({ settings: null });
  assert.equal(await mine(a, aaId), null, 'not taken yet');
  await sit(a, aaId, ['Test moles 1', 'Test gases 1', 'Only here']);
  const m = await mine(a, aaId);
  assert.equal(m.practice, false);
  assert.deepEqual(m.skills.map((k) => [k.id, k.title, k.lost, k.possible, k.missed, k.questions, k.positions]), [
    [gases, 'Gases', 4, 4, 1, 1, null],
    [moles, 'Moles', 2, 4, 1, 2, null],
  ]);
  assert.equal(m.other_lost, 2, 'questions with no skill');
  await rejects(next(a, aaId, moles), '22023');
  await sit(b, aaId);
  assert.deepEqual((await mine(b, aaId)).skills, []);

  // Scores held back: nothing.
  const held = await setup({ release: 'manual' });
  await sit(held.a, held.aaId, ['Test moles 1']);
  assert.equal(await mine(held.a, held.aaId), null);
  await rejects(next(held.a, held.aaId, held.moles), '42501');
  await s.as(held.t, 'select public.release_test_results($1)', [held.aaId]);
  assert.equal((await mine(held.a, held.aaId)).skills.length, 1);
  assert.ok(t && testId);
});

test('practice: new questions only, never the assessment\'s; one at a time; done at 4 of the last 5 right', async () => {
  const { a, b, moles, gases, aaId, onTest } = await setup();
  await sit(a, aaId, ['Test moles 1', 'Test gases 1']);
  await sit(b, aaId, ['Test gases 1']);
  const first = await next(a, aaId, moles);
  assert.equal((await next(a, aaId, moles)).item_id, first.item_id, 'the same one until it is answered');
  const text = JSON.stringify(first);
  assert.ok(!/correct|explanation/.test(text), 'nothing about the answer');
  assert.ok(!onTest.includes(await cardQuestion(first.item_id)));

  const swapped = await next(a, aaId, moles, true);
  assert.notEqual(swapped.item_id, first.item_id, 'switching away swaps it');
  await rejects(s.as(a, 'select public.answer_missed_card($1, $2)', [first.item_id, await key(await cardQuestion(first.item_id))]), '22023');

  const seen = new Set();
  const run = [true, false, false, true, true, true];
  for (const [i, right] of run.entries()) {
    const card = await next(a, aaId, moles);
    const q = await cardQuestion(card.item_id);
    assert.ok(!seen.has(q) && !onTest.includes(q), 'a new question each time');
    seen.add(q);
    const said = (await one(a, 'select public.answer_missed_card($1, $2) as r', [card.item_id, right ? await key(q) : await wrong(q)])).r;
    assert.equal(said.is_correct, right);
    assert.equal(said.finished, false, `not yet after ${i + 1}`);
  }
  const done = await answer(a, aaId, moles);
  assert.deepEqual(done.marks, [true, true, true, true, false]);
  assert.deepEqual([done.finished, done.finished_now, done.earned_now], [true, true, 0]);
  const after = await answer(a, aaId, moles, false);
  assert.deepEqual([after.finished, after.finished_now], [true, false], 'once finished, always finished');
  const m = await mine(a, aaId);
  assert.deepEqual(m.skills.map((k) => [k.title, k.started, k.finished]), [['Gases', false, false], ['Moles', true, true]]);

  // Not a skill that cost them points; not someone else's card; not a teacher or a stranger.
  await rejects(next(b, aaId, moles), '42501');
  const card = await next(a, aaId, gases);
  await rejects(s.as(b, 'select public.answer_missed_card($1, $2)', [card.item_id, await key(await cardQuestion(card.item_id))]), '42501');
  assert.equal((await s.as(b, 'select id from public.missed_practice_cards')).length, 0);
  const other = await setup();
  await rejects(next(other.a, aaId, moles), '42501');
  assert.equal(await mine(other.a, aaId), null);
});

test('too few questions: the skill still shows, with nothing to practice', async () => {
  const { a, moles, aaId } = await setup({ bank: 4 });
  await sit(a, aaId, ['Test moles 1']);
  assert.equal((await mine(a, aaId)).skills[0].ready, false);
  await rejects(next(a, aaId, moles), '22023');
});

test('practice alone never changes the score', async () => {
  const { t, a, moles, aaId } = await setup();
  await sit(a, aaId, ['Test moles 1']);
  await finish(a, aaId, moles);
  assert.deepEqual(await score(a, aaId), { pct: 80, pts: 8 });
  assert.deepEqual(await cell(t, aaId, a), { pct: 80, pts: 8 });
  assert.equal((await mine(a, aaId)).back, 0);
});

test('points back: a share of what each finished skill cost, everywhere the score is read; the teacher can change it', async () => {
  const { t, c, a, moles, gases, testId, aaId } = await setup({ settings: { practice_missed: true, points_back: 50 } });
  await sit(a, aaId, ['Test moles 1', 'Test gases 1', 'Only here']);
  let m = await mine(a, aaId);
  assert.deepEqual([m.share, m.open, m.back, m.score_percent], [50, true, 0, 20]);
  assert.deepEqual(m.skills.map((k) => k.worth), [2, 1]);
  let work = (await one(a, 'select public.my_missed_work($1) as r', [c.courseId])).r;
  assert.deepEqual([work.length, work[0].left, work[0].points, work[0].possible], [1, 2, 3, 10]);
  assert.equal((await finish(a, aaId, moles)).earned_now, 1);
  assert.deepEqual(await score(a, aaId), { pct: 30, pts: 3 });
  assert.deepEqual(await cell(t, aaId, a), { pct: 30, pts: 3 });
  const item = (await one(a, 'select public.my_class_grade($1) as r', [c.courseId])).r.items.find((i) => i.item_id === aaId);
  assert.deepEqual([Number(item.score_pct), Number(item.earned)], [30, 3], 'the class grade too');
  assert.equal((await finish(a, aaId, gases)).earned_now, 2);
  m = await mine(a, aaId);
  assert.deepEqual([m.back, m.points_earned, m.skills.map((k) => k.earned)], [3, 5, [true, true]]);
  work = (await one(a, 'select public.my_missed_work($1) as r', [c.courseId])).r;
  assert.deepEqual(work, []);

  // The paper's own score is untouched.
  const [{ pts }] = await s.owner('select points_earned::float as pts from public.assessment_attempt_scores where student_id = $1', [a]);
  assert.equal(pts, 2);

  // The teacher: who earned, then all of it, then none.
  assert.equal((await one(t, 'select public.points_back_earners($1) as n', [testId])).n, 1);
  const stats = (await one(t, 'select public.assessment_missed_stats($1) as r', [aaId])).r;
  assert.deepEqual(stats.students, [{ id: a, back: 3 }]);
  assert.deepEqual(stats.skills.map((k) => [k.lost, k.started, k.finished]), [[1, 1, 1], [1, 1, 1]]);
  await change(t, testId, { points_back: 100 });
  assert.deepEqual(await score(a, aaId), { pct: 80, pts: 8 }, 'the question with no skill never comes back');
  await change(t, testId, { points_back: 0 });
  assert.deepEqual(await score(a, aaId), { pct: 20, pts: 2 });
  const [{ n }] = await s.owner("select count(*)::int as n from public.assessment_assignment_changes where assignment_id = $1 and after ? 'points_back'", [aaId]);
  assert.equal(n, 2, 'each change is on record');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.assessment_missed_stats($1)', [aaId]), '42501');
  await rejects(s.as(other, 'select public.points_back_earners($1)', [testId]), '42501');
  await rejects(s.as(a, 'select public.assessment_missed_stats($1)', [aaId]), '42501');
});

test('points back: only in time, counted from when it was turned on; no limit; never on a score the teacher set or ungraded work', async () => {
  const { t, a, moles, gases, testId, aaId } = await setup({ settings: { practice_missed: true, points_back: 100, points_back_days: 3 } });
  const attempt = await sit(a, aaId, ['Test moles 1', 'Test gases 1']);
  await finish(a, aaId, moles);
  assert.equal((await score(a, aaId)).pts, 6);
  // As if everything but the finish were ten days earlier.
  await s.owner("update public.missed_practice_skills set scores_out_at = scores_out_at - interval '10 days' where student_id = $1", [a]);
  assert.equal((await score(a, aaId)).pts, 6, 'turned on just now: the time starts now');
  await s.owner('alter table public.assessments disable trigger assessments_points_back');
  await s.owner("update public.assessments set points_back_from = points_back_from - interval '10 days' where id = $1", [testId]);
  await s.owner('alter table public.assessments enable trigger assessments_points_back');
  assert.equal((await score(a, aaId)).pts, 4, 'too late');
  await change(t, testId, { points_back_days: 14 });
  assert.equal((await score(a, aaId)).pts, 6, 'more time');
  await change(t, testId, { points_back_days: null });
  assert.equal((await score(a, aaId)).pts, 6);
  assert.equal((await mine(a, aaId)).until, null);

  await s.as(t, 'select public.override_test_score($1, 70, $2)', [attempt, 'Set by hand']);
  assert.equal((await score(a, aaId)).pct, 70);
  const m = await mine(a, aaId);
  assert.deepEqual([m.share, m.back], [0, 0]);
  assert.equal((await finish(a, aaId, gases)).earned_now, 0, 'practice still works');

  const free = await setup({ settings: { practice_missed: true, points_back: 100 }, graded: false });
  await sit(free.a, free.aaId, ['Test moles 1']);
  assert.equal((await mine(free.a, free.aaId)).share, 0);
  await finish(free.a, free.aaId, free.moles);
  assert.equal((await score(free.a, free.aaId)).pts, 8);
});

test('the time to earn ends at 11:59 PM in the school\'s time zone', async () => {
  const [{ at }] = await s.owner(
    "select to_char(private.points_back_until(gen_random_uuid(), '2026-12-02 05:30+00', '2026-11-01 00:00+00', 7) at time zone 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI') as at");
  assert.equal(at, '2026-12-08 23:59');
});

test('answers count in the skill\'s level; ten different questions can make it proficient', async () => {
  const { t, c, a, moles, aaId } = await setup({ bank: 12 });
  await sit(a, aaId, ['Test moles 1']);
  const level = async (uid) =>
    one(uid, 'select status, answers, last10_correct from public.student_skill_status where course_id = $1 and student_id = $2 and objective_id = $3', [c.courseId, a, moles]);
  assert.equal(await level(a), undefined);
  await answer(a, aaId, moles);
  assert.deepEqual(await level(a), { status: 'developing', answers: 1, last10_correct: 1 });
  for (let i = 0; i < 9; i += 1) await answer(a, aaId, moles);
  assert.deepEqual(await level(t), { status: 'proficient', answers: 10, last10_correct: 10 });
});

test('a new attempt in progress, a removed student, an archived period: no practice', async () => {
  const { t, a, b, p1, moles, testId, aaId } = await setup();
  await s.as(t, 'select public.set_test_attempts($1, 2, $2)', [testId, 'none']);
  await sit(a, aaId, ['Test moles 1']);
  await sit(b, aaId, ['Test moles 1']);
  await s.as(a, 'select public.start_assessment_attempt($1, null)', [aaId]);
  assert.equal((await mine(a, aaId)).busy, true);
  await rejects(next(a, aaId, moles), '22023');
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, b]);
  assert.equal(await mine(b, aaId), null);
  await rejects(next(b, aaId, moles), '42501');
});

test('a score typed over the test in Grades stands: no points back until it\'s taken off', async () => {
  const { t, c, a, moles, testId, aaId } = await setup({ settings: { practice_missed: true, points_back: 50 } });
  await sit(a, aaId, ['Test moles 1', 'Test gases 1']);
  await finish(a, aaId, moles);
  assert.deepEqual(await score(a, aaId), { pct: 50, pts: 5 });
  const [{ id: activity }] = await s.owner('select id from public.activities where assessment_id = $1', [testId]);
  const type = (set) => s.as(t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: activity, student_id: a, set }])]);
  await type(70);
  const m = await mine(a, aaId);
  assert.deepEqual([m.practice, m.share, m.open, m.back, m.skills.map((k) => k.worth)], [true, 0, false, 0, [0, 0]]);
  const work = (await one(a, 'select public.my_missed_work($1) as r', [c.courseId])).r;
  assert.deepEqual([work[0].left, work[0].points], [1, 0], 'still there to practice');
  await type(null);
  assert.deepEqual([(await mine(a, aaId)).back, await score(a, aaId)], [1, { pct: 50, pts: 5 }]);
});

test('an observer reads what the student does about their skills, for a student they\'re linked to, and practices nothing', async () => {
  const { t, c, a, b, moles, aaId } = await setup({ settings: { practice_missed: true, points_back: 50 }, release: 'manual' });
  await sit(a, aaId, ['Test moles 1', 'Test gases 1']);
  const observe = async (student, label) => {
    const { r } = await one(student, 'select public.make_family_code() as r');
    const id = await createUser(s, label);
    assert.equal((await one(id, 'select public.link_family_code($1) as r', [r.code])).r.status, 'linked');
    return id;
  };
  const o = await observe(a, 'observer');
  const skills = async (who, student = a, course = c.courseId, id = aaId) =>
    (await one(who, 'select public.observer_missed_skills($1, $2, $3) as r', [student, course, id])).r;
  const work = async (who, student = a) => (await one(who, 'select public.observer_missed_work($1, $2) as r', [student, c.courseId])).r;
  assert.deepEqual([await skills(o), await work(o)], [null, []], 'not before the student');
  await s.as(t, 'select public.release_test_results($1)', [aaId]);
  await finish(a, aaId, moles);
  assert.equal((await skills(o)).skills.length, 2);
  assert.deepEqual(await skills(o), await mine(a, aaId));
  assert.deepEqual([(await work(o)).map((w) => w.left), await work(o)], [[1], (await one(a, 'select public.my_missed_work($1) as r', [c.courseId])).r]);

  // Nobody else: another student, a stranger, the teacher, an observer of someone else.
  for (const who of [b, await createUser(s, 'stranger'), t, await observe(b, 'other')]) {
    assert.deepEqual([await skills(who), await work(who)], [null, null]);
  }
  // A quiz that isn't in this class; asking through another class; the student's own functions.
  const y = await setup();
  assert.equal(await skills(o, a, c.courseId, y.aaId), null);
  assert.equal(await skills(o, a, y.c.courseId), null);
  assert.equal(await mine(o, aaId), null, 'nothing of their own');
  await rejects(next(o, aaId, moles), '42501');
  await rejects(s.as(o, 'select private.ask_missed_as_student($1, $2, null)', [a, c.courseId]), '42501');
  // Afterwards the observer is still themselves.
  await s.begin(o);
  try {
    await s.query('select public.observer_missed_skills($1, $2, $3), public.observer_missed_work($1, $2)', [a, c.courseId, aaId]);
    assert.equal((await s.query('select auth.uid() as uid'))[0].uid, o);
    assert.equal((await s.query('select 1 from public.missed_practice_skills')).length, 0);
  } finally {
    await s.rollback();
  }
  await s.as(admin, 'select public.remove_parent_link($1, $2)', [o, a]);
  assert.deepEqual([await skills(o), await work(o)], [null, null]);
});
