// Canvas course import, phase 1 (docs/canvas-course-import-plan.md): only the
// class's own teacher can import, everything arrives as a draft, a job that
// stops carries on, and importing again doesn't copy.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createAssignment, createObjective, createPublishedReview, createTeacher, createUser, newId } from './lib/fixtures.mjs';

let s;
let admin;
let teacher;
let other;
let student;
before(async () => {
  s = await Session.open('course-import');
  admin = await createAdmin(s);
  teacher = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
  student = await createUser(s, 'student');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const newCourse = async (uid = teacher, name = 'Chemistry') =>
  (await asClassMaker(s, uid, `select public.create_course($1, 'chemistry', '2026-27', array['Period 1']) as id`, [name]))[0].id;
const question = (id, extra = {}) => ({
  sourceId: id, points: null, prompt: `Question ${id}`, choices: ['Right', 'Wrong', 'Also wrong'], correct: 1, explanation: 'Because', shuffle: true, warnings: [], ...extra,
});
const bank = (id, n, extra = {}) => ({
  kind: 'skill', source_id: id, title: `Bank ${id}`, unit_source_id: 'm1', include: true, target: null, questions: n,
  content: { questions: Array.from({ length: n }, (_, i) => question(`${id}-${i + 1}`)) }, notes: [], skipped: [], ...extra,
});
const settings = (extra = {}) => ({
  instructions: '<p>Read carefully.</p>', minutes: 45, attempts: 1, shuffle_questions: false, shuffle_choices: true, one_at_a_time: true,
  allow_back: false, calculator: 'scientific', attempt_counts: 'latest', ...extra,
});
const quiz = (id, target, blocks, set = {}) => ({
  kind: 'quiz', source_id: id, title: `Quiz ${id}`, unit_source_id: 'm1', include: true, target, questions: 5, content: { blocks, settings: settings(set) }, notes: [], skipped: [],
});
const from = (bankId, count, points = 1) => ({ kind: 'random', bankId, count, points });
const unit = (id, title) => ({
  kind: 'unit', source_id: id, title, unit_source_id: null, include: true, target: null, questions: 0, content: {}, notes: [], skipped: [],
});

const start = async (courseId, uid = teacher) => (await s.as(uid, 'select public.start_course_import($1, $2) as id', [courseId, 'x.imscc']))[0].id;
const claim = async (id, uid = teacher) => (await s.as(uid, 'select public.claim_course_import($1) as c', [id]))[0].c;
async function staged(courseId, items, uid = teacher) {
  const id = await start(courseId, uid);
  await s.as(uid, 'select public.course_import_uploaded($1)', [id]);
  const { token } = await claim(id, uid);
  await s.as(uid, 'select public.stage_course_import($1, $2, $3, true, true, $4)', [
    id, token, JSON.stringify(items), JSON.stringify({ id: '77', title: 'Canvas chem', contents: { pages: [] } }),
  ]);
  return id;
}
const rows = (id) => s.as(teacher, 'select * from public.course_import_items where import_id = $1 order by position', [id]);
async function run(id) {
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  for (const item of await rows(id)) {
    if (item.status === 'waiting') await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, item.id]);
  }
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  return Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));
}
const choose = (id, ids, set, uid = teacher) =>
  s.as(uid, 'select public.save_course_import_choices($1, $2::uuid[], $3)', [id, ids, JSON.stringify(set)]);
const codes = (item) => item.notes.map((n) => n.code);

test('units, skills, practice and assessments arrive in place, and only as drafts', async () => {
  const course = await newCourse();
  const id = await staged(course, [
    unit('m1', 'Unit 1'), bank('a', 12), bank('b', 4),
    quiz('p', 'practice', [from('a', 3), { kind: 'question', question: question('in-p') }]),
    quiz('t', 'assessment', [from('a', 5, 2), { kind: 'question', question: question('in-t', { points: 4 }) }, from('b', 9)]),
  ]);
  const made = await run(id);
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => r.status)));

  const [u] = await s.owner('select title from public.units where id = $1', [made.m1.result_id]);
  assert.equal(u.title, 'Unit 1');
  const skills = await s.owner(
    `select lo.title, lo.unit_id, count(q.*) filter (where q.status = 'active')::int as n
       from public.learning_objectives lo join public.questions q on q.objective_id = lo.id
      where lo.course_id = $1 and lo.kind = 'skill' group by lo.id order by lo.title`, [course]);
  assert.deepEqual(skills.map((k) => [k.title, k.n, k.unit_id]), [
    ['Bank a', 12, made.m1.result_id], ['Bank b', 4, made.m1.result_id], ['Quiz p questions', 1, made.m1.result_id]]);
  const [key] = await s.owner(
    `select c.body, k.explanation from public.questions q join public.question_answer_keys k on k.question_id = q.id
       join public.question_choices c on c.id = k.correct_choice_id where q.prompt = 'Question a-1' and q.teacher_id = $1`, [teacher]);
  assert.deepEqual(key, { body: 'Right', explanation: 'Because' });

  const [p] = await s.owner('select status, instructions_html, calculator from public.reviews where id = $1', [made.p.result_id]);
  assert.deepEqual(p, { status: 'draft', instructions_html: '<p>Read carefully.</p>', calculator: 'scientific' });
  assert.deepEqual(codes(made.p), ['own-skill', 'skills-short']);

  const [t] = await s.owner(
    `select status, time_limit_minutes, shuffle_questions, shuffle_choices, one_at_a_time, allow_back, calculator, attempts_allowed, attempt_counts
       from public.assessments where id = $1`, [made.t.result_id]);
  assert.deepEqual(t, {
    status: 'draft', time_limit_minutes: 45, shuffle_questions: false, shuffle_choices: true, one_at_a_time: true, allow_back: false,
    calculator: 'scientific', attempts_allowed: 1, attempt_counts: 'latest' });
  const items = await s.owner('select kind, draw_count, points::float8 as points from public.assessment_items where assessment_id = $1 order by position', [made.t.result_id]);
  assert.deepEqual(items, [
    { kind: 'random', draw_count: 5, points: 2 }, { kind: 'question', draw_count: null, points: 4 }, { kind: 'random', draw_count: 4, points: 1 }]);
  // It asked for 9 from a bank of 4: 5 fewer, and it says so.
  assert.deepEqual(made.t.notes, [{ code: 'fewer-questions', count: 5 }]);

  const [{ n }] = await s.owner(`select (select count(*) from public.assignments a join public.reviews r on r.id = a.review_id where r.id = $1)
      + (select count(*) from public.assessment_assignments where assessment_id = $2) as n`, [made.p.result_id, made.t.result_id]);
  assert.equal(Number(n), 0, 'nothing is assigned');
  assert.ok(Object.values(made).every((r) => JSON.stringify(r.content) === '{}'), 'the copied questions are cleared when it ends');
});

