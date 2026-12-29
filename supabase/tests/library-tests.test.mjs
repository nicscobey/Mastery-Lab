// Test drafts from the library (20271214150000): questions picked for a class from
// held-back ones, read and swapped by the teacher, who says yes before it's assigned.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

// The real ones hold answers, so they aren't in this repository. LIBRARY_TESTS_SQL checks them too.
const ID = 'test-made-up';
const OTHER = 'test-made-up-too';
const choice = (key) => ({ key, type: 'choice', prompt: `Choose ${key}`, choices: ['yes', 'no', 'maybe'], correct: 1, note: `Note ${key}` });
const skill = (title, draw, n, prefix) => ({ title, draw, example: `Like ${title}`, questions: Array.from({ length: n }, (_, i) => choice(`${prefix}${i + 1}`)) });
const CONTENT = { title: 'Made up test', minutes: 30, skills: [skill('First', 2, 6, 'a'), skill('Second', 1, 3, 'b'), skill('Third', 2, 4, 'c')] };
let s;
let admin;
let t;
let pages;
before(async () => {
  s = await Session.open('library-tests');
  pages = await Promise.all(Array.from({ length: 12 }, (_, i) => Session.open(`page ${i}`)));
  await s.owner('insert into private.library_tests (id, content) values ($1, $2), ($3, $4)', [ID, CONTENT, OTHER, { title: 'Another', minutes: 20, skills: [skill('Only', 1, 2, 'z')] }]);
  admin = await createAdmin(s);
  t = await createTeacher(s, admin);
});
after(async () => {
  await Promise.all([s, ...pages].map((x) => x.close()));
});
const rejects = (promise, code, words) => assert.rejects(promise, (e) => e.code === code && (!words || words.test(e.message)), `expected ${code}`);
const call = async (uid, sql, args, on = s) => (await on.as(uid, `select public.${sql} as r`, args))[0].r;
const add = (uid, course, unit, into = null, id = ID, on = s) => call(uid, 'add_library_test($1, $2, $3, $4)', [course, unit, id, into], on);
const undo = (uid, activity, id = ID, on = s) => call(uid, 'undo_library_test($1, $2)', [activity, id], on);
const swap = (x, question, on = s) => call(t, 'swap_library_question($1, $2)', [x.test, question], on);
const more = (x, n, have, on = s) => call(t, 'draw_library_question($1, $2, $3, $4)', [x.test, ID, n, have], on);
const good = (uid, x, ids) => call(uid, 'confirm_library_questions($1, $2)', [x.test, ids]);
async function classOf(teacher = t, year = undefined) {
  const { courseId, periods } = await createCourse(s, teacher, 'Chemistry', ['Period 1'], year);
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, 'Unit 1']);
  return { courseId, period: periods[0].id, code: periods[0].code, unit };
}
const inside = (activity) => s.owner(
  `select a.id as activity, a.course_id, a.unit_id, t.id as test, t.status, t.kind, t.title, t.library_unread <> '{}' as unread, t.time_limit_minutes as minutes, t.test_only_objective_id as skill
     from public.activities a join public.assessments t on t.id = a.assessment_id where a.id = $1`, [activity]).then((r) => r[0]);
const listed = (x) => s.owner(
  `select q.id, q.prompt, split_part(q.library_key, '/', 2) as skill, split_part(q.library_key, '/', 3) as key, i.position, i.points::float as points, q.objective_id
     from public.assessment_items i join public.questions q on q.id = i.question_id where i.assessment_id = $1 order by i.position`, [x.test]);
const skills = (list) => list.map((q) => q.skill || '-').join('');
const places = (list) => assert.deepEqual(list.map((q) => q.position), list.map((_, i) => i + 1));
const left = (course) => s.owner(
  `select (select count(*) from public.activities where course_id = $1)::int as activities,
          (select count(*) from public.learning_objectives where course_id = $1 and archived_at is null)::int as skills`, [course]).then((r) => r[0]);
