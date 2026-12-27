// Practice from the library (20271214130000): a teacher's own copy of its
// skills and questions, once in a class, and taken back while nobody has used it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

// The real ones hold answers, so they aren't in this repository. LIBRARY_PRACTICE_SQL checks them too.
const ID = 'practice-made-up';
const choice = (n) => ({ type: 'choice', prompt: `Choose ${n}`, choices: ['yes', 'no', 'maybe'], correct: 1, shuffle: n % 2 === 0, note: `Note ${n}` });
const number = (n) => ({ type: 'number', prompt: `How many? ${n}`, number: { answers: [{ kind: 'exact', written: `${n}.0` }], sig_figs: null, unit: null, unit_aliases: [] }, note: 'Count.' });
const blanks = (n) => ({
  type: 'blanks', prompt: `${n}: [blank 1] Na + [blank 2] O2`, prompt_html: `<p>${n}: <span data-blank="1"></span> Na + <span data-blank="2"></span> O2</p>`,
  blanks: [{ kind: 'typed', answers: ['−10.0'] }, { kind: 'typed', answers: ['+6.0'] }], note: 'Both sides.',
});
const ten = (make) => Array.from({ length: 10 }, (_, i) => make(i + 1));
const CONTENT = {
  title: 'Practice: Made up',
  skills: [
    { title: 'Choosing', description: 'Choose.', questions: ten(choice) },
    { title: 'Counting', description: 'Count.', questions: [...ten(number), ...ten(blanks)] },
  ],
};
let s;
let admin;
let t;
let pages;
before(async () => {
  s = await Session.open('library-practice');
  pages = await Promise.all(Array.from({ length: 12 }, (_, i) => Session.open(`page ${i}`)));
  await s.owner('insert into private.library_practice (id, content) values ($1, $2)', [ID, CONTENT]);
  admin = await createAdmin(s);
  t = await createTeacher(s, admin);
});
after(async () => {
  await Promise.all([s, ...pages].map((x) => x.close()));
});
const rejects = (promise, code, words) => assert.rejects(promise, (e) => e.code === code && (!words || words.test(e.message)), `expected ${code}`);
const ADD = 'select public.add_library_practice($1, $2, $3) as id';
const add = async (uid, course, unit, id = ID, on = s) => (await on.as(uid, ADD, [course, unit, id]))[0].id;
const undo = (uid, activity) => s.as(uid, 'select public.undo_library_practice($1)', [activity]);
async function classOf(teacher = t, year = undefined) {
  const { courseId, periods } = await createCourse(s, teacher, 'Chemistry', ['Period 1'], year);
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, 'Unit 1']);
  return { courseId, period: periods[0].id, code: periods[0].code, unit };
}
const inside = (activity) => s.owner(
  `select a.course_id, a.unit_id, a.teacher_id, a.points, r.id as review, r.status, r.title, r.library_id,
          array(select lo.title from public.review_objectives ro join public.learning_objectives lo on lo.id = ro.objective_id where ro.review_id = r.id order by ro.position) as skills
     from public.activities a join public.reviews r on r.id = a.review_id where a.id = $1`, [activity]).then((r) => r[0]);
const left = (course) => s.owner(
  `select (select count(*) from public.activities where course_id = $1)::int as activities,
          (select count(*) from public.learning_objectives where course_id = $1)::int as skills,
          (select count(*) from public.questions q join public.learning_objectives lo on lo.id = q.objective_id where lo.course_id = $1)::int as questions`, [course]).then((r) => r[0]);