test('number answers (N3): banks, practice and quizzes make number questions with their keys; again makes no copies', async () => {
  const course = await newCourse();
  const exact = { answers: [{ kind: 'exact', written: '6' }], sig_figs: null, unit: null, unit_aliases: [] };
  const margin = { answers: [{ kind: 'absolute', written: '12.5', tolerance: '0.5' }, { kind: 'range', low: '1', high: '3' }], sig_figs: null, unit: null, unit_aliases: [] };
  const num = (id, number, extra = {}) => question(id, { choices: [], correct: 0, shuffle: false, number, ...extra });
  const items = [
    unit('m1', 'Unit 1'),
    bank('n', 3, { content: { questions: [num('n-1', exact), num('n-2', margin), question('n-3')] } }),
    quiz('p', 'practice', [from('n', 2), { kind: 'question', question: num('in-p', exact) }]),
    quiz('t', 'assessment', [{ kind: 'question', question: num('in-t', margin, { points: 3 }) }, { kind: 'question', question: question('in-t2') }]),
  ];
  const made = await run(await staged(course, items));
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => [r.status, r.notes])));

  const keys = async (where, args) => s.owner(
    `select q.prompt, q.answer_type, q.status,
            (select json_agg(json_build_array(k.tolerance_kind, k.written, k.tolerance::text, k.low::text, k.high::text) order by k.position)
               from public.question_number_keys k where k.question_id = q.id) as keys,
            (select json_build_array(r.sig_figs, r.unit) from public.question_number_rules r where r.question_id = q.id) as rules,
            (select count(*)::int from public.question_choices c where c.question_id = q.id) as choices,
            (select k.explanation from public.question_answer_keys k where k.question_id = q.id) as explanation
       from public.questions q where ${where} order by q.prompt`, args);
  const bankQs = await keys('q.objective_id = $1', [made.n.result_id]);
  assert.deepEqual(bankQs.map((q) => [q.prompt, q.answer_type, q.status, q.keys, q.choices, q.explanation]), [
    ['Question n-1', 'number', 'active', [['exact', '6', null, null, null]], 0, 'Because'],
    ['Question n-2', 'number', 'active', [['absolute', '12.5', '0.5', null, null], ['range', null, null, '1', '3']], 0, 'Because'],
    ['Question n-3', 'choice', 'active', null, 3, 'Because'],
  ]);
  assert.ok(bankQs.filter((q) => q.answer_type === 'number').every((q) => q.rules === null || (q.rules[0] === null && q.rules[1] === null)), 'sig figs and units stay off');

  const [own] = await keys(`q.prompt = 'Question in-p' and q.objective_id in (select id from public.learning_objectives where course_id = $1)`, [course]);
  assert.deepEqual([own.answer_type, own.keys], ['number', [['exact', '6', null, null, null]]]);
  assert.deepEqual(codes(made.p), ['own-skill', 'skills-short']); // small skills, as in the first test

  const testItems = await s.owner(
    `select q.prompt, q.answer_type, i.points::float8 as points,
            (select count(*)::int from public.question_number_keys k where k.question_id = q.id) as keys
       from public.assessment_items i join public.questions q on q.id = i.question_id
      where i.assessment_id = $1 order by i.position`, [made.t.result_id]);
  assert.deepEqual(testItems, [
    { prompt: 'Question in-t', answer_type: 'number', points: 3, keys: 2 },
    { prompt: 'Question in-t2', answer_type: 'choice', points: 1, keys: 0 },
  ]);

  // The same course again: no copies of the number questions.
  const again = await run(await staged(course, items));
  assert.equal(again.n.imported ?? 0, 0);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.questions where objective_id = $1`, [made.n.result_id]);
  assert.equal(n, 3);
});

test("number answers (N3): a key the database won't take fails its bank, and nothing is half made", async () => {
  const course = await newCourse();
  const bad = { answers: [{ kind: 'range', low: '5', high: '1' }], sig_figs: null, unit: null, unit_aliases: [] };
  const id = await staged(course, [bank('a', 2, { content: { questions: [question('x'), question('y', { choices: [], correct: 0, number: bad })] } }), bank('b', 1)]);
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const [a, b] = await rows(id);
  await rejects(s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, a.id]), '22023');
  await s.as(teacher, `select public.fail_course_item($1, $2, $3, 'failed')`, [id, token, a.id]);
  await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, b.id]);
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  const skills = await s.owner(`select title from public.learning_objectives where course_id = $1 and kind = 'skill'`, [course]);
  assert.deepEqual(skills, [{ title: 'Bank b' }]);
});

test('two blocks from one skill become one block, so a question never comes up twice', async () => {
  const course = await newCourse();
  const id = await staged(course, [unit('m1', 'U'), bank('a', 5), bank('b', 5), quiz('t', 'assessment', [from('a', 2), from('b', null), from('a', 1)])]);
  const [, a, b] = await rows(id);
  await choose(id, [b.id], { merge_into: a.id });
  const made = await run(id);
  assert.equal(made.b.result_id, made.a.result_id);
  const items = await s.owner('select draw_count from public.assessment_items where assessment_id = $1', [made.t.result_id]);
  assert.deepEqual(items, [{ draw_count: 8 }]);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.questions where objective_id = $1 and status = 'active'`, [made.a.result_id]);
  assert.equal(n, 10);
});

