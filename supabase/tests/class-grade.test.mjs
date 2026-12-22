// The class grade (docs/class-grade-design.md): what a student is given for
// their own Grades page and what their teacher is given are the same rows as
// the gradebook views, except scores not shared yet, which never reach the
// student. Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session, sleep } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('class-grade');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const hour = 3600_000;
const mine = async (uid, courseId) => (await one(uid, 'select public.my_class_grade($1) as r', [courseId])).r;
const theirs = async (t, courseId, student) => (await one(t, 'select public.student_class_grade($1, $2) as r', [courseId, student])).r;
const setupOf = async (t, courseId) => (await one(t, 'select public.class_grade_setup($1) as r', [courseId])).r;
const item = (r, id) => r.items.find((i) => i.item_id === id);
const CHOICES = ['Right', 'W1', 'W2', 'W3'];

async function handIn(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
  })]);
  return (await one(uid, 'select public.hand_in_work($1) as r', [aid])).r.version_id;
}

// Two periods, two weighted categories; in Period 1: a practice due in 4
// seconds, a quiz whose scores wait for the teacher, and a hand-in the same.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  await s.as(t, "select public.save_gradebook_categories($1, true, $2::jsonb, '{}'::jsonb)", [
    c.courseId, JSON.stringify([{ id: null, name: 'Practice', weight: 40 }, { id: null, name: 'Tests', weight: 60 }]),
  ]);
  const cats = await s.owner('select id, name from public.gradebook_categories where course_id = $1 order by position', [c.courseId]);
  const a = await enrollStudent(s, p1.code, 'ana');
  const b = await enrollStudent(s, p1.code, 'ben');
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const quiz = (await one(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId])).id;
  const q = (await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 4) as id', [quiz, 'Q', CHOICES])).id;
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const act = async (col, id) => (await s.owner(`select id from public.activities where ${col} = $1`, [id]))[0].id;
  await s.as(t, 'select public.set_item_category($1, $2)', [await act('review_id', review), cats[0].id]);
  await s.as(t, 'select public.set_item_category($1, $2)', [await act('assessment_id', quiz), cats[1].id]);
  const work = (await one(t, 'select public.new_hand_in($1, null, null, $2) as id', [c.courseId, 'Write-up'])).id;
  await s.as(t, 'select public.set_item_category($1, $2)', [await act('hand_in_id', work), cats[1].id]);
  return { t, c, p1, p2, cats, a, b, review, quiz, q, work, act };
}

const assignQuiz = async (x, release) => (await one(x.t,
  "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', $3, false) as id",
  [x.quiz, x.p1.id, release])).id;
async function sitQuiz(x, student, aa, right) {
  const r = (await one(student, 'select public.start_assessment_attempt($1) as r', [aa])).r;
  const [{ id }] = await s.owner(
    `select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
      where ch.question_id = $1 and (ch.id = k.correct_choice_id) = $2 order by ch.position limit 1`, [x.q, right]);
  await s.as(student, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, x.q, id]);
  await s.as(student, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
  return r.attempt_id;
}
// Closed just now: the students joined before it closed.
const closeQuiz = (aa) => s.owner(
  "update public.assessment_assignments set opens_at = now() - interval '2 hours', closes_at = now() where id = $1", [aa]);

test('a student gets their own rows, the same grades their teacher sees; practice counts once past due, Missing as 0', async () => {
  const x = await setup();
  const pa = await createAssignment(s, x.t, { reviewId: x.review, classId: x.p1.id, dueInSeconds: 6 });
  await practice(s, x.a, pa, 10);
  let r = await mine(x.a, x.c.courseId);
  assert.equal(r.weighted, true);
  assert.deepEqual(r.categories.map((c) => [c.name, Number(c.weight)]), [['Practice', 40], ['Tests', 60]]);
  assert.deepEqual(r.periods, [x.p1.id]);
  assert.equal(item(r, pa).category_id, x.cats[0].id);
  assert.equal(item(r, pa).title, 'Moles practice');
  await sleep(6500);
  for (const student of [x.a, x.b]) {
    r = await mine(student, x.c.courseId);
    const [view] = await s.as(x.t, 'select status, grade_pct::float as g from public.gradebook_cells where assignment_id = $1 and student_id = $2', [pa, student]);
    assert.deepEqual([item(r, pa).status, Number(item(r, pa).grade_pct)], [view.status, view.g]);
    assert.deepEqual((await theirs(x.t, x.c.courseId, student)).items, r.items, 'everything here is shared');
  }
  assert.deepEqual([item(r, pa).status, Number(item(r, pa).grade_pct)], ['missing', 0]);
  assert.equal(Number(item(await mine(x.a, x.c.courseId), pa).grade_pct), 100);
});