const assign = (uid, x, period) => s.as(uid, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true)", [x.test, period]);
const set = (x, ids) => call(t, 'set_test_items($1, $2)', [x.test, JSON.stringify(ids.map((id) => ({ kind: 'question', question_id: id, points: 1 })))]);
/** The teacher's own draft with questions already on it. */
async function ownDraft(c, n = 2) {
  const [{ id }] = await s.as(t, "select public.create_test($1, $2, 'Unit 5 test', 'test') as id", [c.courseId, c.unit]);
  for (let i = 0; i < n; i += 1) await call(t, 'create_test_question($1, null, $2, $3, 1, null, 2, true)', [id, `Mine ${i}`, ['a', 'b']]);
  return id;
}

test('it arrives as a draft, some from each skill, and waits to be read', async () => {
  const c = await classOf();
  const x = await inside(await add(t, c.courseId, c.unit));
  assert.deepEqual([x.course_id, x.unit_id, x.status, x.kind, x.title, x.unread, x.minutes], [c.courseId, c.unit, 'draft', 'test', 'Made up test', true, 30]);
  const list = await listed(x);
  assert.equal(skills(list), '11233');
  places(list);
  assert.equal(new Set(list.map((q) => q.key)).size, 5);
  assert.ok(list.every((q) => q.points === 1 && q.objective_id === x.skill), 'a point each, and in no practice');
  assert.equal(await add(t, c.courseId, null), null, 'once in a class');
});

test('it can\'t be assigned, in any way, until the teacher says yes to what\'s on it now', async () => {
  const c = await classOf();
  const student = await enrollStudent(s, c.code);
  const x = await inside(await add(t, c.courseId, c.unit));
  const words = /read the questions picked from the library/;
  await rejects(s.as(t, "select public.assign_assessment($1, $2, null, null, null, 'closed', null, null, null)", [x.test, c.period]), '55000', words);
  await call(t, 'publish_test($1)', [x.test]);
  await rejects(assign(t, x, c.period), '55000', words);
  const list = await listed(x);
  const added = await more(x, 1, 2);
  assert.equal(await good(t, x, list.map((q) => q.id)), false, 'one was added in another window');
  await rejects(good(student, x, []), '42501');
  assert.equal(await good(t, x, [...list.map((q) => q.id), added]), true);
  assert.equal(await good(t, x, []), true, 'pressed twice');
  await assign(t, x, c.period);
  assert.equal((await s.as(student, 'select id from public.assessments where id = $1', [x.test])).length, 1);
  assert.equal(await swap(x, added), null, 'the ordinary page from here');
  assert.equal(await more(x, 1, 3), null);
  await rejects(undo(t, x.activity), '55000', /archive it instead/);
});

test('with all of them taken off, there\'s nothing to read', async () => {
  const c = await classOf();
  const id = await ownDraft(c);
  const own = await listed({ test: id });
  const x = await inside(await add(t, c.courseId, c.unit, id));
  await rejects(assign(t, x, c.period), '22023');
  await call(t, 'publish_test($1)', [x.test]);
  await set(x, own.map((q) => q.id));
  await assign(t, x, c.period);
  assert.equal((await inside(x.activity)).unread, false);
});

