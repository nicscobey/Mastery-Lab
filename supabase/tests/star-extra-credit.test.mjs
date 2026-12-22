// Game mode, step 3 (docs/game-mode-design.md, GS3): extra credit for stars.
// Its own item, worked out from stars when read: it never writes or changes a
// score, an attempt, a level or a practice's own grade.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { choiceFor, createAdmin, createAssignment, createCourse, createTeacher, dealCard, enrollStudent, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('star-extra-credit');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const { r: cats } = await one(t, 'select public.save_gradebook_categories($1, true, $2::jsonb, \'{}\'::jsonb) as r', [
    c.courseId,
    JSON.stringify([{ id: null, name: 'Practice', weight: 50 }, { id: null, name: 'Tests', weight: 50 }]),
  ]);
  const categories = await s.owner('select id, name from public.gradebook_categories where course_id = $1 order by position', [c.courseId]);
  assert.ok(cats !== undefined && categories.length === 2);
  const { id: unit } = await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Moles']);
  const { id: skill } = await one(t, 'select public.create_objective($1, $2, null, $3, null) as id', [c.courseId, unit, 'Molar mass']);
  for (let i = 1; i <= 12; i += 1) {
    const { q } = await one(t, `select public.create_question($1, $2, array['Right', 'W1', 'W2', 'W3'], 1, 'E') as q`, [skill, `Q${i}`]);
    await s.as(t, 'select public.activate_question($1)', [q]);
  }
  const { id: review } = await one(t, 'select public.create_review($1, $2, $3, null) as id', [c.courseId, unit, 'Moles practice']);
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [review, [skill]]);
  await s.as(t, 'select public.publish_review($1)', [review]);
  await s.as(t, 'select public.set_item_category((select id from public.activities where review_id = $1), $2)', [review, categories[0].id]);
  const practice = await createAssignment(s, t, { reviewId: review, classId: p1.id, dueInSeconds: 86400 });
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  return { t, c, p1, unit, skill, review, practice, a, b, practiceCat: categories[0].id, testsCat: categories[1].id };
}

async function answerRight(student, assignmentId, n) {
  const { attempt_id: attemptId } = await startAttempt(s, student, assignmentId);
  for (let i = 0; i < n; i += 1) {
    const card = await dealCard(s, student, attemptId);
    await s.as(student, 'select public.submit_response($1, $2)', [card.item_id, await choiceFor(s, card.item_id, true)]);
  }
}

const save = (uid, courseId, id, settings) =>
  one(uid, 'select public.save_star_extra_credit($1, $2, $3::jsonb) as id', [courseId, id, JSON.stringify(settings)]).then((r) => r.id);
const grades = async (t, courseId) => s.as(t, 'select * from public.star_extra_credit_grades($1) order by student_id', [courseId]);
const mine = async (student, courseId) => s.as(student, 'select * from public.my_star_extra_credit($1)', [courseId]);

