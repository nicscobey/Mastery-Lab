// Short checks from the library (20271214140000): a teacher's own quiz, once in
// a class, and taken back while nobody has changed or assigned it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

// The real ones hold answers, so they aren't in this repository. LIBRARY_CHECKS_SQL checks them too.
const ID = 'check-made-up';
const choice = (n) => ({ type: 'choice', prompt: `Choose ${n}`, choices: ['yes', 'no', 'maybe'], correct: 1, note: `Note ${n}` });
const NUMBER = { answers: [{ kind: 'exact', written: '7.5' }], sig_figs: null, unit: null, unit_aliases: [] };
const CONTENT = {
  title: 'Check: Made up',
  minutes: 10,
  questions: [
    choice(1), choice(2),
    { type: 'number', prompt: 'How many?', number: NUMBER, note: 'Count.' },
    { type: 'blanks', prompt: '[blank 1] Na + [blank 2] O2', prompt_html: '<p><span data-blank="1"></span> Na + <span data-blank="2"></span> O2</p>', blanks: [{ kind: 'typed', answers: ['−10.0'] }, { kind: 'typed', answers: ['+6.0'] }], note: 'Both sides.' },
    choice(5),
  ],
};
let s;
let admin;
let t;
let pages;
before(async () => {
  s = await Session.open('library-checks');
  pages = await Promise.all(Array.from({ length: 12 }, (_, i) => Session.open(`page ${i}`)));
  await s.owner('insert into private.library_checks (id, content) values ($1, $2)', [ID, CONTENT]);
  admin = await createAdmin(s);
  t = await createTeacher(s, admin);
});
after(async () => {
  await Promise.all([s, ...pages].map((x) => x.close()));
});
const rejects = (promise, code, words) => assert.rejects(promise, (e) => e.code === code && (!words || words.test(e.message)), `expected ${code}`);
const add = async (uid, course, unit, id = ID, on = s) => (await on.as(uid, 'select public.add_library_check($1, $2, $3) as id', [course, unit, id]))[0].id;
const undo = (uid, activity, on = s) => on.as(uid, 'select public.undo_library_check($1)', [activity]);
async function classOf(teacher = t, year = undefined) {
  const { courseId, periods } = await createCourse(s, teacher, 'Chemistry', ['Period 1'], year);
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, 'Unit 1']);
  return { courseId, period: periods[0].id, code: periods[0].code, unit };
}
const inside = (activity) => s.owner(
  `select a.course_id, a.unit_id, a.teacher_id, t.id as test, t.status, t.kind, t.title, t.library_id, t.time_limit_minutes, t.test_only_objective_id as skill
     from public.activities a join public.assessments t on t.id = a.assessment_id where a.id = $1`, [activity]).then((r) => r[0]);
const left = (course) => s.owner(
  `select (select count(*) from public.activities where course_id = $1)::int as activities,
          (select count(*) from public.learning_objectives where course_id = $1 and archived_at is null)::int as skills`, [course]).then((r) => r[0]);

test('it arrives as the teacher\'s own quiz: five questions in order, ready, and assigned to nobody', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  const a = await inside(id);
  assert.deepEqual([a.course_id, a.unit_id, a.teacher_id, a.status, a.kind, a.title, a.library_id, a.time_limit_minutes], [c.courseId, c.unit, t, 'published', 'quiz', CONTENT.title, ID, 10]);
  const qs = await s.owner(
    `select q.prompt, q.answer_type, q.status, q.objective_id, i.points, k.explanation from public.assessment_items i
       join public.questions q on q.id = i.question_id join public.question_answer_keys k on k.question_id = q.id
      where i.assessment_id = $1 order by i.position`, [a.test]);
  assert.deepEqual(qs.map((q) => [q.prompt, q.answer_type, q.explanation]), CONTENT.questions.map((q) => [q.prompt, q.type, q.note]));
  assert.ok(qs.every((q) => q.status === 'active' && q.objective_id === a.skill && Number(q.points) === 1), 'only on this quiz, a point each');
  assert.equal((await s.owner('select count(*)::int as n from public.assessment_assignments where assessment_id = $1', [a.test]))[0].n, 0);
  // Null: it's there already, in any unit or in none.
  assert.equal(await add(t, c.courseId, null), null);
  // Put away, it can be added again.
  await s.as(t, 'select public.set_test_archived($1, true)', [a.test]);
  assert.ok(await add(t, c.courseId, c.unit));
});

