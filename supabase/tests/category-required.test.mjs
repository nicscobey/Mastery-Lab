// Graded work always has a category (docs/class-grade-design.md): once a class
// has gradebook categories, nothing becomes graded in a period without one,
// and nothing graded loses its own. Run as the teacher.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('category-required');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const refused = (promise, words = /pick a grade category for this/) => assert.rejects(promise, (e) => e.code === '23514' && words.test(e.message));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (days) => new Date(Date.now() + days * 86400_000).toISOString();
const LAB = 'titration';

async function setup({ categories = true } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const saveCats = (list, moves = {}) => s.as(t, 'select public.save_gradebook_categories($1, true, $2::jsonb, $3::jsonb)', [c.courseId, JSON.stringify(list), JSON.stringify(moves)]);
  const cats = () => s.owner('select id, name, weight::float from public.gradebook_categories where course_id = $1 order by position', [c.courseId]);
  if (categories) await saveCats([{ id: null, name: 'Work', weight: 40 }, { id: null, name: 'Tests', weight: 60 }]);
  const act = async (col, id) => (await s.owner(`select id from public.activities where ${col} = $1`, [id]))[0].id;
  const pick = (activity, cat) => s.as(t, 'select public.set_item_category($1, $2)', [activity, cat]);
  return { t, c, p1, p2, saveCats, cats, act, pick };
}
const lab = async (x) => (await one(x.t, 'select public.add_lab_activity($1, null, $2) as id', [x.c.courseId, LAB])).id;
const assignLab = (x, activity, period, graded) =>
  one(x.t, 'select public.create_lab_assignment($1, $2, $3, $4, $5, false) as id', [activity, period.id, at(-1), at(5), graded]);
const handIn = async (x) => (await one(x.t, "select public.new_hand_in($1, null, null, 'Write-up') as id", [x.c.courseId])).id;
const assignHandIn = (x, id, period) => one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [id, period.id, at(-1), at(5)]);

test('a graded lab needs a category; not graded, it doesn\'t, until it becomes graded', async () => {
  const x = await setup();
  const [work] = await x.cats();
  const a = await lab(x);
  await refused(assignLab(x, a, x.p1, true));
  const { id } = await assignLab(x, a, x.p1, false);
  const update = (graded) => s.as(x.t, 'select public.update_lab_assignment($1, $2, $3, $4, false)', [id, at(-1), at(6), graded]);
  await refused(update(true));
  await x.pick(a, work.id);
  await update(true);
  await assignLab(x, a, x.p2, true);
  // Graded now: it keeps a category, but may change to another.
  await refused(x.pick(a, null), /graded in a period, so it needs a category/);
  await x.pick(a, (await x.cats())[1].id);
});

test('a hand-in needs one to be assigned, and to be brought back', async () => {
  const x = await setup();
  const id = await handIn(x);
  await refused(assignHandIn(x, id, x.p1));
  const a = await x.act('hand_in_id', id);
  await x.pick(a, (await x.cats())[0].id);
  const { id: aid } = await assignHandIn(x, id, x.p1);
  await refused(x.pick(a, null), /graded in a period/);
  await s.as(x.t, 'select public.set_hand_in_assignment_archived($1, true)', [aid]);
  await x.pick(a, null);
  await refused(s.as(x.t, 'select public.set_hand_in_assignment_archived($1, false)', [aid]));
});

test('graded practice and an assessment need one; both can still be Not graded', async () => {
  const x = await setup();
  const skill = await createObjective(s, x.t, 12, 'Moles', x.c.courseId);
  const review = await createPublishedReview(s, x.t, [skill.objectiveId], 'Moles', x.c.courseId);
  await refused(createAssignment(s, x.t, { reviewId: review, classId: x.p1.id }));
  await s.as(x.t, "select public.create_assignment($1, $2, 'formative', now(), null, 10)", [review, x.p2.id]);
  const quiz = (await one(x.t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [x.c.courseId])).id;
  await s.as(x.t, "select public.create_test_question($1, null, 'Q', $2, 1, null, 4)", [quiz, ['A', 'B', 'C', 'D']]);
  await s.as(x.t, 'select public.publish_test($1)', [quiz]);
  const assign = (period, graded) => one(x.t,
    "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', $3, '{}', 'manual', false) as id", [quiz, period.id, graded]);
  await refused(assign(x.p1, true));
  const { id } = await assign(x.p1, false);
  const a = await x.act('assessment_id', quiz);
  const graded = async () => (await s.owner('select graded from public.assessment_assignments where id = $1', [id]))[0].graded;
  // Nobody has started: the period follows the category, both ways.
  await x.pick(a, (await x.cats())[1].id);
  assert.equal(await graded(), true);
  await x.pick(a, null);
  assert.equal(await graded(), false);
  // Once a student has started it graded, it keeps one.
  await x.pick(a, (await x.cats())[1].id);
  const ana = await enrollStudent(s, x.p1.code, 'ana');
  await s.as(ana, 'select public.start_assessment_attempt($1)', [id]);
  await refused(x.pick(a, null), /graded in a period/);
});

test('a video needs one once it has a graded question, whichever comes first', async () => {
  const x = await setup();
  const video = async () => (await one(x.t, "select public.new_video($1, null, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Clip', null, 300, null, null) as id", [x.c.courseId])).id;
  const ask = (id, graded) => s.as(x.t, "select public.add_video_question($1, 'choice', 10, $2::jsonb)", [id, JSON.stringify({ prompt: 'Q', choices: ['A', 'B'], correct_index: 1, graded })]);
  const assign = (id) => one(x.t, 'select public.assign_video($1, $2, $3, $4) as id', [id, x.p1.id, at(-1), at(5)]);
  const first = await video();
  await ask(first, true);
  await refused(assign(first));
  const second = await video();
  await assign(second);
  await ask(second, false);
  await refused(ask(second, true), /for this video first/);
  await x.pick(await x.act('video_id', second), (await x.cats())[0].id);
  await ask(second, true);
  await refused(x.pick(await x.act('video_id', second), null), /graded in a period/);
});

test('removing a category: graded items go to one that stays; removing them all is allowed', async () => {
  const x = await setup();
  const [work, tests] = await x.cats();
  const a = await lab(x);
  await x.pick(a, work.id);
  await assignLab(x, a, x.p1, true);
  await refused(x.saveCats([tests], { [work.id]: null }), /move them to another category/);
  assert.equal((await x.cats()).length, 2, 'nothing changed');
  await x.saveCats([tests], { [work.id]: tests.id });
  await x.saveCats([], { [tests.id]: null });
  assert.equal((await x.cats()).length, 0);
});

test('a class with no categories works as before; what was graded then keeps its dates editable and is only listed', async () => {
  const x = await setup({ categories: false });
  const a = await lab(x);
  const { id } = await assignLab(x, a, x.p1, true);
  await assignHandIn(x, await handIn(x), x.p1);
  await x.saveCats([{ id: null, name: 'Work', weight: 100 }]);
  await s.as(x.t, 'select public.update_lab_assignment($1, $2, $3, true, false)', [id, at(-1), at(9)]);
  await refused(assignLab(x, a, x.p2, true));
});