test('it arrives as the teacher\'s own: skills, questions in order, ready, and assigned to nobody', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  const a = await inside(id);
  assert.deepEqual([a.course_id, a.unit_id, a.teacher_id, a.status, a.title, a.library_id, a.skills], [c.courseId, c.unit, t, 'published', CONTENT.title, ID, ['Choosing', 'Counting']]);
  assert.equal(Number(a.points), 10);
  const qs = await s.owner(
    `select q.prompt, q.answer_type, q.shuffle_choices, q.status, k.explanation, private.checks_itself(q.answer_type) as checks from public.questions q
       join public.learning_objectives lo on lo.id = q.objective_id join public.question_answer_keys k on k.question_id = q.id
      where lo.course_id = $1 order by q.created_at`, [c.courseId]);
  assert.deepEqual(qs.map((q) => q.prompt), CONTENT.skills.flatMap((x) => x.questions.map((q) => q.prompt)));
  assert.ok(qs.every((q) => q.status === 'active' && q.checks));
  assert.deepEqual(qs.slice(0, 2).map((q) => q.shuffle_choices), [false, true]);
  assert.equal(qs[0].explanation, 'Note 1');
  assert.equal((await s.owner('select count(*)::int as n from public.assignments where review_id = $1', [a.review]))[0].n, 0);
  // Null: it's there already, in any unit or in none.
  assert.equal(await add(t, c.courseId, null), null);
  assert.equal((await left(c.courseId)).activities, 1);
  // Put away, it can be added again.
  await s.as(t, 'select public.archive_review($1)', [a.review]);
  assert.ok(await add(t, c.courseId, c.unit));
});

test('a student can do it once it\'s assigned, and then it stays', async () => {
  const c = await classOf();
  const student = await enrollStudent(s, c.code);
  const id = await add(t, c.courseId, c.unit);
  const { review } = await inside(id);
  assert.equal((await s.as(student, 'select id from public.reviews where id = $1', [review])).length, 0, 'not before');
  const [{ a }] = await s.as(t, `select public.create_assignment($1, $2, 'formative', now(), null, 10) as a`, [review, c.period]);
  const [{ r }] = await s.as(student, 'select public.start_attempt($1) as r', [a]);
  const [{ card }] = await s.as(student, 'select public.next_card($1) as card', [r.attempt_id]);
  assert.ok(card.prompt);
  await rejects(undo(t, id), '55000', /archive it instead/);
});

test('many pages in the same moment: one adds it', async () => {
  for (let round = 0; round < 5; round += 1) {
    const c = await classOf();
    const ids = await Promise.all(pages.map((p, i) => add(t, c.courseId, i % 2 ? c.unit : null, ID, p)));
    assert.equal(ids.filter(Boolean).length, 1);
    assert.deepEqual(await left(c.courseId), { activities: 1, skills: 2, questions: 30 });
  }
});

test('undo takes back everything it brought, and nothing else', async () => {
  const c = await classOf();
  const [{ id: own }] = await s.as(t, 'select public.create_objective($1, $2, null, $3, null) as id', [c.courseId, c.unit, 'Mine']);
  const id = await add(t, c.courseId, c.unit);
  await undo(t, id);
  assert.deepEqual(await left(c.courseId), { activities: 0, skills: 1, questions: 0 });
  assert.equal((await s.owner('select position from public.learning_objectives where id = $1', [own]))[0].position, 1);
  await rejects(undo(t, id), '42501');
  assert.ok(await add(t, c.courseId, c.unit), 'and it can be added again');
});

test('undo refuses once anything of the teacher\'s is in it, or something else uses it', async () => {
  const mk = async () => {
    const c = await classOf();
    const id = await add(t, c.courseId, c.unit);
    const { review } = await inside(id);
    const skills = (await s.owner('select objective_id as id from public.review_objectives where review_id = $1 order by position', [review])).map((r) => r.id);
    return { ...c, id, review, skills, before: await left(c.courseId) };
  };
  const refused = async (x, more = {}) => {
    await rejects(undo(t, x.id), '55000', /archive it instead/);
    assert.deepEqual(await left(x.courseId), { ...x.before, ...more });
  };
  const one = await mk();
  await s.as(t, 'select public.create_question($1, $2, $3, 1, null)', [one.skills[0], 'Mine', ['a', 'b']]);
  await refused(one, { questions: 31 });
  // The skills are in another practice too.
  const two = await mk();
  const [{ id: other }] = await s.as(t, 'select public.create_review($1, $2, $3, null) as id', [two.courseId, two.unit, 'Another']);
  await s.as(t, 'select public.set_review_objectives($1, $2)', [other, two.skills]);
  await refused(two, { activities: 2 });
  // Its own skills were taken out for the teacher's.
  const three = await mk();
  const [{ id: mine }] = await s.as(t, 'select public.create_objective($1, null, null, $2, null) as id', [three.courseId, 'Mine']);
  for (let i = 0; i < 10; i += 1) {
    const [{ q }] = await s.as(t, 'select public.create_question($1, $2, $3, 1, null) as q', [mine, `Mine ${i}`, ['a', 'b']]);
    await s.as(t, 'select public.activate_question($1)', [q]);
  }
  await s.as(t, 'select public.set_review_objectives($1, $2)', [three.review, [mine]]);
  await refused(three, { skills: 3, questions: 40 });
  // Practice the teacher made isn't undone this way.
  const [{ id: act }] = await s.owner('select id from public.activities where review_id = $1', [other]);
  await rejects(undo(t, act), '42501');
});