test('a quiz score not shared yet never reaches the student; once shared it does', async () => {
  const x = await setup();
  const aa = await assignQuiz(x, 'manual');
  await sitQuiz(x, x.a, aa, true);
  await closeQuiz(aa);
  const hidden = item(await mine(x.a, x.c.courseId), aa);
  assert.deepEqual(
    [hidden.status, hidden.released, hidden.grade_pct, hidden.score_pct, hidden.earned, hidden.possible, hidden.late_deduction],
    ['score_hidden', false, null, null, null, null, 0]);
  const seen = item(await theirs(x.t, x.c.courseId, x.a), aa);
  assert.deepEqual([seen.released, Number(seen.grade_pct)], [false, 100]);
  // A student who never took it is Missing: nothing to hide.
  assert.deepEqual([item(await mine(x.b, x.c.courseId), aa).status, Number(item(await mine(x.b, x.c.courseId), aa).grade_pct)], ['missing', 0]);
  const key = `${x.p1.id}:${await x.act('assessment_id', x.quiz)}:${x.a}`;
  assert.deepEqual((await setupOf(x.t, x.c.courseId)).hidden, [key]);
  await s.as(x.t, 'select public.release_test_results($1)', [aa]);
  assert.equal(Number(item(await mine(x.a, x.c.courseId), aa).grade_pct), 100);
  assert.deepEqual((await setupOf(x.t, x.c.courseId)).hidden, []);
});

test('a score shared while the quiz is still open reaches the student right away, with what the quiz is worth', async () => {
  const x = await setup();
  const aa = await assignQuiz(x, 'on_submit');
  await sitQuiz(x, x.a, aa, true);
  const i = item(await mine(x.a, x.c.courseId), aa);
  assert.deepEqual([i.status, i.released, Number(i.score_pct), Number(i.points)], ['submitted', true, 100, 4]);
});

test('points: practice and labs are worth 10 until their teacher changes them; a copy keeps them', async () => {
  const x = await setup();
  const act = await x.act('review_id', x.review);
  const worth = async (id) => Number((await setupOf(x.t, x.c.courseId)).item_points[id]);
  assert.equal(await worth(act), 10);
  assert.equal(await worth(await x.act('assessment_id', x.quiz)), 4);
  assert.equal(await worth(await x.act('hand_in_id', x.work)), 10);
  await s.as(x.t, 'select public.set_item_points($1, 25.5)', [act]);
  assert.equal(await worth(act), 25.5);
  const copy = (await one(x.t, 'select public.duplicate_review($1) as id', [x.review])).id;
  assert.equal(await worth(await x.act('review_id', copy)), 25.5);
  for (const bad of [0, -1, 1001, 1.234, null]) await rejects(s.as(x.t, 'select public.set_item_points($1, $2)', [act, bad]), '22023');
  // A quiz has its own points; and only the item's teacher may.
  await rejects(s.as(x.t, 'select public.set_item_points($1, 5)', [await x.act('assessment_id', x.quiz)]), '42501');
  await rejects(s.as(await createTeacher(s, admin), 'select public.set_item_points($1, 5)', [act]), '42501');
  await rejects(s.as(x.a, 'select public.set_item_points($1, 5)', [act]), '42501');
});

test('a hand-in looks the same to the student whether or not it has a hidden grade', async () => {
  const x = await setup();
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [x.work]);
  const aid = (await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [x.work, x.p1.id, at(-hour), at(24 * hour)])).id;
  const v = await handIn(x.a, aid);
  const before = item(await mine(x.a, x.c.courseId), aid);
  assert.equal(before.status, 'score_pending');
  const points = Number((await s.owner('select points from public.hand_ins where id = $1', [x.work]))[0].points);
  await s.as(x.t, "select public.save_hand_in_grade($1, '[]'::jsonb, $2, 'Nice')", [v, points / 2]);
  const after = item(await mine(x.a, x.c.courseId), aid);
  assert.deepEqual([after.status, after.grade_pct, after.score_pct, after.earned], ['score_pending', null, null, null]);
  assert.equal(Number(item(await theirs(x.t, x.c.courseId, x.a), aid).grade_pct), 50);
  await s.as(x.t, 'select public.release_hand_in_results($1)', [aid]);
  assert.equal(Number(item(await mine(x.a, x.c.courseId), aid).grade_pct), 50);
});