test('importing the same course again makes no copies, and new questions arrive as drafts', async () => {
  const course = await newCourse();
  const items = [unit('m1', 'Unit 1'), bank('a', 3), bank('b', 3), quiz('p', 'practice', [from('a', 1)]), quiz('t', 'assessment', [from('b', 1)])];
  const firstId = await staged(course, items);
  const [, fa, fb] = await rows(firstId);
  await choose(firstId, [fb.id], { merge_into: fa.id });
  const first = await run(firstId);
  const again = await run(await staged(course, [unit('m1', 'Unit 1'), bank('a', 4), ...items.slice(2)]));
  for (const key of ['m1', 'a', 'b', 'p', 't']) assert.equal(again[key].result_id, first[key].result_id, key);
  const counts = await s.owner(
    `select (select count(*) from public.units where course_id = $1)::int as units,
            (select count(*) from public.learning_objectives where course_id = $1 and kind = 'skill')::int as skills,
            (select count(*) from public.activities where course_id = $1)::int as items`, [course]);
  assert.deepEqual(counts, [{ units: 1, skills: 1, items: 2 }]);
  const states = await s.owner('select status::text, count(*)::int as n from public.questions where objective_id = $1 group by 1 order by 1', [first.a.result_id]);
  assert.deepEqual(states, [{ status: 'active', n: 6 }, { status: 'draft', n: 1 }].sort((x, y) => x.status.localeCompare(y.status)));
  assert.deepEqual(codes(again.a), ['added-as-drafts', 'already-here']);
  assert.deepEqual(codes(again.p), ['quiz-already-here']);
});

test('adding a bank to a skill students practice: nothing they see changes', async () => {
  const course = await newCourse();
  const [{ id: classId }] = await s.owner('select id from public.classes where course_id = $1', [course]);
  const { objectiveId } = await createObjective(s, teacher, 10, 'In use', course);
  const reviewId = await createPublishedReview(s, teacher, [objectiveId], 'R', course);
  await createAssignment(s, teacher, { reviewId, classId });
  const id = await staged(course, [bank('a', 3)]);
  await choose(id, [(await rows(id))[0].id], { existing_id: objectiveId });
  const made = await run(id);
  assert.equal(made.a.result_id, objectiveId);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.questions where objective_id = $1 and status = 'active'`, [objectiveId]);
  assert.equal(n, 10);
});

test('a module uses the unit with the same name; a left-out item and an empty quiz make nothing', async () => {
  const course = await newCourse();
  const [{ id: unitId }] = await s.as(teacher, `select public.create_unit($1, 'unit 1 ') as id`, [course]);
  const id = await staged(course, [unit('m1', 'Unit 1'), bank('a', 2), bank('b', 2), quiz('t', 'assessment', [from('b', 2), from('gone', 1)])]);
  await choose(id, [(await rows(id)).find((r) => r.source_id === 'b').id], { include: false });
  const made = await run(id);
  assert.equal(made.m1.result_id, unitId);
  assert.equal(made.b.status, 'skipped');
  assert.equal(made.t.status, 'skipped');
  assert.deepEqual(made.t.notes, [{ code: 'bank-left-out', count: 2 }, { code: 'nothing-came' }]);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.activities where course_id = $1`, [course]);
  assert.equal(n, 0);
});

test('leaving out a skill lets go of the ones combined into it', async () => {
  const course = await newCourse();
  const id = await staged(course, [bank('a', 2), bank('b', 2), bank('c', 2)]);
  const [a, b, c] = await rows(id);
  await choose(id, [b.id], { merge_into: a.id });
  // Combining the head moves what was combined into it.
  await choose(id, [a.id], { merge_into: c.id });
  assert.deepEqual((await rows(id)).map((r) => r.merge_into), [c.id, c.id, null]);
  await rejects(choose(id, [c.id], { merge_into: a.id }), '22023');
  await rejects(choose(id, [c.id], { merge_into: c.id }), '22023');
  await choose(id, [c.id], { include: false });
  assert.deepEqual((await rows(id)).map((r) => r.merge_into), [null, null, null]);
});