test('the teacher adds extra credit for a unit or a practice; everyone else is refused; bad settings say why', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  const elsewhere = await setup();
  const add = { unit_id: x.unit, category_id: x.practiceCat, points: 2, star_target: 10 };
  await rejects(save(x.a, x.c.courseId, null, add), '42501');
  await rejects(save(other, x.c.courseId, null, add), '42501');
  await rejects(save(x.t, x.c.courseId, null, { ...add, category_id: elsewhere.practiceCat }), '42501');
  await rejects(save(x.t, x.c.courseId, null, { ...add, unit_id: elsewhere.unit }), '42501');
  await rejects(save(x.t, x.c.courseId, null, { ...add, review_id: x.review }), '22023');
  await rejects(save(x.t, x.c.courseId, null, { category_id: x.practiceCat, points: 2, star_target: 10 }), '22023');
  for (const bad of [{ points: 0 }, { points: 101 }, { points: 1.234 }, { star_target: 0 }, { star_target: 2.5 }, { show_target: 'yes' }, { color: 'red' }]) {
    await rejects(save(x.t, x.c.courseId, null, { ...add, ...bad }), '22023');
  }
  const id = await save(x.t, x.c.courseId, null, add);
  await rejects(save(x.t, x.c.courseId, null, add), '22023'); // the unit already has one
  await rejects(save(x.t, x.c.courseId, id, { review_id: x.review }), '22023'); // what it's for can't change
  await save(x.t, x.c.courseId, id, { category_id: x.testsCat, points: 3 });
  const [row] = await s.as(x.t, 'select unit_id, category_id, points, star_target, count_after_due, show_before_due, show_target, enabled from public.star_extra_credit where id = $1', [id]);
  assert.deepEqual({ ...row, points: Number(row.points) }, {
    unit_id: x.unit, category_id: x.testsCat, points: 3, star_target: 10,
    count_after_due: false, show_before_due: false, show_target: false, enabled: true,
  });
  // A practice can have its own.
  assert.ok(await save(x.t, x.c.courseId, null, { review_id: x.review, category_id: x.practiceCat, points: 1, star_target: 5 }));
  // Nobody else reads them; no direct writes.
  assert.equal((await s.as(other, 'select count(*)::int as n from public.star_extra_credit'))[0].n, 0);
  assert.equal((await s.as(x.a, 'select count(*)::int as n from public.star_extra_credit'))[0].n, 0);
  await rejects(s.as(x.t, 'update public.star_extra_credit set points = 50'), '42501');
});

test('points follow stars: partial credit, never more than the points; a practice\'s own grade is untouched', async () => {
  const x = await setup();
  const id = await save(x.t, x.c.courseId, null, { unit_id: x.unit, category_id: x.practiceCat, points: 2, star_target: 10 });
  await answerRight(x.a, x.practice, 5);
  let rows = await grades(x.t, x.c.courseId);
  const of = (student) => rows.find((r) => r.student_id === student && r.item_id === id);
  assert.deepEqual([of(x.a).stars, Number(of(x.a).points)], [5, 1]);
  assert.deepEqual([of(x.b).stars, Number(of(x.b).points)], [0, 0]);
  // Rounded to one decimal: 2 points for 1 of 3 stars is 0.7.
  const third = await save(x.t, x.c.courseId, null, { review_id: x.review, category_id: x.practiceCat, points: 2, star_target: 3 });
  await answerRight(x.b, x.practice, 1);
  rows = await grades(x.t, x.c.courseId);
  assert.deepEqual([of(x.b).stars, Number(rows.find((r) => r.student_id === x.b && r.item_id === third).points)], [1, 0.7]);
  await save(x.t, x.c.courseId, third, { enabled: false });
  await answerRight(x.a, x.practice, 10); // past 10 stars (plus Proficient's +5)
  const progress = await s.owner('select current_pct, best_pct_before_due from public.assignment_progress where assignment_id = $1 and student_id = $2', [x.practice, x.a]);
  rows = await grades(x.t, x.c.courseId);
  assert.equal(Number(of(x.a).points), 2, 'never more than the points set');
  // The practice's own grade is what answering made it: reading extra credit changes nothing.
  assert.deepEqual(await s.owner('select current_pct, best_pct_before_due from public.assignment_progress where assignment_id = $1 and student_id = $2', [x.practice, x.a]), progress);
  assert.equal(Number(progress[0].current_pct), 100);
  // Switched off: no rows.
  await save(x.t, x.c.courseId, id, { enabled: false });
  assert.equal((await grades(x.t, x.c.courseId)).length, 0);
  // Other teachers and students can't read the class's.
  await rejects(s.as(x.a, 'select * from public.star_extra_credit_grades($1)', [x.c.courseId]), '42501');
  await rejects(s.as(await createTeacher(s, admin), 'select * from public.star_extra_credit_grades($1)', [x.c.courseId]), '42501');
});