test('a student sees it once it\'s assigned, and then it stays', async () => {
  const c = await classOf();
  const student = await enrollStudent(s, c.code);
  const id = await add(t, c.courseId, c.unit);
  const { test: quiz } = await inside(id);
  const seen = () => s.as(student, 'select id from public.assessments where id = $1', [quiz]);
  assert.equal((await seen()).length, 0, 'not before');
  await s.as(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true)", [quiz, c.period]);
  assert.equal((await seen()).length, 1);
  await rejects(undo(t, id), '55000', /archive it instead/);
  assert.equal((await left(c.courseId)).activities, 1);
});

test('many pages in the same moment: one adds it', async () => {
  for (let round = 0; round < 5; round += 1) {
    const c = await classOf();
    const ids = await Promise.all(pages.map((p, i) => add(t, c.courseId, i % 2 ? c.unit : null, ID, p)));
    assert.equal(ids.filter(Boolean).length, 1);
    assert.deepEqual(await left(c.courseId), { activities: 1, skills: 1 });
  }
});

test('undo takes it back, and it can be added again', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  await s.as(t, 'select public.move_activity($1, null, 1)', [id]);
  await undo(t, id);
  assert.deepEqual(await left(c.courseId), { activities: 0, skills: 0 });
  await rejects(undo(t, id), '42501');
  assert.ok(await add(t, c.courseId, c.unit));
});

test('undo refuses after any change to it, and the change stays', async () => {
  const c = await classOf();
  const call = (sql, args) => s.as(t, `select public.${sql}`, args);
  const one = CONTENT.questions[0];
  let last = null;
  const fresh = async () => {
    if (last) await call('set_test_archived($1, true)', [last]);
    const id = await add(t, c.courseId, c.unit);
    const a = await inside(id);
    last = a.test;
    const items = await s.owner('select i.id, i.question_id as question, i.position from public.assessment_items i where i.assessment_id = $1 order by i.position', [a.test]);
    return { id, ...a, items };
  };
  const changes = {
    'a question reworded': (x) => call('update_question($1, $2, $3, $4, $5, $6, $7)', [x.items[0].question, x.skill, 'Mine now', one.choices, 1, one.note, true]),
    'only which is right': (x) => call('update_question($1, $2, $3, $4, $5, $6, $7)', [x.items[0].question, x.skill, one.prompt, one.choices, 2, one.note, true]),
    'a number\'s answer': (x) => call('update_number_question($1, $2, $3, $4::jsonb, $5)', [x.items[2].question, x.skill, 'How many?', JSON.stringify({ ...NUMBER, answers: [{ kind: 'exact', written: '9.0' }] }), 'Count.']),
    'a question of the teacher\'s own': (x) => call('create_test_question($1, null, $2, $3, 1, null, 1, true)', [x.test, 'Mine', ['a', 'b']]),
    'its name': (x) => s.owner('update public.assessments set title = $2 where id = $1', [x.test, 'My check']),
    'its time': (x) => s.owner('update public.assessments set time_limit_minutes = 20 where id = $1', [x.test]),
    'a question\'s points': (x) => s.owner('update public.assessment_items set points = 2 where id = $1', [x.items[1].id]),
    'made a draft again': (x) => call('unpublish_test($1)', [x.test]),
    'its points': (x) => s.owner('update public.activities set points = 25 where id = $1', [x.id]),
    'a picture': (x) => s.owner('insert into public.question_pictures (id, question_id, teacher_id, place, path, width, height, bytes) values ($1, $2, $3, $4, $5, 10, 10, 10)', [newId(), x.items[0].question, t, 'prompt', `${t}/x.webp`]),
    'changes waiting to be saved': (x) => s.owner("insert into public.unsaved_edits (teacher_id, kind, item_id, edits, version) values ($1, 'test', $2, '[{}]', '1')", [t, x.test]),
  };
  for (const [what, change] of Object.entries(changes)) {
    const x = await fresh();
    await change(x);
    await assert.rejects(undo(t, x.id), (e) => e.code === '55000' && /archive it instead/.test(e.message), what);
    assert.ok(await inside(x.id), what);
  }
});