test('a job that stops half way carries on, and two jobs never work at once', async () => {
  const course = await newCourse();
  const id = await staged(course, [unit('m1', 'U'), bank('a', 2), bank('b', 2)]);
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const one = await claim(id);
  assert.equal(await claim(id), null, 'the first job has it');
  const items = await rows(id);
  await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, one.token, items[0].id]);
  await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, one.token, items[1].id]);
  await rejects(s.as(teacher, 'select public.finish_course_import($1, $2)', [id, one.token]), '55000');
  await s.owner(`update public.course_imports set lease_until = now() - interval '1 second' where id = $1`, [id]);
  const two = await claim(id);
  assert.ok(two.token);
  await rejects(s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, one.token, items[2].id]), '55000');
  for (const item of items) await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, two.token, item.id]);
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, two.token]);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.questions q join public.learning_objectives lo on lo.id = q.objective_id where lo.course_id = $1`, [course]);
  assert.equal(n, 4, 'nothing was made twice');
});

test('a bad question fails its own bank and nothing is half made', async () => {
  const course = await newCourse();
  const id = await staged(course, [bank('a', 2, { content: { questions: [question('x'), question('y', { correct: 9 })] } }), bank('b', 1)]);
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const [a, b] = await rows(id);
  await rejects(s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, a.id]), '22023');
  await s.as(teacher, `select public.fail_course_item($1, $2, $3, 'failed')`, [id, token, a.id]);
  await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, b.id]);
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  const skills = await s.owner(`select title from public.learning_objectives where course_id = $1 and kind = 'skill'`, [course]);
  assert.deepEqual(skills, [{ title: 'Bank b' }]);
});

test("another teacher and a student can't start, see, steer or run an import", async () => {
  const course = await newCourse();
  const id = await staged(course, [unit('m1', 'U'), bank('a', 1)]);
  const [item] = await rows(id);
  const otherCourse = await newCourse(other, 'Biology');
  for (const uid of [other, student]) {
    await rejects(start(course, uid), '42501');
    await rejects(claim(id, uid), '42501');
    await rejects(choose(id, [item.id], { include: false }, uid), '42501');
    for (const fn of ['course_import_uploaded', 'begin_course_import', 'cancel_course_import']) {
      await rejects(s.as(uid, `select public.${fn}($1)`, [id]), '42501');
    }
    for (const table of ['course_imports', 'course_import_items', 'canvas_links']) {
      const seen = await s.as(uid, `select * from public.${table} where teacher_id = $1`, [teacher]);
      assert.deepEqual(seen, [], `${table} is hidden`);
    }
    await rejects(s.as(uid, `insert into public.course_imports (teacher_id, course_id, file_name) values ($1, $2, 'x')`, [uid, course]), '42501');
  }
  // Nor can a teacher reach across from their own import.
  const theirs = await staged(otherCourse, [bank('z', 1)], other);
  await rejects(choose(theirs, [item.id], { include: false }, other), '42501');
  const { objectiveId } = await createObjective(s, teacher, 1, 'Mine', course);
  const [z] = await s.as(other, 'select id from public.course_import_items where import_id = $1', [theirs]);
  await rejects(choose(theirs, [z.id], { existing_id: objectiveId }, other), '42501');
});

test('the upload bucket: one file, at the import’s own address, only while it waits', async () => {
  const course = await newCourse();
  const id = await start(course);
  const put = (uid, name) => s.as(uid, `insert into storage.objects (bucket_id, name) values ('course-imports', $1)`, [name]);
  await rejects(put(teacher, `${teacher}/${newId()}.zip`), '42501');
  await rejects(put(other, `${teacher}/${id}.zip`), '42501');
  await rejects(put(student, `${student}/${id}.zip`), '42501');
  await rejects(put(teacher, `${teacher}/x/${id}.zip`), '42501');
  await put(teacher, `${teacher}/${id}.zip`);
  assert.equal((await s.as(other, 'select name from storage.objects')).length, 0);
  assert.equal((await s.as(student, 'select name from storage.objects')).length, 0);
  assert.equal((await s.as(teacher, 'select name from storage.objects')).length, 1);
  assert.equal((await s.as(teacher, `update storage.objects set name = 'x' returning id`)).length, 0, "a file can't be swapped");
  await s.as(teacher, 'select public.course_import_uploaded($1)', [id]);
  await s.as(teacher, 'delete from storage.objects');
  await rejects(put(teacher, `${teacher}/${id}.zip`), '42501');
  const [bucket] = await s.owner(`select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'course-imports'`);
  assert.deepEqual(bucket, { public: false, size: 26214400, types: ['application/zip'] });
});

test('steps out of order are refused: no second import while one runs, none in an archived class', async () => {
  const course = await newCourse();
  const id = await staged(course, [bank('a', 1), bank('b', 1)]);
  await rejects(s.as(teacher, 'select public.course_import_uploaded($1)', [id]), '55000');
  assert.equal(await claim(id), null, 'nothing to do while the teacher reviews');
  for (const item of await rows(id)) await choose(id, [item.id], { include: false });
  await rejects(s.as(teacher, 'select public.begin_course_import($1)', [id]), '22023');
  await choose(id, [(await rows(id))[0].id], { include: true });
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  await rejects(start(course), '55000');
  await rejects(choose(id, [(await rows(id))[0].id], { include: false }), '55000');
  await rejects(s.as(teacher, 'select public.cancel_course_import($1)', [id]), '55000');

  const closed = await newCourse(teacher, 'Old class');
  const waiting = await staged(closed, [bank('a', 1)]);
  for (const c of await s.owner('select id from public.classes where course_id = $1', [closed])) await s.as(teacher, 'select public.archive_class($1)', [c.id]);
  await rejects(start(closed), '22023');
  await rejects(s.as(teacher, 'select public.begin_course_import($1)', [waiting]), '22023');
});

test('a new import sets an unfinished one aside; canceling clears what was read', async () => {
  const course = await newCourse();
  const one = await staged(course, [bank('a', 1)]);
  const two = await staged(course, [bank('a', 1)]);
  assert.equal((await rows(one)).length, 0);
  assert.equal((await rows(two)).length, 1);
  await s.as(teacher, 'select public.cancel_course_import($1)', [two]);
  assert.equal((await rows(two)).length, 0);
  const states = await s.as(teacher, 'select status from public.course_imports where id = any ($1)', [[one, two]]);
  assert.deepEqual(states.map((r) => r.status), ['canceled', 'canceled']);
});

// ---- Pictures (P2) ------------------------------------------------------------------

const marker = (id) => `[[picture:${id}]]`;
const putPicture = (uid, name) =>
  s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, '{"size": 1200}'::jsonb)`, [name]);