test('swapping goes through the skill\'s others first, keeps the place, and stops when there are none', async () => {
  const c = await classOf();
  const x = await inside(await add(t, c.courseId, c.unit));
  const start = await listed(x);
  let now = start[1];
  const seen = new Set(start.filter((q) => q.skill === '1').map((q) => q.key));
  for (let i = 0; i < 4; i += 1) {
    const id = await swap(x, now.id);
    const list = await listed(x);
    assert.equal(list[1].id, id);
    assert.equal(skills(list), '11233');
    assert.ok(!seen.has(list[1].key), 'one not seen yet');
    seen.add(list[1].key);
    now = list[1];
  }
  assert.equal(await swap(x, start[1].id), null, 'already swapped, from another window or a second press');
  const again = await swap(x, now.id);
  assert.ok(again && again !== now.id, 'then the ones taken off');
  assert.equal((await s.owner('select count(*)::int as n from public.questions where objective_id = $1 and library_key like $2', [x.skill, `${ID}/1/%`]))[0].n, 6, 'which come back as they were');
  // Undo is the list as it was.
  await set(x, start.map((q) => q.id));
  assert.deepEqual((await listed(x)).map((q) => q.id), start.map((q) => q.id));
  let [b] = start.filter((q) => q.skill === '2').map((q) => q.id);
  for (const have of [1, 2]) assert.ok(await more(x, 2, have));
  assert.equal(skills(await listed(x)), '1122233');
  assert.equal(await more(x, 2, 3), null);
  assert.equal(await swap(x, b), null, 'all of them are on it');
});

test('one more goes after its skill, also when the skill has none left, and only once a press', async () => {
  const c = await classOf();
  const x = await inside(await add(t, c.courseId, c.unit));
  const list = await listed(x);
  await set(x, list.filter((q) => q.skill !== '2').map((q) => q.id));
  assert.ok(await more(x, 2, 0));
  assert.equal(await more(x, 2, 0), null, 'the same press again');
  assert.equal(skills(await listed(x)), '11233');
  await set(x, list.filter((q) => q.skill === '3').map((q) => q.id));
  assert.ok(await more(x, 1, 0));
  const now = await listed(x);
  assert.equal(skills(now), '133');
  places(now);
  const added = await Promise.all(pages.slice(0, 6).map((p) => more(x, 1, 1, p)));
  assert.equal(added.filter(Boolean).length, 1, 'pressed in many windows');
});

test('two classes get different questions while they last', async () => {
  const mine = await createTeacher(s, admin);
  const keys = [];
  for (let i = 0; i < 3; i += 1) {
    const c = await classOf(mine);
    keys.push((await listed(await inside(await add(mine, c.courseId, c.unit)))).map((q) => `${q.skill}${q.key}`));
  }
  const all = keys.flat();
  const of = (n) => new Set(all.filter((k) => k.startsWith(n))).size;
  assert.deepEqual([of('1'), of('2'), of('3')], [6, 3, 4], 'every one of them, before any comes twice');
  assert.equal(new Set([...keys[0], ...keys[1]]).size, 10);
});

test('into a draft of the teacher\'s own: theirs first and unchanged, and Undo leaves them', async () => {
  const c = await classOf();
  const id = await ownDraft(c);
  const own = await listed({ test: id });
  const before = await s.owner('select title, time_limit_minutes, status from public.assessments where id = $1', [id]);
  const x = await inside(await add(t, c.courseId, c.unit, id));
  assert.equal(x.test, id);
  assert.equal(skills(await listed(x)), '--11233');
  assert.deepEqual((await listed(x)).slice(0, 2), own);
  assert.deepEqual(await s.owner('select title, time_limit_minutes, status from public.assessments where id = $1', [id]), before);
  assert.equal(await add(t, c.courseId, c.unit), null, 'it\'s in this class');
  await undo(t, x.activity);
  assert.deepEqual([await listed(x), (await inside(x.activity)).unread], [own, false]);
  assert.equal((await s.owner('select count(*)::int as n from public.questions where objective_id = $1', [x.skill]))[0].n, 2);
  // Two library tests in one draft: the last one added can be taken back.
  await add(t, c.courseId, c.unit, id);
  await add(t, c.courseId, c.unit, id, OTHER);
  await rejects(undo(t, x.activity), '55000');
  await undo(t, x.activity, OTHER);
  assert.equal(skills(await listed(x)), '--11233');
  assert.equal((await inside(x.activity)).unread, true, 'the first ones still wait');
  assert.equal(await good(t, x, own.map((q) => q.id)), false);
  // Once they're read, only another one's questions wait.
  const first = (await listed(x)).filter((q) => q.skill);
  assert.equal(await good(t, x, first.map((q) => q.id)), true);
  await add(t, c.courseId, c.unit, id, OTHER);
  assert.equal(await swap(x, first[0].id), null);
  const [z] = (await listed(x)).filter((q) => q.key?.startsWith('z'));
  assert.ok(await swap(x, z.id));
  assert.equal(await good(t, x, [z.id]), false);
});