test('only stars by the due date count (the student\'s own later Due too), unless the teacher counts later ones', async () => {
  const x = await setup();
  const id = await save(x.t, x.c.courseId, null, { review_id: x.review, category_id: x.practiceCat, points: 4, star_target: 4 });
  await answerRight(x.a, x.practice, 4);
  // Pretend the last two stars came 2 days later, after the due date (tomorrow).
  await s.begin();
  try {
    await s.query('alter table public.star_events disable trigger star_events_append_only');
    await s.query(`update public.star_events set created_at = now() + interval '2 days'
                    where id in (select id from public.star_events where student_id = $1 order by id desc limit 2)`, [x.a]);
    await s.query('alter table public.star_events enable trigger star_events_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback();
    throw error;
  }
  const pointsOf = async () => Number((await grades(x.t, x.c.courseId)).find((r) => r.student_id === x.a && r.item_id === id).points);
  assert.equal(await pointsOf(), 2);
  await s.as(x.t, "select public.extend_student_deadline($1, $2, now() + interval '3 days', 'Out sick')", [x.practice, x.a]);
  assert.equal(await pointsOf(), 4, "their own later Due counts");
  await save(x.t, x.c.courseId, id, { count_after_due: true });
  assert.equal(await pointsOf(), 4);
});

test('students: hidden until the due date unless the teacher shows it; the target only when shown; their own only', async () => {
  const x = await setup();
  const id = await save(x.t, x.c.courseId, null, { unit_id: x.unit, category_id: x.practiceCat, points: 2, star_target: 10 });
  await answerRight(x.a, x.practice, 3);
  assert.equal((await mine(x.a, x.c.courseId)).length, 0, 'not before the due date');

  await save(x.t, x.c.courseId, id, { show_before_due: true });
  let [r] = await mine(x.a, x.c.courseId);
  assert.deepEqual([r.title, r.stars, Number(r.points), Number(r.possible), r.star_target], ['Moles', 3, 0.6, 2, null]);
  await save(x.t, x.c.courseId, id, { show_target: true });
  [r] = await mine(x.a, x.c.courseId);
  assert.equal(r.star_target, 10);
  const [rb] = await mine(x.b, x.c.courseId);
  assert.equal(rb.stars, 0, "a classmate sees only their own");

  // Past the due date it shows even when the teacher hasn't chosen to: a
  // second practice, due in 2 seconds, with its own extra credit.
  await save(x.t, x.c.courseId, id, { show_before_due: false });
  assert.equal((await mine(x.a, x.c.courseId)).length, 0);
  const { id: quick } = await one(x.t, 'select public.create_review($1, $2, $3, null) as id', [x.c.courseId, x.unit, 'Quick practice']);
  await s.as(x.t, 'select public.set_review_objectives($1, $2::uuid[])', [quick, [x.skill]]);
  await s.as(x.t, 'select public.publish_review($1)', [quick]);
  await s.as(x.t, 'select public.set_item_category((select id from public.activities where review_id = $1), $2)', [quick, x.practiceCat]);
  await createAssignment(s, x.t, { reviewId: quick, classId: x.p1.id, dueInSeconds: 2 });
  await save(x.t, x.c.courseId, null, { review_id: quick, category_id: x.practiceCat, points: 1, star_target: 5 });
  assert.equal((await mine(x.a, x.c.courseId)).length, 0);
  await new Promise((r) => setTimeout(r, 2500));
  assert.deepEqual((await mine(x.a, x.c.courseId)).map((m) => m.title), ['Quick practice']);

  const outsider = await enrollStudent(s, (await setup()).p1.code, 'z');
  await rejects(s.as(outsider, 'select * from public.my_star_extra_credit($1)', [x.c.courseId]), '42501');
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.b]);
  await rejects(s.as(x.b, 'select * from public.my_star_extra_credit($1)', [x.c.courseId]), '42501');
});