const savePictures = (id, pictures, uid = teacher) =>
  s.as(uid, 'select public.save_course_import_pictures($1, $2)', [id, JSON.stringify(pictures)]);

test('pictures (P2): questions in banks, practice and quizzes get the files uploaded during review; missing or unusable ones stay behind', async () => {
  const course = await newCourse();
  const [a, b, c, d, e] = [newId(), newId(), newId(), newId(), newId()];
  const pictured = (id, file, alt = '') => question(id, {
    prompt: `Question ${id}\n${marker(a)}`, pictures: [{ id: a, file, alt }],
  });
  const items = [
    unit('m1', 'Unit 1'),
    bank('p', 3, { content: {
      questions: [
        pictured('p-1', 'web_resources/flask.png', 'A flask'),
        question('p-2', { choices: [marker(b), 'Wrong', 'Also wrong'], explanation: `See\n${marker(c)}`,
          pictures: [{ id: b, file: 'web_resources/flask.png', alt: '' }, { id: c, file: 'web_resources/why.png', alt: '' }] }),
        pictured('p-3', 'web_resources/gone.png'),
        pictured('p-4', 'web_resources/bad.gif'),
        question('p-5'),
      ],
      pictures: ['web_resources/flask.png', 'web_resources/why.png', 'web_resources/gone.png', 'web_resources/bad.gif'],
    } }),
    quiz('t', 'assessment', [
      { kind: 'question', question: question('in-t', { prompt: `Look\n${marker(d)}`, pictures: [{ id: d, file: 'web_resources/flask.png', alt: '' }] }) },
      { kind: 'question', question: question('in-t2', { prompt: `Look\n${marker(e)}`, pictures: [{ id: e, file: 'web_resources/never.png', alt: '' }] }) },
    ]),
  ];
  const id = await staged(course, items);
  const flask = `${teacher}/${newId()}.webp`;
  const why = `${teacher}/${newId()}.webp`;
  await putPicture(teacher, flask);
  await putPicture(teacher, why);
  await savePictures(id, {
    'web_resources/flask.png': { path: flask, width: 800, height: 600 },
    'web_resources/gone.png': { problem: 'missing' },
  });
  // Saved in parts, as the browser does.
  await savePictures(id, { 'web_resources/why.png': { path: why, width: 400, height: 300 }, 'web_resources/bad.gif': { problem: 'unusable' } });
  const [{ pictures }] = await s.as(teacher, 'select pictures from public.course_imports where id = $1', [id]);
  assert.equal(Object.keys(pictures).length, 4);

  const made = await run(id);
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => [r.status, r.notes])));
  const bankQs = await s.owner(
    `select q.prompt, (select json_agg(json_build_array(p.place, p.path, p.width, p.alt_text) order by p.place) from public.question_pictures p where p.question_id = q.id) as pictures
       from public.questions q where q.objective_id = $1 order by q.prompt`, [made.p.result_id]);
  assert.deepEqual(bankQs.map((q) => [q.prompt.split('\n')[0], q.pictures]), [
    ['Question p-1', [['prompt', flask, 800, 'A flask']]],
    ['Question p-2', [['choice', flask, 800, ''], ['explanation', why, 400, '']]],
    ['Question p-5', null],
  ]);
  assert.deepEqual(made.p.notes.filter((n) => n.code.startsWith('picture')), [{ code: 'picture-missing', count: 1 }, { code: 'picture-unusable', count: 1 }]);
  assert.equal(made.p.imported, 3);

  // A quiz's own question: its picture comes; one whose file was never got ready stays behind.
  const testQs = await s.owner(
    `select q.prompt, (select count(*)::int from public.question_pictures p where p.question_id = q.id) as pictures
       from public.assessment_items i join public.questions q on q.id = i.question_id where i.assessment_id = $1 order by i.position`, [made.t.result_id]);
  assert.deepEqual(testQs, [{ prompt: `Look\n${marker(d)}`, pictures: 1 }]);
  assert.deepEqual(made.t.notes.filter((n) => n.code.startsWith('picture')), [{ code: 'picture-unusable', count: 1 }]);
});