test('only into a draft in this class', async () => {
  const c = await classOf();
  const elsewhere = await classOf();
  await rejects(add(t, c.courseId, c.unit, await ownDraft(elsewhere)), '42501');
  const given = await ownDraft(c);
  await call(t, 'publish_test($1)', [given]);
  await assign(t, { test: given }, c.period);
  await rejects(add(t, c.courseId, c.unit, given), '55000', /isn't a draft anymore/);
  const away = await ownDraft(c);
  await call(t, 'set_test_archived($1, true)', [away]);
  await rejects(add(t, c.courseId, c.unit, away), '55000');
});

test('undo takes out a new one whole, and refuses after a change', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  await undo(t, id);
  assert.deepEqual(await left(c.courseId), { activities: 0, skills: 0 });
  await rejects(undo(t, id), '42501');
  const changes = {
    swapped: async (x) => swap(x, (await listed(x))[0].id),
    'one more': (x) => more(x, 1, 2),
    'said yes to': async (x) => good(t, x, (await listed(x)).map((q) => q.id)),
    'reworded': async (x) => call(t, 'update_question($1, $2, $3, $4, $5, $6, $7)', [(await listed(x))[0].id, x.skill, 'Mine now', ['yes', 'no'], 1, 'n', true]),
    renamed: (x) => s.owner("update public.assessments set title = 'Mine' where id = $1", [x.test]),
  };
  for (const [what, change] of Object.entries(changes)) {
    const x = await inside(await add(t, c.courseId, c.unit));
    await change(x);
    await assert.rejects(undo(t, x.activity), (e) => e.code === '55000' && /archive it instead/.test(e.message), what);
    await call(t, 'set_test_archived($1, true)', [x.test]);
  }
});

test('many pages in the same moment: one adds it', async () => {
  for (let round = 0; round < 4; round += 1) {
    const c = await classOf();
    const into = await ownDraft(c, 1);
    const ids = await Promise.all(pages.map((p, i) => add(t, c.courseId, c.unit, i % 2 ? into : null, ID, p)));
    assert.equal(ids.filter(Boolean).length, 1);
    const [{ n }] = await s.owner('select count(*)::int as n from public.assessment_items i join public.activities a on a.assessment_id = i.assessment_id where a.course_id = $1', [c.courseId]);
    assert.equal(n, 6);
  }
});

test('assigned in the moment it\'s added to: one or the other', async () => {
  const c = await classOf();
  for (let round = 0; round < 6; round += 1) {
    const into = await ownDraft(c, 1);
    await call(t, 'publish_test($1)', [into]);
    const [a, b] = await Promise.allSettled([
      add(t, c.courseId, c.unit, into, ID, pages[0]),
      pages[1].as(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true)", [into, c.period]),
    ]);
    assert.notEqual(a.status, b.status, `${a.status} ${b.status}`);
    await call(t, 'set_test_archived($1, true)', [into]);
  }
});

test('a copied class keeps which are the library\'s, and that they wait', async () => {
  const c = await classOf();
  await add(t, c.courseId, c.unit);
  const { courseId: copy } = await classOf(t, '2027-28');
  await s.as(t, 'select public.copy_class($1, $2, null::uuid[], false)', [c.courseId, copy]);
  const [{ id }] = await s.owner('select id from public.activities where course_id = $1', [copy]);
  const x = await inside(id);
  assert.equal(x.unread, true);
  const list = await listed(x);
  assert.equal(skills(list), '11233');
  assert.ok(await swap(x, list[0].id));
  assert.equal(await add(t, copy, null), null);
  await rejects(undo(t, id), '55000');
});