test('undo refuses after any change to what it brought, and the change stays', async () => {
  const c = await classOf();
  let last = null;
  const fresh = async () => {
    if (last) await s.as(t, 'select public.archive_review($1)', [last]);
    const id = await add(t, c.courseId, c.unit);
    const { review } = await inside(id);
    last = review;
    const skills = (await s.owner('select objective_id as id from public.review_objectives where review_id = $1 order by position', [review])).map((r) => r.id);
    const of = async (type) => (await s.owner('select id, objective_id as skill, prompt from public.questions where objective_id = any ($1::uuid[]) and answer_type = $2 order by created_at', [skills, type]))[0];
    return { id, review, skills, choice: await of('choice'), number: await of('number'), blanks: await of('blanks') };
  };
  const call = (sql, args) => s.as(t, `select public.${sql}`, args);
  const one = choice(1);
  const reword = (x, prompt, choices, correct, note, shuffle = false) => call('update_question($1, $2, $3, $4, $5, $6, $7)', [x.choice.id, x.choice.skill, prompt, choices, correct, note, shuffle]);
  const changes = {
    'a question reworded': (x) => reword(x, 'Mine now', one.choices, 1, one.note),
    'only a choice': (x) => reword(x, one.prompt, ['yes', 'no', 'never'], 1, one.note),
    'only which is right': (x) => reword(x, one.prompt, one.choices, 2, one.note),
    'only the explanation': (x) => reword(x, one.prompt, one.choices, 1, 'My note'),
    'only the shuffle': (x) => reword(x, one.prompt, one.choices, 1, one.note, true),
    'bold in a question': (x) => call('set_question_rich_text($1, $2, null, null)', [x.choice.id, '<p><strong>Choose</strong> 1</p>']),
    'a number\'s answer': (x) => call('update_number_question($1, $2, $3, $4::jsonb, $5)', [x.number.id, x.number.skill, x.number.prompt, JSON.stringify({ ...number(1).number, answers: [{ kind: 'exact', written: '9.0' }] }), 'Count.']),
    'a blank\'s answer': (x) => call('update_blanks_question($1, $2, $3, $4::jsonb, $5)', [x.blanks.id, x.blanks.skill, x.blanks.prompt, JSON.stringify([{ kind: 'typed', answers: ['1'] }, { kind: 'typed', answers: ['+6.0'] }]), 'Both sides.']),
    'a question marked hard': (x) => call('set_question_difficulty($1, $2)', [x.choice.id, 'hard']),
    'a question turned off': (x) => call('archive_question($1)', [x.number.id]),
    'a question moved to another of its skills': (x) => call('update_question($1, $2, $3, $4, $5, $6, $7)', [x.choice.id, x.skills[1], one.prompt, one.choices, 1, one.note, false]),
    'a skill renamed': (x) => call('update_objective($1, null, $2, $3)', [x.skills[0], 'My name', 'Choose.']),
    'a skill\'s description': (x) => call('update_objective($1, null, $2, $3)', [x.skills[0], 'Choosing', 'My words']),
    'the skills\' order': (x) => call('set_review_objectives($1, $2)', [x.review, [...x.skills].reverse()]),
    'the practice renamed': (x) => call('update_review($1, $2, null)', [x.review, 'My practice']),
    'its description': (x) => call('update_review($1, $2, $3)', [x.review, CONTENT.title, 'Do this']),
    'a picture': (x) => s.owner('insert into public.question_pictures (id, question_id, teacher_id, place, path, width, height, bytes) values ($1, $2, $3, $4, $5, 10, 10, 10)', [newId(), x.choice.id, t, 'prompt', `${t}/x.webp`]),
    'changes waiting to be saved': (x) => s.owner("insert into public.unsaved_edits (teacher_id, kind, item_id, edits, version) values ($1, 'practice', $2, '[{}]', '1')", [t, x.review]),
    'points': (x) => s.owner('update public.activities set points = 25 where id = $1', [x.id]),
    'a resource put with it': async (x) => {
      const [{ id }] = await s.as(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, c.unit, 'Read me']);
      await call('set_resource_links($1, $2)', [id, [x.id]]);
    },
  };
  for (const [what, change] of Object.entries(changes)) {
    const x = await fresh();
    await change(x);
    const before = await left(c.courseId);
    await assert.rejects(undo(t, x.id), (e) => e.code === '55000' && /archive it instead/.test(e.message), what);
    assert.deepEqual(await left(c.courseId), before, what);
  }
  // Moving it, or its skills, changes nothing in it.
  const x = await fresh();
  await call('move_activity($1, null, 1)', [x.id]);
  await call('move_skill($1, $2, null, 1)', [x.skills[1], c.courseId]);
  await undo(t, x.id);
  assert.equal((await s.owner('select count(*)::int as n from public.reviews where id = $1', [x.review]))[0].n, 0);
});