test("pictures (P2): only the import's teacher, during review, with their own uploaded files", async () => {
  const course = await newCourse();
  const id = await staged(course, [unit('m1', 'Unit 1'), bank('x', 1)]);
  const mine = `${teacher}/${newId()}.webp`;
  const theirs = `${other}/${newId()}.webp`;
  await putPicture(teacher, mine);
  await putPicture(other, theirs);
  const ok = { 'web_resources/a.png': { path: mine, width: 10, height: 10 } };
  await rejects(savePictures(id, ok, other), '42501');
  await rejects(savePictures(id, ok, student), '42501');
  await rejects(savePictures(id, { 'web_resources/a.png': { path: theirs, width: 10, height: 10 } }), '22023');
  await rejects(savePictures(id, { 'web_resources/a.png': { path: `${teacher}/not-uploaded.webp`, width: 10, height: 10 } }), '22023');
  await rejects(savePictures(id, { '../a.png': { path: mine, width: 10, height: 10 } }), '22023');
  await rejects(savePictures(id, { 'web_resources/a.png': { path: mine, width: 0, height: 10 } }), '22023');
  await rejects(savePictures(id, { 'web_resources/a.png': { path: mine, width: 10.5, height: 10 } }), '22023');
  await rejects(savePictures(id, { 'web_resources/a.png': { path: mine, width: 10, height: 10, extra: 1 } }), '22023');
  await rejects(savePictures(id, { 'web_resources/a.png': { problem: 'lost' } }), '22023');
  await rejects(savePictures(id, []), '22023');
  await savePictures(id, ok);
  // Not once the import has started.
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  await rejects(savePictures(id, ok), '55000');
  // A student can't read the import's pictures.
  assert.equal((await s.as(student, 'select pictures from public.course_imports where id = $1', [id])).length, 0);
});

test('All that apply (K2): banks and quizzes make All that apply questions with every right choice', async () => {
  const course = await newCourse();
  const multi = (id, extra = {}) => question(id, { choices: ['Iron', 'Neon', 'Copper', 'Sulfur'], correct: 1, correctSet: [1, 3], ...extra });
  const items = [
    unit('m1', 'Unit 1'),
    bank('m', 2, { content: { questions: [multi('m-1'), question('m-2')] } }),
    quiz('t', 'assessment', [{ kind: 'question', question: multi('in-t', { points: 4 }) }]),
  ];
  const made = await run(await staged(course, items));
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => [r.status, r.notes])));
  const sets = async (where, args) => s.owner(
    `select q.prompt, q.answer_type,
            (select json_agg(c.position order by c.position) from public.question_choice_keys k
               join public.question_choices c on c.id = k.choice_id where k.question_id = q.id) as right_set
       from public.questions q where ${where} order by q.prompt`, args);
  assert.deepEqual(await sets('q.objective_id = $1', [made.m.result_id]), [
    { prompt: 'Question m-1', answer_type: 'choices', right_set: [1, 3] },
    { prompt: 'Question m-2', answer_type: 'choice', right_set: null },
  ]);
  const [onTest] = await sets('q.id in (select question_id from public.assessment_items where assessment_id = $1)', [made.t.result_id]);
  assert.deepEqual(onTest, { prompt: 'Question in-t', answer_type: 'choices', right_set: [1, 3] });
  const [{ points }] = await s.owner('select points::float8 as points from public.assessment_items where assessment_id = $1', [made.t.result_id]);
  assert.equal(points, 4);
});

test('feedback for each answer comes over switched on, in banks and quizzes', async () => {
  const course = await newCourse();
  const said = ['Yes.', 'Not this.', ''];
  const items = [
    unit('m1', 'Unit 1'),
    bank('m', 3, { content: { questions: [question('m-1', { feedback: said }), question('m-2', { correctSet: [1, 2], feedback: said }), question('m-3')] } }),
    quiz('t', 'assessment', [{ kind: 'question', question: question('in-t', { feedback: said }) }, { kind: 'question', question: question('in-u', { correctSet: [1, 2], feedback: said }) }]),
  ];
  const made = await run(await staged(course, items));
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => [r.status, r.notes])));
  const rows = await s.owner(
    `select q.prompt, k.choice_feedback as said, k.feedback_on as on from public.questions q join public.question_answer_keys k on k.question_id = q.id
      where q.objective_id = $1 or q.id in (select question_id from public.assessment_items where assessment_id = $2) order by q.prompt`, [made.m.result_id, made.t.result_id]);
  assert.deepEqual(rows.map((r) => [r.prompt, r.said, r.on]), [
    ['Question in-t', said, true], ['Question in-u', said, true], ['Question m-1', said, true], ['Question m-2', said, true], ['Question m-3', null, false],
  ]);
});