test('a change being saved while undo is pressed stays', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  const { skill } = await inside(id);
  const [a, b] = pages;
  await a.query('begin');
  await a.query('select set_config($1, $2, true)', ['mastery_lab.test_write', 'on']);
  await a.query('update public.questions set prompt = $2 where objective_id = $1 and prompt = $3', [skill, 'Being saved', 'Choose 1']);
  const undone = assert.rejects(undo(t, id, b), (e) => e.code === '55000');
  await new Promise((r) => setTimeout(r, 300));
  await a.query('commit');
  await undone;
  assert.equal((await s.owner('select count(*)::int as n from public.questions where objective_id = $1 and prompt = $2', [skill, 'Being saved']))[0].n, 1);
});

test('a class copied with it knows it\'s there, and that copy can\'t be undone here', async () => {
  const c = await classOf();
  await add(t, c.courseId, c.unit);
  const { courseId: copy } = await classOf(t, '2027-28');
  await s.as(t, 'select public.copy_class($1, $2, null::uuid[], false)', [c.courseId, copy]);
  const [there] = await s.owner('select a.id, t.library_id from public.activities a join public.assessments t on t.id = a.assessment_id where a.course_id = $1', [copy]);
  assert.equal(there.library_id, ID);
  assert.equal(await add(t, copy, null), null);
  await rejects(undo(t, there.id), '55000');
});

test('only a teacher, only in a class of their own that\'s open, and only what there is', async () => {
  const c = await classOf();
  const other = await createTeacher(s, admin);
  const student = await enrollStudent(s, c.code);
  for (const uid of [other, student]) await rejects(add(uid, c.courseId, c.unit), '42501');
  await rejects(add(t, c.courseId, newId()), '22023');
  await rejects(add(t, c.courseId, c.unit, 'check-none'), '22023', /isn't available yet/);
  const id = await add(t, c.courseId, c.unit);
  await rejects(undo(other, id), '42501');
  // A quiz the teacher made isn't undone this way.
  const [{ id: own }] = await s.as(t, 'select public.create_test($1, $2, $3, $4) as id', [c.courseId, c.unit, 'Mine', 'quiz']);
  const [{ id: act }] = await s.owner('select id from public.activities where assessment_id = $1', [own]);
  await rejects(undo(t, act), '42501');
  const look = (uid) => s.as(uid, 'select public.library_check_content($1) as c', [ID]);
  assert.deepEqual((await look(other))[0].c, CONTENT);
  await rejects(look(student), '42501');
  await rejects(s.as(t, 'select * from private.library_checks'), '42501');
});

test('the real ones go in whole', { skip: !process.env.LIBRARY_CHECKS_SQL }, async () => {
  await s.owner(fs.readFileSync(process.env.LIBRARY_CHECKS_SQL, 'utf8'));
  for (const { id, content } of await s.owner('select id, content from private.library_checks where id <> $1', [ID])) {
    const c = await classOf();
    const act = await add(t, c.courseId, c.unit, id);
    const { test: quiz } = await inside(act);
    assert.equal((await s.owner('select count(*)::int as n from public.assessment_items where assessment_id = $1', [quiz]))[0].n, content.questions.length);
    await undo(t, act);
    assert.deepEqual(await left(c.courseId), { activities: 0, skills: 0 });
  }
});