test('a change being saved while undo is pressed stays', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  const [q] = await s.owner('select q.id from public.questions q join public.learning_objectives lo on lo.id = q.objective_id where lo.course_id = $1 order by q.created_at limit 1', [c.courseId]);
  const [a, b] = pages;
  await a.query('begin');
  await a.query('update public.questions set prompt = $2 where id = $1', [q.id, 'Being saved']);
  const undone = assert.rejects(b.as(t, 'select public.undo_library_practice($1)', [id]), (e) => e.code === '55000');
  await new Promise((r) => setTimeout(r, 300));
  await a.query('commit');
  await undone;
  assert.equal((await s.owner('select prompt from public.questions where id = $1', [q.id]))[0].prompt, 'Being saved');
});

test('a class copied with it knows it\'s there, and that copy can\'t be undone here', async () => {
  const c = await classOf();
  await add(t, c.courseId, c.unit);
  const { courseId: copy } = await classOf(t, '2027-28');
  await s.as(t, 'select public.copy_class($1, $2, null::uuid[], false)', [c.courseId, copy]);
  const [there] = await s.owner(`select a.id, r.library_id from public.activities a join public.reviews r on r.id = a.review_id where a.course_id = $1`, [copy]);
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
  await rejects(add(t, c.courseId, c.unit, 'practice-none'), '22023', /isn't available yet/);
  const id = await add(t, c.courseId, c.unit);
  await rejects(undo(other, id), '42501');
  const look = (uid) => s.as(uid, 'select public.library_practice_content($1) as c', [ID]);
  assert.deepEqual((await look(other))[0].c, CONTENT);
  await rejects(look(student), '42501');
  await rejects(s.as(t, 'select * from private.library_practice'), '42501');
});

test('the real ones go in whole', { skip: !process.env.LIBRARY_PRACTICE_SQL }, async () => {
  await s.owner(fs.readFileSync(process.env.LIBRARY_PRACTICE_SQL, 'utf8'));
  for (const { id, content } of await s.owner('select id, content from private.library_practice where id <> $1', [ID])) {
    const c = await classOf();
    const began = Date.now();
    const act = await add(t, c.courseId, c.unit, id);
    console.log(id, Date.now() - began, 'ms');
    const n = await left(c.courseId);
    assert.equal(n.questions, content.skills.flatMap((x) => x.questions).length);
    await undo(t, act);
    assert.deepEqual(await left(c.courseId), { activities: 0, skills: 0, questions: 0 });
  }
});