test('Fill in the blanks (K4): banks and quizzes make Fill in the blanks questions with each blank\'s key; blanks that don\'t match fail their item', async () => {
  const course = await newCourse();
  const blanks = [
    { kind: 'typed', answers: ['hydroxide'], rule: 'exact', match_case: true },
    { kind: 'dropdown', options: ['ionic', 'covalent'], correct: 1, shuffle: true },
    { kind: 'typed', answers: ['4'], rule: 'exact', match_case: false },
  ];
  const fill = (id, extra = {}) => question(id, { prompt: `Question ${id}: iron(II) [blank 1], [blank 2], [blank 3]`, choices: [], correct: 0, shuffle: false, blanks, ...extra });
  const items = [
    unit('m1', 'Unit 1'),
    bank('f', 2, { content: { questions: [fill('f-1'), question('f-2')] } }),
    quiz('t', 'assessment', [{ kind: 'question', question: fill('in-t', { points: 3 }) }]),
  ];
  const made = await run(await staged(course, items));
  assert.equal(made.f.status, 'imported');
  assert.equal(made.t.status, 'imported');
  const keys = async (where, args) => s.owner(
    `select q.prompt, q.answer_type,
            (select json_agg(json_build_array(k.kind, k.answers, k.correct_option, k.rule, k.match_case) order by k.position)
               from public.question_blank_keys k where k.question_id = q.id) as key
       from public.questions q where ${where} order by q.prompt`, args);
  const expected = [
    ['typed', ['hydroxide'], null, 'exact', true],
    ['dropdown', ['ionic', 'covalent'], 1, 'exact', true],
    ['number', ['4'], null, 'exact', false],
  ];
  assert.deepEqual(await keys('q.objective_id = $1', [made.f.result_id]), [
    { prompt: 'Question f-1: iron(II) [blank 1], [blank 2], [blank 3]', answer_type: 'blanks', key: expected },
    { prompt: 'Question f-2', answer_type: 'choice', key: null },
  ]);
  const [onTest] = await keys('q.id in (select question_id from public.assessment_items where assessment_id = $1)', [made.t.result_id]);
  assert.deepEqual(onTest, { prompt: 'Question in-t: iron(II) [blank 1], [blank 2], [blank 3]', answer_type: 'blanks', key: expected });
  const [{ points }] = await s.owner('select points::float8 as points from public.assessment_items where assessment_id = $1', [made.t.result_id]);
  assert.equal(points, 3);

  // The database checks the blanks again: a text whose blanks don't match its
  // key is refused, so the job marks that item failed and nothing of it stays.
  const other = await newCourse(teacher, 'Chemistry again');
  const id = await staged(other, [unit('m1', 'Unit 1'), bank('bad', 1, { content: { questions: [fill('bad-1', { prompt: 'Question bad-1: only [blank 1]' })] } })]);
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const bad = (await rows(id)).find((r) => r.source_id === 'bad');
  await rejects(s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, bad.id]), '22023');
  const [{ n }] = await s.owner("select count(*)::int as n from public.questions where prompt like 'Question bad-1%'");
  assert.equal(n, 0);
});

test('passages (K6): a stimulus becomes one passage per skill, linked to its questions; again makes no copies', async () => {
  const course = await newCourse();
  const passage = (ref, title) => ({
    ref, title, notes: [],
    html: `<p>${title}: <strong>Iron 45%</strong></p><table><tbody><tr><td>Cereal</td><td>8</td></tr></tbody></table><p><span data-math="m = \\rho V"></span></p>`,
    text: `${title}: Iron 45%\nCereal | 8\nm = \\rho V`,
  });
  const about = (id, p, extra = {}) => question(id, { passage: p, passageRef: p.ref, ...extra });
  const label = passage('stim1', 'The cereal box');
  const items = [
    unit('m1', 'Unit 1'),
    bank('a', 3, { content: { questions: [about('a-1', label), about('a-2', label), question('a-3')] } }),
    quiz('p', 'practice', [{ kind: 'question', question: about('in-p', passage('stim2', 'Bread recipe')) }]),
    // The same stimulus in an assessment's own questions: a passage of its own there.
    quiz('t', 'assessment', [{ kind: 'question', question: about('in-t', label) }, { kind: 'question', question: about('in-t2', label) }]),
  ];
  const made = await run(await staged(course, items));
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => [r.status, r.notes])));

  const linked = (where, args) => s.owner(
    `select q.prompt, p.title, p.body_html, p.body_text, p.objective_id = q.objective_id as same_skill, p.id as passage
       from public.questions q left join public.question_passages p on p.id = q.passage_id
      where ${where} order by q.prompt`, args);
  const bankQs = await linked('q.objective_id = $1', [made.a.result_id]);
  assert.deepEqual(bankQs.map((q) => [q.prompt, q.title, q.same_skill]), [
    ['Question a-1', 'The cereal box', true], ['Question a-2', 'The cereal box', true], ['Question a-3', null, null],
  ]);
  assert.equal(bankQs[0].passage, bankQs[1].passage, 'one passage for both');
  assert.match(bankQs[0].body_html, /<table>.*data-math/);
  assert.match(bankQs[0].body_text, /Iron 45%/);

  const [own] = await linked(`q.prompt = 'Question in-p' and q.objective_id in (select id from public.learning_objectives where course_id = $1)`, [course]);
  assert.deepEqual([own.title, own.same_skill], ['Bread recipe', true]);

  const testQs = await s.owner(
    `select q.prompt, p.title, p.id as passage, p.objective_id = t.test_only_objective_id as test_skill
       from public.assessment_items i join public.questions q on q.id = i.question_id
       join public.assessments t on t.id = i.assessment_id
       left join public.question_passages p on p.id = q.passage_id
      where i.assessment_id = $1 order by i.position`, [made.t.result_id]);
  assert.deepEqual(testQs.map((q) => [q.prompt, q.title, q.test_skill]), [['Question in-t', 'The cereal box', true], ['Question in-t2', 'The cereal box', true]]);
  assert.equal(testQs[0].passage, testQs[1].passage);
  assert.notEqual(testQs[0].passage, bankQs[0].passage, 'each skill has its own');

  const passages = async () => (await s.owner('select count(*)::int as n from public.question_passages where teacher_id = $1', [teacher]))[0].n;
  assert.equal(await passages(), 3);

  // The same course again, with one more question about the cereal box: it
  // joins the passage already there, and nothing is copied.
  const again = await run(await staged(course, [
    unit('m1', 'Unit 1'),
    bank('a', 4, { content: { questions: [about('a-1', label), about('a-2', label), question('a-3'), about('a-4', label)] } }),
    ...items.slice(2),
  ]));
  assert.equal(again.a.result_id, made.a.result_id);
  assert.equal(await passages(), 3);
  const [fourth] = await linked(`q.objective_id = $1 and q.prompt = 'Question a-4'`, [made.a.result_id]);
  assert.equal(fourth.passage, bankQs[0].passage);

  // A student can't reach the import's passage step.
  await rejects(s.as(student, 'select private.import_question_passage($1, $2)', [own.passage, '{}']), '42501');
});