test('who may ask: the student for themselves, the class\'s teacher; everyone else is refused', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  const y = await setup();
  await rejects(mine(y.a, x.c.courseId), '42501');
  await rejects(mine(x.t, x.c.courseId), '42501');
  await rejects(theirs(other, x.c.courseId, x.a), '42501');
  await rejects(theirs(x.a, x.c.courseId, x.a), '42501');
  await rejects(theirs(x.t, x.c.courseId, y.a), '42501');
  await rejects(setupOf(other, x.c.courseId), '42501');
  await rejects(setupOf(x.a, x.c.courseId), '42501');
  await rejects(s.as(x.a, 'select private.class_grade_items($1, $2, $3)', [x.c.courseId, x.b, x.t]), '42501');
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.a]);
  await rejects(mine(x.a, x.c.courseId), '42501');
});

test('reading as the teacher ends with the function: afterwards the student is still themselves', async () => {
  const x = await setup();
  await createAssignment(s, x.t, { reviewId: x.review, classId: x.p1.id });
  await s.begin(x.a);
  try {
    await s.query('select public.my_class_grade($1)', [x.c.courseId]);
    const [{ uid, claims }] = await s.query("select auth.uid() as uid, current_setting('request.jwt.claims')::jsonb ->> 'sub' as claims");
    assert.deepEqual([uid, claims], [x.a, x.a]);
    assert.equal((await s.query('select 1 from public.gradebook_cells')).length, 0);
    assert.equal((await s.query('select 1 from public.class_enrollments where student_id <> $1', [x.a])).length, 0);
  } finally {
    await s.rollback();
  }
});

test('a student moved to another period keeps the work from the old one; one who joined after a due date isn\'t Missing', async () => {
  const x = await setup();
  const pa = await createAssignment(s, x.t, { reviewId: x.review, classId: x.p1.id, dueInSeconds: 3 });
  await sleep(3500);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.b]);
  await s.as(x.b, 'select public.join_class($1)', [x.p2.code]);
  const r = await mine(x.b, x.c.courseId);
  assert.deepEqual(r.periods, [x.p2.id]);
  assert.equal(item(r, pa).status, 'missing');
  const late = await enrollStudent(s, x.p1.code, 'late');
  assert.equal(item(await mine(late, x.c.courseId), pa), undefined);
});

test('work in a unit that isn\'t shown is listed only once it counts', async () => {
  const x = await setup();
  const unit = (await one(x.t, "select public.create_unit($1, 'Secret unit') as id", [x.c.courseId])).id;
  const quiz = (await one(x.t, "select public.create_test($1, $2, 'Secret quiz', 'quiz') as id", [x.c.courseId, unit])).id;
  await s.as(x.t, 'select public.create_test_question($1, null, $2, $3, 1, null, 4)', [quiz, 'Q', CHOICES]);
  await s.as(x.t, 'select public.publish_test($1)', [quiz]);
  await s.as(x.t, 'select public.set_item_category($1, $2)', [await x.act('assessment_id', quiz), x.cats[1].id]);
  await s.as(x.t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'manual', false)", [quiz, x.p1.id]);
  await s.owner('update public.units set hidden = true where id = $1', [unit]);
  assert.ok(!JSON.stringify(await mine(x.a, x.c.courseId)).includes('Secret'));
});

test('work that hasn\'t opened yet isn\'t listed for the student; the teacher has it', async () => {
  const x = await setup();
  const aa = (await one(x.t,
    "select public.assign_test($1, $2, now() + interval '1 day', now() + interval '2 days', true, '{}', 'manual', false) as id",
    [x.quiz, x.p1.id])).id;
  assert.equal(item(await mine(x.a, x.c.courseId), aa), undefined);
  assert.equal(item(await theirs(x.t, x.c.courseId, x.a), aa).status, 'not_started');
});

test('extra credit counts once its due date has passed, the same for both', async () => {
  const x = await setup();
  const pa = await createAssignment(s, x.t, { reviewId: x.review, classId: x.p1.id, dueInSeconds: 6 });
  await one(x.t, 'select public.save_star_extra_credit($1, null, $2::jsonb) as id', [
    x.c.courseId, JSON.stringify({ review_id: x.review, category_id: x.cats[0].id, points: 2, star_target: 5 })]);
  await practice(s, x.a, pa, 5);
  assert.deepEqual((await mine(x.a, x.c.courseId)).extra, []);
  assert.deepEqual((await setupOf(x.t, x.c.courseId)).extra, []);
  await sleep(6500);
  const [e] = (await mine(x.a, x.c.courseId)).extra;
  assert.deepEqual([Number(e.points), e.category_id], [2, x.cats[0].id]);
  assert.deepEqual((await setupOf(x.t, x.c.courseId)).extra.map((r) => [r.student_id, Number(r.points)]), [[x.a, 2]]);
});
