// Shared passages (K5; docs/canvas-import-phase-2-design.md, "Step 3. Shared
// passages"): who can read a passage (as the student, another class, another
// teacher), the teacher's functions, the freeze rule and copies.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { answer, buildCourse, createAdmin, createCourse, createObjective, createTeacher, dealCard, enrollStudent, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
let course;
let student;
let outsider;
let other;
let passage;
before(async () => {
  s = await Session.open('shared-passages');
  admin = await createAdmin(s);
  course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  student = await enrollStudent(s, course.code, 'reader');
  const elsewhere = await buildCourse(s, admin, { questionsPerObjective: 10 });
  outsider = await enrollStudent(s, elsewhere.code, 'elsewhere');
  other = await createTeacher(s, admin);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const teacher = () => course.teacherId;
const objective = () => course.objectives[0].objectiveId;
const questions = () => course.objectives[0].questionIds;
const passagesOf = (uid, ids) =>
  s.as(uid, 'select question_id, passage_id, body_html from public.passages_for_questions($1) order by question_id', [ids]);
const create = (uid, title = 'Acetic acid', html = '<p>Vinegar is about 5% acetic acid.</p>', text = 'Vinegar is about 5% acetic acid.') =>
  s.as(uid, 'select public.create_passage($1, $2, $3, $4) as id', [objective(), title, html, text]).then((r) => r[0].id);

test('a teacher makes a passage in their own skill and puts questions under it; nobody else can', async () => {
  await rejects(create(other), '42501');
  await rejects(create(student), '42501');
  await rejects(create(teacher(), '   '), '22023');
  await rejects(create(teacher(), 'Empty', '<p></p>', ''), '22023');
  passage = await create(teacher());
  for (const q of questions().slice(0, 3)) {
    await s.as(teacher(), 'select public.set_question_passage($1, $2)', [q, passage]);
  }
  await rejects(s.as(other, 'select public.set_question_passage($1, $2)', [questions()[3], passage]), '42501');
  await rejects(s.as(other, 'select public.update_passage($1, $2, $3, $4)', [passage, 'Mine', '<p>x</p>', 'x']), '42501');
  // A passage of another skill can't be used.
  const { objectiveId: otherSkill } = await createObjective(s, teacher(), 0, 'Other skill');
  const elsewhere = await s.as(teacher(), 'select public.create_passage($1, $2, $3, $4) as id', [otherSkill, 'Elsewhere', '<p>x</p>', 'x']);
  await rejects(s.as(teacher(), 'select public.set_question_passage($1, $2)', [questions()[3], elsewhere[0].id]), '22023');
  const mine = await passagesOf(teacher(), questions());
  assert.equal(mine.length, 3);
  assert.ok(mine.every((r) => r.passage_id === passage));
});

test('as the student: nothing before a question is dealt, then only the dealt question\'s passage; not by id; not another class', async () => {
  assert.deepEqual(await s.as(student, 'select id from public.question_passages'), [], 'no passage before anything is dealt');
  assert.deepEqual(await passagesOf(student, questions()), []);
  assert.deepEqual(await s.as(other, 'select id from public.question_passages where id = $1', [passage]), [], 'not another teacher');

  const attempt = await startAttempt(s, student, course.assignmentId);
  const dealt = new Set();
  // Deal until one of the passage's questions comes up.
  for (let i = 0; i < 10; i += 1) {
    const card = await dealCard(s, student, attempt.attempt_id);
    const [{ q }] = await s.owner('select question_id as q from public.attempt_items where id = $1', [card.item_id]);
    dealt.add(q);
    if (questions().slice(0, 3).includes(q)) break;
    await answer(s, student, card.item_id, true);
  }
  const withPassage = questions().slice(0, 3).filter((q) => dealt.has(q));
  assert.ok(withPassage.length >= 1, 'one of the passage\'s questions was dealt');
  const seen = await passagesOf(student, questions());
  assert.deepEqual(seen.map((r) => r.question_id).sort(), withPassage.sort(), 'only dealt questions, only theirs');
  assert.ok(seen.every((r) => r.passage_id === passage && r.body_html.includes('acetic acid')));
  assert.deepEqual((await s.as(student, 'select id from public.question_passages')).map((r) => r.id), [passage]);
  // The undealt ones say nothing, even asked for by id.
  const undealt = questions().slice(0, 3).filter((q) => !dealt.has(q));
  assert.deepEqual(await passagesOf(student, undealt), []);

  assert.deepEqual(await s.as(outsider, 'select id from public.question_passages'), []);
  assert.deepEqual(await passagesOf(outsider, questions()), []);
  await rejects(s.as(student, `insert into public.question_passages (teacher_id, objective_id, title) values ($1, $2, 'x')`, [student, objective()]), '42501');
  await rejects(s.as(student, `update public.question_passages set body_html = '<p>hacked</p>' where id = $1`, [passage]), '42501');
});

test('given to students, the passage is frozen: its text and its issued questions stay; a revised copy takes the rest', async () => {
  const [{ issued }] = await s.owner(
    'select array_agg(id order by id) as issued from public.questions where passage_id = $1 and first_issued_at is not null',
    [passage],
  );
  assert.ok(issued.length >= 1);
  await rejects(s.as(teacher(), 'select public.update_passage($1, $2, $3, $4)', [passage, 'Acetic acid', '<p>Changed.</p>', 'Changed.']), '55000');
  // The title (the teacher's own label) can still change.
  await s.as(teacher(), 'select public.update_passage($1, $2, $3, $4)', [passage, 'Vinegar', '<p>Vinegar is about 5% acetic acid.</p>', 'Vinegar is about 5% acetic acid.']);
  await rejects(s.as(teacher(), 'select public.set_question_passage($1, null)', [issued[0]]), '55000');
  await rejects(s.as(teacher(), 'select public.delete_passage($1)', [passage]), '55000');

  const [{ id: copy }] = await s.as(teacher(), 'select public.revise_passage($1) as id', [passage]);
  await s.as(teacher(), 'select public.update_passage($1, $2, $3, $4)', [copy, 'Vinegar', '<p>Changed.</p>', 'Changed.']);
  const under = await s.owner('select id, passage_id, first_issued_at is not null as issued from public.questions where id = any($1)', [questions().slice(0, 3)]);
  for (const q of under) assert.equal(q.passage_id, q.issued ? passage : copy, 'issued keep the old passage; the rest move');
  // What the student was given is unchanged.
  const seen = await passagesOf(student, issued);
  assert.ok(seen.every((r) => r.passage_id === passage && r.body_html.includes('acetic acid')));
});

test('copies: a revised question keeps its passage; a copied skill gets one copy of it', async () => {
  const t = await createTeacher(s, admin);
  const { courseId } = await createCourse(s, t, 'Chemistry', ['P1']);
  const { objectiveId, questionIds } = await createObjective(s, t, 3, 'Acids', courseId);
  const [{ id: p }] = await s.as(t, 'select public.create_passage($1, $2, $3, $4) as id', [objectiveId, 'Vinegar', '<p>Acetic acid.</p>', 'Acetic acid.']);
  for (const q of questionIds.slice(0, 2)) await s.as(t, 'select public.set_question_passage($1, $2)', [q, p]);

  const [{ copy }] = await s.as(t, 'select public.duplicate_question($1) as copy', [questionIds[0]]);
  const [{ passage_id }] = await s.owner('select passage_id from public.questions where id = $1', [copy]);
  assert.equal(passage_id, p, 'a revised copy keeps its passage');

  const [{ id: newSkill }] = await s.as(t, 'select public.copy_skill($1, $2, null) as id', [objectiveId, courseId]);
  const copied = await s.owner(
    `select q.passage_id, p.objective_id, p.copied_from_id, p.body_html from public.questions q
       join public.question_passages p on p.id = q.passage_id
      where q.objective_id = $1`,
    [newSkill],
  );
  assert.ok(copied.length >= 2, 'the copied questions keep a passage');
  assert.equal(new Set(copied.map((r) => r.passage_id)).size, 1, 'one copy of the passage, shared');
  assert.ok(copied.every((r) => r.objective_id === newSkill && r.copied_from_id === p && r.body_html === '<p>Acetic acid.</p>'));
});

test('a passage nobody was given can be removed; its questions stay without it', async () => {
  const p = await create(teacher(), 'Spare');
  const q = questions()[9];
  const [{ issued }] = await s.owner('select first_issued_at is not null as issued from public.questions where id = $1', [q]);
  if (!issued) {
    await s.as(teacher(), 'select public.set_question_passage($1, $2)', [q, p]);
    await s.as(teacher(), 'select public.delete_passage($1)', [p]);
    const [{ passage_id }] = await s.owner('select passage_id from public.questions where id = $1', [q]);
    assert.equal(passage_id, null);
  } else {
    await s.as(teacher(), 'select public.delete_passage($1)', [p]);
  }
  assert.deepEqual(await s.owner('select id from public.question_passages where id = $1', [p]), []);
});

test('a shuffled test keeps a passage\'s questions together, in their own order; the student reads the passage of the paper', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const skill = await createObjective(s, t, 8, 'Rates', c.courseId);
  const qs = skill.questionIds;
  const [{ id: p }] = await s.as(t, 'select public.create_passage($1, $2, $3, $4) as id', [skill.objectiveId, 'Rates data', '<p>Rates.</p>', 'Rates.']);
  const shared = [qs[2], qs[3], qs[4]];
  for (const q of shared) await s.as(t, 'select public.set_question_passage($1, $2)', [q, p]);
  const [{ id }] = await s.as(t, 'select public.new_assessment($1, null) as id', [c.courseId]);
  await s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [id, JSON.stringify({ title: 'Rates quiz', shuffle_questions: true })]);
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [id, JSON.stringify(qs.map((q) => ({ kind: 'question', question_id: q, points: 1 })))]);
  const past = new Date(Date.now() - 60_000).toISOString();
  await s.as(t, 'select public.assign_assessment($1, $2, $3, $4, null, $5, null, null, null)', [id, c.periods[0].id, past, new Date(Date.now() + 86_400_000).toISOString(), 'closed']);
  const [{ id: aa }] = await s.owner('select id from public.assessment_assignments where assessment_id = $1', [id]);

  const orders = new Set();
  for (let i = 0; i < 8; i += 1) {
    const st = await enrollStudent(s, c.periods[0].code, `shuffled${i}`);
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [aa]);
    const rows = await s.owner(
      `select ai.question_id from public.assessment_attempt_items ai
         join public.assessment_attempts at on at.id = ai.attempt_id
        where at.assignment_id = $1 and at.student_id = $2 order by ai.position`,
      [aa, st],
    );
    const order = rows.map((r) => r.question_id);
    assert.equal(order.length, 8);
    const at = order.indexOf(shared[0]);
    assert.deepEqual(order.slice(at, at + 3), shared, 'the passage\'s questions stay together, in order');
    orders.add(order.join());
    if (i === 0) {
      const seen = await passagesOf(st, qs);
      assert.deepEqual(seen.map((r) => r.question_id).sort(), [...shared].sort());
      assert.ok(seen.every((r) => r.passage_id === p));
    }
  }
  assert.ok(orders.size > 1, 'still shuffled');
});