test('passages (K6): a passage the database won\'t take fails its item, and nothing is half made', async () => {
  const course = await newCourse();
  const empty = { ref: 'stim9', title: 'Nothing here', html: '<p> </p>', text: ' ', notes: [] };
  const id = await staged(course, [bank('e', 2, { content: { questions: [question('e-1', { passage: empty }), question('e-2')] } }), bank('f', 1)]);
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const [e, f] = await rows(id);
  await rejects(s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, e.id]), '22023');
  await s.as(teacher, `select public.fail_course_item($1, $2, $3, 'failed')`, [id, token, e.id]);
  await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, f.id]);
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  const skills = await s.owner(`select title from public.learning_objectives where course_id = $1 and kind = 'skill'`, [course]);
  assert.deepEqual(skills, [{ title: 'Bank f' }]);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.question_passages where title = 'Nothing here'`);
  assert.equal(n, 0);
});

test('the newer question types: banks, practice and quizzes get their settings, pictures, passages and points; a bad one fails its item', async () => {
  const course = await newCourse();
  const [a, b] = [newId(), newId()];
  const kind = (id, type, spec, extra = {}) => question(id, { choices: [], correct: 0, shuffle: false, spec: { type, settings: spec }, ...extra });
  const match = { items: ['Whisk', 'Oven'], answers: ['Beats eggs', 'Bakes bread'], extra: ['Cuts onions'] };
  const order = { items: ['Mix', 'Rise', 'Bake'], top: 'First', bottom: null };
  const sort = { groups: [{ name: 'Tools', items: ['Whisk'] }, { name: 'Food', items: ['Egg'] }], extra: [] };
  const click = (picture) => ({ picture, areas: [{ shape: 'box', x: 10, y: 20, w: 30, h: 40, label: null }], every: false });
  const written = { min: 20, max: 80, spell: false, looking: 'Yeast makes gas.' };
  const paper = { how: 'file', file_types: ['pdf', 'photo'], looking: null };
  const pictured = (id) => ({ pictures: [{ id, file: 'web_resources/oven', alt: '' }] });
  const items = [
    unit('m1', 'Unit 1'),
    bank('k', 6, { content: {
      questions: [
        kind('k-1', 'match', match, { passage: { ref: 's1', title: 'Tools', html: '<p>Read</p>', text: 'Read', notes: [] }, passageRef: 's1' }),
        kind('k-2', 'order', order, { partPoints: false }),
        kind('k-3', 'sort', sort),
        kind('k-4', 'click', click(a), pictured(a)),
        kind('k-5', 'written', written),
        kind('k-6', 'paper', paper),
      ],
      pictures: ['web_resources/oven'],
    } }),
    quiz('p', 'practice', [from('k', 3), { kind: 'question', question: kind('in-p', 'match', match) }]),
    quiz('t', 'assessment', [
      { kind: 'question', question: kind('in-t1', 'order', order, { points: 4, partPoints: false }) },
      { kind: 'question', question: kind('in-t2', 'click', click(b), { points: 2, ...pictured(b) }) },
      { kind: 'question', question: kind('in-t3', 'written', written, { points: 5 }) },
    ]),
    bank('bad', 1, { content: { questions: [kind('bad-1', 'match', { items: ['One'], answers: [], extra: [] })] } }),
  ];
  const id = await staged(course, items);
  const oven = `${teacher}/${newId()}.webp`;
  await putPicture(teacher, oven);
  await savePictures(id, { 'web_resources/oven': { path: oven, width: 800, height: 600 } });
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const bad = (await rows(id)).find((r) => r.source_id === 'bad');
  await rejects(s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, bad.id]), '22023');
  for (const r of (await rows(id)).filter((x) => x.source_id !== 'bad')) await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, r.id]);
  const made = Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));

  const look = `select q.prompt, q.answer_type as type, (select k.part_points from public.question_answer_keys k where k.question_id = q.id) as parts, q.passage_id is not null as passage, s.spec,
      (select count(*)::int from public.question_pictures p where p.question_id = q.id) as pictures
    from public.questions q join public.question_specs s on s.question_id = q.id`;
  const inBank = await s.owner(`${look} where q.objective_id = $1 order by q.prompt`, [made.k.result_id]);
  assert.deepEqual(inBank.map((q) => [q.type, q.parts, q.passage, q.pictures]), [
    ['match', true, true, 0], ['order', false, false, 0], ['sort', true, false, 0], ['click', true, false, 1], ['written', true, false, 0], ['paper', true, false, 0],
  ]);
  assert.deepEqual(inBank[0].spec, match);
  assert.equal(inBank[3].spec.picture, a);
  assert.equal(made.k.imported, 6);
  assert.equal(made.p.status, 'imported', JSON.stringify(made.p.notes));
  const inTest = await s.owner(`${look} join public.assessment_items i on i.question_id = q.id where i.assessment_id = $1 order by i.position`, [made.t.result_id]);
  assert.deepEqual(inTest.map((q) => [q.type, q.parts, q.pictures]), [['order', false, 0], ['click', true, 1], ['written', true, 0]]);
  const points = await s.owner('select points::float as n from public.assessment_items where assessment_id = $1 order by position', [made.t.result_id]);
  assert.deepEqual(points.map((x) => x.n), [4, 2, 5]);
  // A student can't reach the import's step.
  await rejects(s.as(student, 'select private.import_part_points($1, $2)', [newId(), '{}']), '42501');
});