test('a copy of an unread test waits by itself; a copy of a read one doesn\'t', async () => {
  const c = await classOf();
  const x = await inside(await add(t, c.courseId, c.unit));
  const copyOf = async (from) => {
    const id = await call(t, 'duplicate_assessment($1)', [from.test]);
    await call(t, 'publish_test($1)', [id]);
    return inside((await s.owner('select id from public.activities where assessment_id = $1', [id]))[0].id);
  };
  const y = await copyOf(x);
  assert.equal(y.unread, true);
  assert.equal(skills(await listed(y)), '11233');
  await rejects(assign(t, y, c.period), '55000', /read the questions/);
  assert.ok(await swap(y, (await listed(y))[0].id));
  await rejects(assign(t, await copyOf(y), c.period), '55000', /read the questions/);
  // Reading the copy's leaves the first one waiting, and saving the copy again asks nothing more.
  const ids = (await listed(y)).map((q) => q.id);
  assert.equal(await good(t, y, ids), true);
  await set(y, ids.slice(1));
  assert.equal((await inside(y.activity)).unread, false);
  assert.equal((await inside(x.activity)).unread, true);
  assert.equal((await copyOf(y)).unread, false);
  await assign(t, y, c.period);
  await call(t, 'publish_test($1)', [x.test]);
  await rejects(assign(t, x, c.period), '55000', /read the questions/);
  // In the teacher's own test, once read.
  const own = await ownDraft(c);
  const both = await inside(await add(t, c.courseId, c.unit, own, OTHER));
  assert.equal(await good(t, both, (await listed(both)).map((q) => q.id)), true);
  assert.equal((await copyOf(both)).unread, false);
});

test('only a teacher, only in a class of their own; what it asks never holds the questions', async () => {
  const c = await classOf();
  const other = await createTeacher(s, admin);
  const student = await enrollStudent(s, c.code);
  for (const uid of [other, student]) await rejects(add(uid, c.courseId, c.unit), '42501');
  await rejects(add(t, c.courseId, newId()), '22023');
  await rejects(add(t, c.courseId, c.unit, null, 'test-none'), '22023', /isn't available yet/);
  const x = await inside(await add(t, c.courseId, c.unit));
  const [q] = await listed(x);
  await rejects(call(other, 'swap_library_question($1, $2)', [x.test, q.id]), '42501');
  await rejects(call(other, 'draw_library_question($1, $2, 1, 2)', [x.test, ID]), '42501');
  await rejects(good(other, x, []), '42501');
  await rejects(undo(other, x.activity), '42501');
  const look = await call(other, 'library_test_content($1)', [ID]);
  assert.deepEqual(look, { minutes: 30, skills: CONTENT.skills.map(({ title, draw, example, questions }) => ({ title, draw, example, of: questions.length })) });
  await rejects(call(student, 'library_test_content($1)', [ID]), '42501');
  await rejects(s.as(t, 'select * from private.library_tests'), '42501');
});

test('the real ones go in whole', { skip: !process.env.LIBRARY_TESTS_SQL }, async () => {
  await s.owner(fs.readFileSync(process.env.LIBRARY_TESTS_SQL, 'utf8'));
  for (const { id, content } of await s.owner('select id, content from private.library_tests where id <> all ($1)', [[ID, OTHER]])) {
    const c = await classOf();
    const act = await add(t, c.courseId, c.unit, null, id);
    const x = await inside(act);
    assert.equal((await listed(x)).length, content.skills.reduce((n, k) => n + k.draw, 0));
    // Every one of them can be written.
    for (const [i, k] of content.skills.entries()) {
      for (let have = k.draw; have < k.questions.length; have += 1) assert.ok(await call(t, 'draw_library_question($1, $2, $3, $4)', [x.test, id, i + 1, have]));
    }
    const list = await listed(x);
    assert.equal(new Set(list.map((q) => `${q.skill}/${q.key}`)).size, content.skills.reduce((n, k) => n + k.questions.length, 0));
  }
});
